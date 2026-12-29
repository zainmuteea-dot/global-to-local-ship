// Server-side Supabase client with service role key - bypasses RLS.
// Use this for admin operations in server functions and server routes only.
// For user-authenticated queries (with RLS), use the auth middleware instead.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";

type SupabaseAdminClient = SupabaseClient<Database>;

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );

    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }

    // New Supabase API keys are opaque strings, not bearer JWTs.
    if (
      isNewSupabaseApiKey(supabaseKey) &&
      headers.get("Authorization") === `Bearer ${supabaseKey}`
    ) {
      headers.delete("Authorization");
    }

    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

function resolveEnv(candidates: Array<string | undefined>): string | undefined {
  for (const value of candidates) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

function projectRefFromUrl(url: string): string | null {
  try {
    const match = /^([a-z0-9]+)\.supabase\.co$/i.exec(new URL(url).hostname);
    return match?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

function decodeJwtPayload(key: string): Record<string, unknown> | null {
  const parts = key.split(".");
  const encodedPayload = parts[1];
  if (parts.length !== 3 || !encodedPayload) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"),
    ) as unknown;
    return payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const SERVICE_KEY_ENV_NAMES = [
  "SUPABASE_PROD_SERVICE_ROLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
];

// مفتاح JWT يذكر دوره ومرجع مشروعِه؛ نقبله فقط إذا كان service_role ويطابق مشروع الواجهة.
function isServiceKeyForProject(key: string, projectRef: string | null): boolean {
  const payload = decodeJwtPayload(key);
  if (payload) {
    if (payload["role"] !== "service_role") return false;
    const ref = typeof payload["ref"] === "string" ? payload["ref"].toLowerCase() : null;
    if (ref && projectRef && ref !== projectRef) return false;
    return true;
  }
  // المفاتيح الجديدة (sb_secret_...) مبهمة ولا تحمل مرجع المشروع، فيتحقق منها بطلب فعلي أدناه.
  return key.startsWith("sb_secret_");
}

async function keyWorksForProject(url: string, key: string): Promise<boolean> {
  try {
    const response = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/settings`, {
      headers: { apikey: key },
    });
    return response.ok;
  } catch {
    return false;
  }
}

let _supabaseAdmin: SupabaseAdminClient | undefined;
let _pendingAdmin: Promise<SupabaseAdminClient> | undefined;

async function createVerifiedSupabaseAdmin(): Promise<SupabaseAdminClient> {
  // نقرأ نفس عنوان المشروع الذي تقرأه الواجهة (VITE_SUPABASE_URL) حتى لا ينقسم المشروعان بين الواجهة والخادم.
  const url = resolveEnv([
    process.env["SUPABASE_URL"],
    process.env["VITE_SUPABASE_URL"],
    process.env["NEXT_PUBLIC_SUPABASE_URL"],
  ]);
  const projectRef = url ? projectRefFromUrl(url) : null;
  if (!url) {
    console.error("[Supabase] admin client is not configured (no project URL)");
    throw new Error("Supabase admin client is not configured");
  }

  const seenKeys = new Set<string>();
  for (const name of SERVICE_KEY_ENV_NAMES) {
    const key = process.env[name]?.trim();
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);

    if (!isServiceKeyForProject(key, projectRef)) {
      console.error(
        `[Supabase] skipped ${name}: not a service_role key for project ${projectRef ?? "unknown"}`,
      );
      continue;
    }
    if (!(await keyWorksForProject(url, key))) {
      console.error(
        `[Supabase] skipped ${name}: key rejected by project ${projectRef ?? "unknown"}`,
      );
      continue;
    }

    return createClient<Database>(url, key, {
      global: {
        fetch: createSupabaseFetch(key),
      },
      auth: {
        storage: undefined,
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  console.error(
    `[Supabase] admin client is not configured (no service_role key accepted by project ${projectRef ?? "unknown"})`,
  );
  throw new Error("Supabase admin client is not configured");
}

// Load inside server handlers: const supabaseAdmin = await getSupabaseAdmin();
// Top-level import is safe only in other .server.ts modules - route files and *.functions.ts ship to the client bundle.
export async function getSupabaseAdmin(): Promise<SupabaseAdminClient> {
  if (_supabaseAdmin) return _supabaseAdmin;
  if (!_pendingAdmin) {
    _pendingAdmin = createVerifiedSupabaseAdmin()
      .then((client) => {
        _supabaseAdmin = client;
        return client;
      })
      .finally(() => {
        _pendingAdmin = undefined;
      });
  }
  return _pendingAdmin;
}
