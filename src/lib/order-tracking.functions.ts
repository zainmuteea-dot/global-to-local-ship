import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

const trackingInput = z.object({
  code: z.string().trim().min(3).max(80),
  phone: z.string().trim().min(9).max(30),
});

export type TrackedOrder = {
  trackingCode: string;
  status: string;
  customerPhone: string;
  customerName: string | null;
  productName: string | null;
  createdAt: string;
  updatedAt: string;
};

type TrackOrderRow = {
  tracking_code: string;
  status: string;
  customer_phone: string;
  product_name: string | null;
  created_at: string;
  updated_at: string;
  // عمود الهجرة الجديدة؛ يبقى undefined حتى تُطبَّق على قاعدة الإنتاج.
  customer_name?: string | null;
};

// تتبع الزوار يمر عبر track_order(text,text) الآمنة التي تشترط كود التتبع وآخر 9 أرقام من الهاتف
// وتعيد أعمدة محدودة فقط؛ جدول orders لا يمنح anon أي قراءة مباشرة، لذا يكفي مفتاح publishable هنا.
function createTrackingClient(): SupabaseClient<Database> {
  const url = import.meta.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"];
  const key =
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
    import.meta.env["VITE_SUPABASE_ANON_KEY"] ||
    process.env["SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["SUPABASE_ANON_KEY"];
  if (!url || !key) throw new Error("tracking client is not configured");

  const isOpaqueKey = key.startsWith("sb_publishable_");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(
          typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
        );
        if (init?.headers) {
          new Headers(init.headers).forEach((value, name) => headers.set(name, value));
        }
        // مفاتيح sb_publishable_ ليست JWT، فلا تُرسل كترويسة Bearer.
        if (isOpaqueKey && headers.get("Authorization") === `Bearer ${key}`) {
          headers.delete("Authorization");
        }
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

export const findTrackedOrder = createServerFn({ method: "POST" })
  .inputValidator((data) => trackingInput.parse(data))
  .handler(async ({ data }): Promise<TrackedOrder | null> => {
    try {
      const { data: rows, error } = await createTrackingClient().rpc("track_order", {
        _code: data.code,
        _phone: data.phone,
      });

      if (error) throw error;
      const order = rows?.[0] as TrackOrderRow | undefined;
      if (!order) return null;

      return {
        trackingCode: order.tracking_code,
        status: order.status,
        customerPhone: order.customer_phone,
        customerName: order.customer_name?.trim() || null,
        productName: order.product_name,
        createdAt: order.created_at,
        updatedAt: order.updated_at,
      };
    } catch (error) {
      // تفاصيل الخطأ تبقى في سجلات الخادم فقط؛ العميل لا يرى أسماء متغيرات أو مسارات.
      console.error("[track_order] lookup failed", {
        code: (error as { code?: string } | null)?.code,
        message: (error as { message?: string } | null)?.message,
      });
      throw new Error("تعذر البحث عن الطلب حالياً");
    }
  });
