import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowRight, ImagePlus, Loader2, Power, Save, Smartphone, Trash2, X } from "lucide-react";
import { AdminRouteGuard } from "@/components/admin/AdminRouteGuard";
import { supabase } from "@/integrations/supabase/client";
import { InternationalProductsManager } from "@/components/admin/InternationalProductsManager";

export const Route = createFileRoute("/admin/mobile-app")({
  head: () => ({
    meta: [
      { title: "إعدادات تطبيق الجوال | السوق الشامل" },
      { name: "description", content: "إدارة اسم تطبيق الجوال وشعاره ولونه ورقم الواتساب والبانر ورسوم التوصيل وتشغيل التطبيق." },
    ],
  }),
  component: MobileAppSettingsPage,
});

const db = supabase as any;
const TABLE = "mobile_app_settings";
const BUCKET = "product-images";
const MISSING_TABLE_MESSAGE =
  "جدول إعدادات تطبيق الجوال غير موجود بعد. طبّق الترحيل 20261208010000_mobile_app_settings على قاعدة الموقع ثم أعد المحاولة.";

type Settings = {
  app_name: string;
  logo_url: string | null;
  primary_color: string;
  whatsapp_number: string;
  banner_url: string | null;
  delivery_fee: number;
  is_app_enabled: boolean;
};

const DEFAULTS: Settings = {
  app_name: "السوق الشامل",
  logo_url: null,
  primary_color: "#2054B5",
  whatsapp_number: "967772399744",
  banner_url: null,
  delivery_fee: 0,
  is_app_enabled: true,
};

const COLOR_SWATCHES = ["#2054B5", "#0F4C81", "#4169E1", "#F97316", "#FF8940", "#16A34A", "#111827"];

const inputClass =
  "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#F97316] focus:ring-2 focus:ring-orange-100";

function isMissingTableError(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message ?? "");
}

function normalizeWhatsapp(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^7\d{8}$/.test(digits)) digits = `967${digits}`;
  return digits;
}

function safeColor(value: string) {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : DEFAULTS.primary_color;
}

/**
 * جدول الإنتاج أُنشئ بأسماء أعمدة مختلفة عن ترحيل المستودع
 * (id رقمي، whatsapp، main_color، banner_image، is_active، بدون logo_url).
 * الصفحة تكتشف الأسماء من الصف المحمّل وتكتب بنفس الأسماء.
 */
type Schema = { idValue: number | boolean; legacy: boolean; hasLogo: boolean };
const LIVE_SCHEMA: Schema = { idValue: 1, legacy: true, hasLogo: false };

function detectSchema(row: Record<string, unknown> | null): Schema {
  if (!row) return LIVE_SCHEMA;
  const legacy = "whatsapp" in row || "main_color" in row || "is_active" in row || "banner_image" in row;
  return { idValue: (row["id"] as number | boolean) ?? (legacy ? 1 : true), legacy, hasLogo: "logo_url" in row };
}

function readRow(row: any): Settings {
  return {
    app_name: row.app_name ?? DEFAULTS.app_name,
    logo_url: row.logo_url || null,
    primary_color: row.primary_color ?? row.main_color ?? DEFAULTS.primary_color,
    whatsapp_number: row.whatsapp_number ?? row.whatsapp ?? DEFAULTS.whatsapp_number,
    banner_url: row.banner_url || row.banner_image || null,
    delivery_fee: Number(row.delivery_fee ?? 0),
    is_app_enabled: row.is_app_enabled ?? row.is_active ?? true,
  };
}

function MobileAppSettingsPage() {
  const [schema, setSchema] = useState<Schema>(LIVE_SCHEMA);
  const [hasRow, setHasRow] = useState(false);
  const [form, setForm] = useState<Settings>({ ...DEFAULTS });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"logo_url" | "banner_url" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data: rows, error: queryError } = await db.from(TABLE).select("*").limit(1);
    const data = Array.isArray(rows) ? rows[0] ?? null : null;
    if (queryError) {
      setError(isMissingTableError(queryError) ? MISSING_TABLE_MESSAGE : `تعذر تحميل الإعدادات: ${queryError.message}`);
    } else {
      setSchema(detectSchema(data));
      setHasRow(Boolean(data));
      if (data) {
        setForm(readRow(data));
        setUpdatedAt(data.updated_at ?? null);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function uploadImage(field: "logo_url" | "banner_url", file?: File) {
    if (!file) return;
    setError("");
    setNotice("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("اختر صورة بصيغة JPG أو PNG أو WEBP.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("حجم الصورة يجب ألا يتجاوز 5 ميغابايت.");
      return;
    }
    setUploading(field);
    try {
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const folder = field === "logo_url" ? "logo" : "banner";
      const filePath = `mobile-app/${folder}/${crypto.randomUUID()}.${extension}`;
      const { data, error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(filePath, file, { contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
      const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(data.path);
      if (!urlData.publicUrl) throw new Error("تعذر إنشاء رابط للصورة.");
      setForm((current) => ({ ...current, [field]: urlData.publicUrl }));
      setNotice("تم رفع الصورة. اضغط «حفظ الإعدادات» لتثبيتها.");
    } catch (uploadError) {
      const message = uploadError instanceof Error ? uploadError.message : "خطأ غير معروف";
      setError(`تعذر رفع الصورة: ${message}`);
    } finally {
      setUploading(null);
    }
  }

  async function save(event?: FormEvent<HTMLFormElement>, override?: Partial<Settings>) {
    event?.preventDefault();
    setError("");
    setNotice("");
    const next = { ...form, ...override };
    const appName = next.app_name.trim();
    const whatsapp = normalizeWhatsapp(next.whatsapp_number);
    const color = next.primary_color.trim().toUpperCase();
    const fee = Number(next.delivery_fee);

    if (!appName || appName.length > 60) return setError("اسم التطبيق مطلوب ولا يتجاوز 60 حرفًا.");
    if (!/^#[0-9A-F]{6}$/.test(color)) return setError("اللون الرئيسي يجب أن يكون بصيغة مثل #2054B5.");
    if (!/^[0-9]{8,15}$/.test(whatsapp)) return setError("رقم الواتساب غير صحيح. اكتبه مع رمز الدولة مثل 967772399744.");
    if (!Number.isFinite(fee) || fee < 0) return setError("رسوم التوصيل يجب أن تكون رقمًا صفرًا أو أكثر.");

    setSaving(true);
    const updated = new Date().toISOString();
    let payload: Record<string, unknown>;
    if (schema.legacy) {
      payload = {
        app_name: appName,
        main_color: color,
        whatsapp,
        banner_image: next.banner_url ?? "",
        delivery_fee: fee,
        is_active: next.is_app_enabled,
        updated_at: updated,
      };
    } else {
      const { data: userData } = await supabase.auth.getUser();
      payload = {
        app_name: appName,
        primary_color: color,
        whatsapp_number: whatsapp,
        banner_url: next.banner_url,
        delivery_fee: fee,
        is_app_enabled: next.is_app_enabled,
        updated_by: userData.user?.id ?? null,
        updated_at: updated,
      };
    }
    if (schema.hasLogo) payload["logo_url"] = next.logo_url;
    const query = hasRow
      ? db.from(TABLE).update(payload).eq("id", schema.idValue)
      : db.from(TABLE).insert({ id: schema.idValue, ...payload });
    const { data, error: saveError } = await query.select("updated_at").maybeSingle();
    if (!saveError) setHasRow(true);
    setSaving(false);
    if (saveError) {
      setError(isMissingTableError(saveError) ? MISSING_TABLE_MESSAGE : `تعذر حفظ الإعدادات: ${saveError.message}`);
      return;
    }
    setForm({ ...next, app_name: appName, primary_color: color, whatsapp_number: whatsapp, delivery_fee: fee });
    setUpdatedAt(data?.updated_at ?? updated);
    setNotice(
      override && "is_app_enabled" in override
        ? next.is_app_enabled
          ? "تم تشغيل التطبيق."
          : "تم إيقاف التطبيق للعملاء."
        : "تم حفظ إعدادات تطبيق الجوال.",
    );
  }

  function toggleApp() {
    const nextEnabled = !form.is_app_enabled;
    if (!nextEnabled && !window.confirm("هل تريد إيقاف تطبيق الجوال للعملاء؟")) return;
    void save(undefined, { is_app_enabled: nextEnabled });
  }

  return (
    <AdminRouteGuard>
      <main dir="rtl" className="min-h-[100dvh] bg-slate-50 px-4 py-8 text-slate-900">
        <div className="mx-auto max-w-3xl space-y-6">
          <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-white p-5 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-2xl bg-orange-50 text-[#F97316]">
                <Smartphone className="size-6" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-bold text-[#F97316]">اختصارات الإدارة</p>
                <h1 className="mt-1 text-2xl font-black text-[#0F4C81]">إعدادات تطبيق الجوال</h1>
                {updatedAt && (
                  <p className="mt-1 text-xs text-slate-500">آخر حفظ: {new Date(updatedAt).toLocaleString("ar")}</p>
                )}
              </div>
            </div>
            <Link to="/admin" className="inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold hover:bg-slate-50">
              <ArrowRight className="size-4" aria-hidden="true" /> لوحة القيادة
            </Link>
          </header>

          {(error || notice) && (
            <div
              role={error ? "alert" : "status"}
              className={`flex items-center justify-between gap-3 rounded-xl border p-4 text-sm font-bold ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}
            >
              <span>{error || notice}</span>
              <button type="button" onClick={() => { setError(""); setNotice(""); }} aria-label="إغلاق التنبيه">
                <X className="size-4" />
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border bg-white p-10 text-sm font-bold text-slate-500">
              <Loader2 className="size-5 animate-spin" aria-hidden="true" /> جارٍ تحميل الإعدادات...
            </div>
          ) : (
            <>
              <section
                className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 shadow-sm ${form.is_app_enabled ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"}`}
              >
                <div>
                  <h2 className="text-lg font-black">حالة التطبيق</h2>
                  <p className={`mt-1 text-sm font-bold ${form.is_app_enabled ? "text-emerald-700" : "text-red-700"}`}>
                    {form.is_app_enabled ? "التطبيق يعمل ومتاح للعملاء" : "التطبيق متوقف حاليًا"}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.is_app_enabled}
                  disabled={saving}
                  onClick={toggleApp}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-black text-white disabled:opacity-60 ${form.is_app_enabled ? "bg-red-600 hover:bg-red-700" : "bg-emerald-600 hover:bg-emerald-700"}`}
                >
                  <Power className="size-4" aria-hidden="true" />
                  {form.is_app_enabled ? "إيقاف التطبيق" : "تشغيل التطبيق"}
                </button>
              </section>

              <form onSubmit={(event) => void save(event)} className="space-y-5 rounded-2xl border bg-white p-5 shadow-sm">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold">
                    اسم التطبيق
                    <input required maxLength={60} className={inputClass} value={form.app_name} onChange={(e) => setForm((c) => ({ ...c, app_name: e.target.value }))} />
                  </label>
                  <label className="text-sm font-bold">
                    رقم الواتساب (مع رمز الدولة)
                    <input required dir="ltr" inputMode="tel" maxLength={20} className={`${inputClass} text-left`} value={form.whatsapp_number} onChange={(e) => setForm((c) => ({ ...c, whatsapp_number: e.target.value }))} placeholder="967772399744" />
                  </label>
                  <label className="text-sm font-bold">
                    رسوم التوصيل (ريال يمني)
                    <input required type="number" min={0} step="1" inputMode="numeric" className={inputClass} value={form.delivery_fee} onChange={(e) => setForm((c) => ({ ...c, delivery_fee: Number(e.target.value) }))} />
                  </label>
                  <div className="text-sm font-bold">
                    اللون الرئيسي
                    <div className="mt-1 flex items-center gap-2">
                      <input type="color" aria-label="اختيار اللون الرئيسي" className="h-11 w-14 cursor-pointer rounded-xl border border-slate-300 bg-white p-1" value={safeColor(form.primary_color)} onChange={(e) => setForm((c) => ({ ...c, primary_color: e.target.value.toUpperCase() }))} />
                      <input dir="ltr" maxLength={7} aria-label="رمز اللون" className={`${inputClass} mt-0 text-left`} value={form.primary_color} onChange={(e) => setForm((c) => ({ ...c, primary_color: e.target.value }))} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {COLOR_SWATCHES.map((color) => (
                        <button key={color} type="button" aria-label={`اختيار اللون ${color}`} onClick={() => setForm((c) => ({ ...c, primary_color: color }))} className={`size-7 rounded-full border-2 ${form.primary_color.toUpperCase() === color ? "border-slate-900" : "border-white shadow"}`} style={{ backgroundColor: color }} />
                      ))}
                    </div>
                  </div>
                </div>

                {schema.hasLogo ? (
                  <ImageField label="شعار التطبيق" value={form.logo_url} uploading={uploading === "logo_url"} square onPick={(file) => void uploadImage("logo_url", file)} onClear={() => setForm((c) => ({ ...c, logo_url: null }))} />
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-xs font-bold text-slate-500">
                    شعار التطبيق: جدول الإعدادات الحالي في قاعدة البيانات لا يحتوي على عمود للشعار، فلا يمكن حفظه الآن.
                  </p>
                )}
                <ImageField label="صورة البانر الرئيسي" value={form.banner_url} uploading={uploading === "banner_url"} onPick={(file) => void uploadImage("banner_url", file)} onClear={() => setForm((c) => ({ ...c, banner_url: null }))} />

                <div className="rounded-2xl p-4 text-white" style={{ backgroundColor: safeColor(form.primary_color) }}>
                  <p className="text-xs opacity-80">معاينة سريعة</p>
                  <div className="mt-2 flex items-center gap-3">
                    {form.logo_url ? (
                      <img src={form.logo_url} alt="" className="size-10 rounded-xl bg-white object-contain p-1" />
                    ) : (
                      <span className="grid size-10 place-items-center rounded-xl bg-white/20"><Smartphone className="size-5" aria-hidden="true" /></span>
                    )}
                    <span className="text-lg font-black">{form.app_name || "اسم التطبيق"}</span>
                  </div>
                </div>

                <button type="submit" disabled={saving || uploading !== null} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#F97316] px-5 text-base font-black text-white hover:bg-orange-600 disabled:opacity-60">
                  {saving ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Save className="size-5" aria-hidden="true" />}
                  حفظ الإعدادات
                </button>
              </form>

              <InternationalProductsManager />
            </>
          )}
        </div>
      </main>
    </AdminRouteGuard>
  );
}

function ImageField({
  label,
  value,
  uploading,
  square,
  onPick,
  onClear,
}: {
  label: string;
  value: string | null;
  uploading: boolean;
  square?: boolean;
  onPick: (file?: File) => void;
  onClear: () => void;
}) {
  return (
    <div className="text-sm font-bold">
      {label}
      <div className="mt-2 flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-slate-300 p-3">
        <div className={`grid shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100 ${square ? "size-24" : "h-24 w-44"}`}>
          {value ? (
            <img src={value} alt={label} className={`size-full ${square ? "object-contain" : "object-cover"}`} />
          ) : (
            <ImagePlus className="size-7 text-slate-400" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm font-bold hover:bg-slate-50">
            {uploading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ImagePlus className="size-4" aria-hidden="true" />}
            {value ? "تغيير الصورة" : "رفع صورة"}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {value && (
            <button type="button" onClick={onClear} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-red-200 px-4 text-sm font-bold text-red-700 hover:bg-red-50">
              <Trash2 className="size-4" aria-hidden="true" /> إزالة
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
