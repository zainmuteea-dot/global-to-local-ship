import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Globe2, ImagePlus, Loader2, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
const TABLE = "international_products";
const BUCKET = "product-images";
const MIGRATION = "20261213010000_international_products";

export const INTL_STORES = [
  { id: "shein", label: "SHEIN" },
  { id: "aliexpress", label: "AliExpress" },
  { id: "amazon", label: "Amazon" },
  { id: "noon", label: "Noon" },
  { id: "temu", label: "TEMU" },
  { id: "ebay", label: "eBay" },
  { id: "other", label: "متجر آخر" },
] as const;

const CURRENCIES = [
  { id: "SAR", label: "ر.س سعودي" },
  { id: "USD", label: "$ دولار" },
  { id: "YER", label: "ر.ي يمني" },
] as const;

type Product = {
  id: string;
  store: string;
  name: string;
  price: number;
  old_price: number | null;
  currency: string;
  image_url: string;
  product_url: string;
  is_active: boolean;
  sort_order: number;
};

type Draft = {
  store: string;
  name: string;
  price: string;
  old_price: string;
  currency: string;
  image_url: string;
  product_url: string;
};

const EMPTY: Draft = { store: "shein", name: "", price: "", old_price: "", currency: "SAR", image_url: "", product_url: "" };

const inputClass =
  "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#F97316] focus:ring-2 focus:ring-orange-100";

function isMissingTable(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message ?? "");
}

function isHttps(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const storeLabel = (id: string) => INTL_STORES.find((s) => s.id === id)?.label ?? id;
const currencyLabel = (id: string) => CURRENCIES.find((c) => c.id === id)?.label ?? id;

export function InternationalProductsManager() {
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState<Draft>({ ...EMPTY });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: e } = await db
      .from(TABLE)
      .select("id,store,name,price,old_price,currency,image_url,product_url,is_active,sort_order")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });
    if (e) {
      if (isMissingTable(e)) setMissing(true);
      else setError(`تعذر تحميل المنتجات الدولية: ${e.message}`);
    } else {
      setMissing(false);
      setItems(
        (data ?? []).map((r: any) => ({ ...r, price: Number(r.price ?? 0), old_price: r.old_price == null ? null : Number(r.old_price) })),
      );
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function upload(file?: File) {
    if (!file) return;
    setError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return setError("اختر صورة بصيغة JPG أو PNG أو WEBP.");
    if (file.size > 5 * 1024 * 1024) return setError("حجم الصورة يجب ألا يتجاوز 5 ميغابايت.");
    setUploading(true);
    try {
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `mobile-app/international/${crypto.randomUUID()}.${ext}`;
      const { data, error: e } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
      if (e) throw e;
      const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(data.path);
      setDraft((d) => ({ ...d, image_url: urlData.publicUrl }));
    } catch (e) {
      setError(`تعذر رفع الصورة: ${e instanceof Error ? e.message : "خطأ غير معروف"}`);
    } finally {
      setUploading(false);
    }
  }

  function startEdit(p: Product) {
    setEditingId(p.id);
    setDraft({
      store: p.store,
      name: p.name,
      price: String(p.price),
      old_price: p.old_price == null ? "" : String(p.old_price),
      currency: p.currency,
      image_url: p.image_url,
      product_url: p.product_url,
    });
    setError("");
    setNotice("");
  }

  function cancelEdit() {
    setEditingId(null);
    setDraft({ ...EMPTY });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const name = draft.name.trim();
    const price = Number(draft.price);
    const oldPrice = draft.old_price.trim() ? Number(draft.old_price) : null;
    const image = draft.image_url.trim();
    const link = draft.product_url.trim();
    if (name.length < 2) return setError("اكتب اسم المنتج (حرفان على الأقل).");
    if (!draft.price.trim() || !Number.isFinite(price) || price < 0) return setError("اكتب سعرًا صحيحًا.");
    if (oldPrice !== null && (!Number.isFinite(oldPrice) || oldPrice < 0)) return setError("السعر القديم غير صحيح.");
    if (!isHttps(image)) return setError("ارفع صورة للمنتج أو ضع رابط صورة يبدأ بـ https://");
    if (!isHttps(link)) return setError("ضع رابط المنتج في المتجر ويبدأ بـ https://");

    setSaving(true);
    const payload = {
      store: draft.store,
      name,
      price,
      old_price: oldPrice,
      currency: draft.currency,
      image_url: image,
      product_url: link,
      updated_at: new Date().toISOString(),
    };
    const { error: e } = editingId
      ? await db.from(TABLE).update(payload).eq("id", editingId)
      : await db.from(TABLE).insert({ ...payload, is_active: true, sort_order: items.length });
    setSaving(false);
    if (e) return setError(isMissingTable(e) ? `جدول المنتجات الدولية غير موجود. طبّق الترحيل ${MIGRATION} أولًا.` : `تعذر حفظ المنتج: ${e.message}`);
    setNotice(editingId ? "تم تحديث المنتج." : "تمت إضافة المنتج وسيظهر في رئيسية التطبيق.");
    cancelEdit();
    void load();
  }

  async function toggle(p: Product) {
    const { error: e } = await db.from(TABLE).update({ is_active: !p.is_active, updated_at: new Date().toISOString() }).eq("id", p.id);
    if (e) return setError(`تعذر تحديث الحالة: ${e.message}`);
    setItems((list) => list.map((x) => (x.id === p.id ? { ...x, is_active: !p.is_active } : x)));
  }

  async function remove(p: Product) {
    if (!window.confirm(`حذف المنتج «${p.name}» من التطبيق؟`)) return;
    const { error: e } = await db.from(TABLE).delete().eq("id", p.id);
    if (e) return setError(`تعذر حذف المنتج: ${e.message}`);
    setItems((list) => list.filter((x) => x.id !== p.id));
    if (editingId === p.id) cancelEdit();
    setNotice("تم حذف المنتج.");
  }

  return (
    <section className="space-y-4 rounded-2xl border bg-white p-5 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-2xl bg-blue-50 text-[#0F4C81]">
          <Globe2 className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-lg font-black text-[#0F4C81]">المنتجات الدولية</h2>
          <p className="text-xs text-slate-500">تظهر في رئيسية التطبيق تحت «المتاجر العالمية»، وزر «اطلب الآن» يفتح نموذج الطلب برابط المنتج.</p>
        </div>
      </div>

      {(error || notice) && (
        <div
          role={error ? "alert" : "status"}
          className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-sm font-bold ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}
        >
          <span>{error || notice}</span>
          <button type="button" onClick={() => { setError(""); setNotice(""); }} aria-label="إغلاق التنبيه">
            <X className="size-4" />
          </button>
        </div>
      )}

      {missing ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800">
          جدول المنتجات الدولية غير موجود بعد في قاعدة البيانات. شغّل ملف الترحيل {MIGRATION} في محرر SQL في Supabase ثم حدّث الصفحة.
        </p>
      ) : (
        <>
          <form onSubmit={(e) => void submit(e)} className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm font-black">{editingId ? "تعديل منتج" : "إضافة منتج دولي"}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-bold">
                المتجر
                <select className={inputClass} value={draft.store} onChange={(e) => setDraft((d) => ({ ...d, store: e.target.value }))}>
                  {INTL_STORES.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-bold">
                اسم المنتج
                <input required maxLength={120} className={inputClass} value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="مثال: فستان صيفي" />
              </label>
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <label className="text-sm font-bold">
                  السعر
                  <input required type="number" min={0} step="0.01" inputMode="decimal" className={inputClass} value={draft.price} onChange={(e) => setDraft((d) => ({ ...d, price: e.target.value }))} />
                </label>
                <label className="text-sm font-bold">
                  العملة
                  <select className={inputClass} value={draft.currency} onChange={(e) => setDraft((d) => ({ ...d, currency: e.target.value }))}>
                    {CURRENCIES.map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="text-sm font-bold">
                السعر قبل الخصم (اختياري)
                <input type="number" min={0} step="0.01" inputMode="decimal" className={inputClass} value={draft.old_price} onChange={(e) => setDraft((d) => ({ ...d, old_price: e.target.value }))} />
              </label>
              <label className="text-sm font-bold sm:col-span-2">
                رابط المنتج في المتجر
                <input required dir="ltr" className={`${inputClass} text-left`} value={draft.product_url} onChange={(e) => setDraft((d) => ({ ...d, product_url: e.target.value }))} placeholder="https://..." />
              </label>
            </div>

            <div className="text-sm font-bold">
              صورة المنتج
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-xl bg-white">
                  {draft.image_url ? (
                    <img src={draft.image_url} alt="" className="size-full object-cover" />
                  ) : (
                    <ImagePlus className="size-7 text-slate-400" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border bg-white px-4 text-sm font-bold hover:bg-slate-50">
                    {uploading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ImagePlus className="size-4" aria-hidden="true" />}
                    رفع صورة
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                  <input dir="ltr" className={`${inputClass} text-left`} value={draft.image_url} onChange={(e) => setDraft((d) => ({ ...d, image_url: e.target.value }))} placeholder="أو ضع رابط الصورة https://..." aria-label="رابط صورة المنتج" />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={saving || uploading} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0F4C81] px-5 text-sm font-black text-white hover:bg-[#0b3a63] disabled:opacity-60">
                {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : editingId ? <Save className="size-4" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
                {editingId ? "حفظ التعديل" : "إضافة المنتج"}
              </button>
              {editingId && (
                <button type="button" onClick={cancelEdit} className="inline-flex min-h-11 items-center gap-2 rounded-xl border bg-white px-5 text-sm font-bold">
                  إلغاء
                </button>
              )}
            </div>
          </form>

          {loading ? (
            <p className="flex items-center justify-center gap-2 py-6 text-sm font-bold text-slate-500">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> جارٍ التحميل...
            </p>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-sm font-bold text-slate-500">لا توجد منتجات دولية بعد.</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {items.map((p) => (
                <li key={p.id} className={`flex gap-3 rounded-xl border p-3 ${p.is_active ? "bg-white" : "bg-slate-50 opacity-70"}`}>
                  <img src={p.image_url} alt={p.name} className="size-20 shrink-0 rounded-lg bg-slate-100 object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#F97316]">{storeLabel(p.store)}</p>
                    <p className="truncate font-black">{p.name}</p>
                    <p className="text-sm font-bold text-[#0F4C81]">
                      {p.price.toLocaleString("ar")} {currencyLabel(p.currency)}
                      {p.old_price != null && p.old_price > p.price && (
                        <span className="mr-2 text-xs text-slate-400 line-through">{p.old_price.toLocaleString("ar")}</span>
                      )}
                    </p>
                    {!p.is_active && <p className="text-xs font-bold text-slate-500">مخفي من التطبيق</p>}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => startEdit(p)} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold hover:bg-slate-50">
                        <Pencil className="size-3.5" aria-hidden="true" /> تعديل
                      </button>
                      <button type="button" onClick={() => void toggle(p)} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold hover:bg-slate-50">
                        {p.is_active ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                        {p.is_active ? "إخفاء" : "إظهار"}
                      </button>
                      <button type="button" onClick={() => void remove(p)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-bold text-red-700 hover:bg-red-50">
                        <Trash2 className="size-3.5" aria-hidden="true" /> حذف
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
