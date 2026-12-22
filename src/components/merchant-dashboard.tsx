import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import useSWR from "swr";
import { Link } from "@tanstack/react-router";
import { BadgeCheck, Camera, ImagePlus, PackagePlus, Store, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSession } from "@/hooks/use-session";
import { createProductWebpVariants, createStoreWebp, productImageVariantPaths } from "@/lib/merchant-product-images";
import { supabase } from "@/integrations/supabase/client";
import {
  EMPTY_PRODUCT_IMAGE,
  formatDate,
  formatMoney,
  getSignedProductImage,
  orderStatusLabels,
  sendOrderNotificationToCustomer,
  productStatusLabels,
  type MerchantOrder,
  type MerchantProduct,
  type MerchantStorePrivate,
} from "@/lib/merchant-marketplace";

const db = supabase as any;

const merchantDashboardStyles = `
  .merchant-dashboard-theme { color: #17324b; }
  .merchant-dashboard-theme .md-hero {
    background-image: radial-gradient(circle at 1px 1px, rgba(255,255,255,.12) 1px, transparent 0), linear-gradient(110deg, #0B3A66, #0E4A7A 58%, #0B3A66);
    background-size: 18px 18px, auto;
  }
  .merchant-dashboard-theme .md-section { animation: md-enter .42s ease both; }
  .merchant-dashboard-theme .md-section:nth-of-type(2) { animation-delay: .04s; }
  .merchant-dashboard-theme .md-section:nth-of-type(3) { animation-delay: .08s; }
  .merchant-dashboard-theme .md-card { transition: transform .2s ease, box-shadow .2s ease, border-color .2s ease; }
  .merchant-dashboard-theme .md-card:hover { transform: translateY(-2px); box-shadow: 0 12px 28px rgba(11,58,102,.09); }
  .merchant-dashboard-theme .md-metric { border-color: color-mix(in srgb, var(--md-tone) 17%, white); }
  .merchant-dashboard-theme .md-metric-icon { color: var(--md-tone); background: var(--md-tone-bg); }
  .merchant-dashboard-theme .md-metric-navy { --md-tone: #0B3A66; --md-tone-bg: #E8F1FB; }
  .merchant-dashboard-theme .md-metric-orange { --md-tone: #F58220; --md-tone-bg: #FFF0E2; }
  .merchant-dashboard-theme .md-metric-green { --md-tone: #0C8F63; --md-tone-bg: #E3F8EF; }
  .merchant-dashboard-theme .md-metric-gold { --md-tone: #D99A00; --md-tone-bg: #FFF6DC; }
  .merchant-dashboard-theme .md-metric p:last-child { color: var(--md-tone); }
  .merchant-dashboard-theme .md-live-dot { animation: md-pulse 1.8s ease-out infinite; }
  @keyframes md-enter { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes md-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(52,211,153,.4); } 55% { box-shadow: 0 0 0 6px rgba(52,211,153,0); } }
  @media (prefers-reduced-motion: reduce) {
    .merchant-dashboard-theme *, .merchant-dashboard-theme *::before, .merchant-dashboard-theme *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; scroll-behavior: auto !important; transition-duration: .01ms !important; }
  }

  /* Layout inspired by the supplied merchant-dashboard reference, scoped to this page. */
  .merchant-dashboard-theme {
    max-width: 1580px !important;
    padding: 26px !important;
    gap: 22px !important;
    color: #0B2440;
    background:
      radial-gradient(1200px 520px at 88% -8%, rgba(245,130,32,.08), transparent 60%),
      radial-gradient(900px 460px at 6% 4%, rgba(11,58,102,.06), transparent 62%),
      #F2F6FC !important;
    font-family: 'Tajawal', 'Cairo', system-ui, -apple-system, 'Segoe UI', sans-serif;
  }
  .merchant-dashboard-theme .md-hero {
    min-height: 150px;
    border: 1px solid rgba(255,255,255,.14);
    border-radius: 26px;
    box-shadow: 0 18px 48px rgba(6,36,64,.22);
    background-image:
      radial-gradient(circle at 1px 1px, rgba(255,255,255,.12) 1px, transparent 0),
      radial-gradient(520px 240px at 92% 110%, rgba(255,197,49,.18), transparent 72%),
      linear-gradient(118deg, #10507F 0%, #0B3A66 48%, #05203A 100%);
    background-size: 18px 18px, auto, auto;
  }
  .merchant-dashboard-theme .md-hero h1 { text-shadow: 0 2px 18px rgba(0,0,0,.18); }
  .merchant-dashboard-theme .md-section { animation: md-enter .48s cubic-bezier(.22,.8,.24,1) both; }
  .merchant-dashboard-theme .md-card {
    overflow: hidden;
    border-color: #DCE5F2;
    border-radius: 18px;
    box-shadow: 0 1px 2px rgba(11,58,102,.07), 0 2px 6px rgba(11,58,102,.05);
  }
  .merchant-dashboard-theme .md-card:hover {
    border-color: #CEDCEC;
    box-shadow: 0 8px 24px rgba(11,58,102,.10), 0 2px 6px rgba(11,58,102,.05);
  }
  .merchant-dashboard-theme .md-card > div:first-child {
    border-bottom: 1px solid #EDF2F9;
    background: linear-gradient(180deg, #FCFDFF, #F7FAFE);
  }
  .merchant-dashboard-theme .md-metric {
    min-height: 110px;
    position: relative;
    border-radius: 17px;
  }
  .merchant-dashboard-theme .md-metric::before {
    content: '';
    position: absolute;
    inset: 0 0 0 auto;
    width: 4px;
    border-radius: 0 4px 4px 0;
    background: var(--md-tone);
  }
  .merchant-dashboard-theme .md-metric:hover { transform: translateY(-3px); }
  .merchant-dashboard-theme .md-metric-icon { border-radius: 12px; }
  .merchant-dashboard-theme .md-workspace-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.62fr) minmax(300px, 1fr);
    grid-template-areas: 'form profile' 'form shisha';
    align-items: start;
    gap: 18px;
    min-width: 0;
  }
  .merchant-dashboard-theme .md-form-area { grid-area: form; min-width: 0; }
  .merchant-dashboard-theme .md-store-area { grid-area: profile; min-width: 0; }
  .merchant-dashboard-theme .md-shisha-area { grid-area: shisha; min-width: 0; margin: 0; }
  .merchant-dashboard-theme .md-products { scroll-margin-top: 20px; }
  .merchant-dashboard-theme .md-inventory-row {
    border-color: #DCE5F2;
    border-radius: 13px;
    background: #fff;
    transition: border-color .2s ease, box-shadow .2s ease, transform .2s ease;
  }
  .merchant-dashboard-theme .md-inventory-row:hover {
    border-color: #BFD1E6;
    box-shadow: 0 6px 18px rgba(11,58,102,.08);
    transform: translateY(-1px);
  }
  .merchant-dashboard-theme .md-order-row {
    border-color: #DCE5F2;
    border-radius: 14px;
    background: #fff;
  }
  .merchant-dashboard-theme .md-products-link {
    display: block;
    width: 100%;
    padding: 0;
    border: 0;
    border-radius: 17px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: right;
    cursor: pointer;
  }
  .merchant-dashboard-theme .md-products-link .md-card { height: 100%; }
  .merchant-dashboard-theme .md-products-link:focus-visible { outline: 3px solid rgba(245,130,32,.55); outline-offset: 3px; }
  .merchant-dashboard-theme .md-store-products-summary { min-width: 0; }
  .merchant-dashboard-theme .md-orders-table th { white-space: nowrap; }
  .merchant-dashboard-theme .md-orders-table td { vertical-align: middle; }
  .merchant-dashboard-theme .md-orders-table tbody tr + tr { border-top: 1px solid #E8EEF6; }
  .merchant-dashboard-theme .md-orders-table tbody tr:hover { background: #F8FAFD; }
  @media (min-width: 1101px) {
    .merchant-dashboard-theme .md-form-area form { grid-template-columns: minmax(0, 1fr) 250px; }
  }
  @media (min-width: 1450px) {
    .merchant-dashboard-theme .md-form-area form { grid-template-columns: minmax(0, 1fr) 280px; }
  }
  @media (max-width: 1100px) {
    .merchant-dashboard-theme { padding: 20px !important; gap: 18px !important; }
    .merchant-dashboard-theme .md-workspace-grid {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: 'form' 'profile' 'shisha';
    }
    .merchant-dashboard-theme [aria-label='ملخص المتجر'] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 640px) {
    .merchant-dashboard-theme { padding: 12px !important; gap: 14px !important; }
    .merchant-dashboard-theme .md-hero { border-radius: 20px; padding: 20px; }
    .merchant-dashboard-theme .md-hero h1 { font-size: 23px; }
    .merchant-dashboard-theme [aria-label='ملخص المتجر'] { gap: 10px; }
    .merchant-dashboard-theme .md-metric { min-height: 92px; }
  }
`;

async function loadMyStore() {
  const { data, error } = await db.rpc("merchant_get_my_store");
  if (error) throw error;
  return Array.isArray(data) ? (data[0] as MerchantStorePrivate | undefined) ?? null : (data as MerchantStorePrivate | null);
}

async function loadMyProducts(storeId: string) {
  const { data, error } = await db
    .from("merchant_products")
    .select("id,store_id,title,description,category,price,old_price,discount_percent,sku,currency,stock,image_path,status,review_note,created_at,updated_at")
    .eq("store_id", storeId)
    .neq("status", "archived")
    .order("created_at", { ascending: false });
  if (error) throw error;
  const products = (data ?? []) as MerchantProduct[];
  const images = await Promise.all(products.map((product) => getSignedProductImage(product.image_path, 400)));
  return products.map((product, index) => ({ ...product, image_url: images[index] ?? null }));
}

async function loadMyOrders(storeId: string) {
  const { data, error } = await db.from("merchant_orders").select("*").eq("store_id", storeId).order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as MerchantOrder[];
}

export function MerchantDashboard() {
  const { user, loading: authLoading } = useSession();
  const [showProducts, setShowProducts] = useState(false);
  const productsSectionRef = useRef<HTMLElement | null>(null);
  const addProductMode = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "add-product";
  const { data: store, isLoading: storeLoading, error: storeError, mutate: mutateStore } = useSWR(
    user ? ["merchant-my-store", user.id] : null,
    loadMyStore,
  );
  const { data: products = [], error: productsError, mutate: mutateProducts } = useSWR(
    store ? ["merchant-products", store.id] : null,
    ([, storeId]) => loadMyProducts(storeId),
  );
  const { data: orders = [], error: ordersError, mutate: mutateOrders } = useSWR(
    store ? ["merchant-orders", store.id] : null,
    ([, storeId]) => loadMyOrders(storeId),
  );
  useEffect(() => {
    const refreshStore = () => { void mutateStore(); };
    const refreshFromStorage = (event: StorageEvent) => {
      if (event.key === "merchant-store-updated") refreshStore();
    };
    window.addEventListener("merchant-store-updated", refreshStore);
    window.addEventListener("storage", refreshFromStorage);
    return () => {
      window.removeEventListener("merchant-store-updated", refreshStore);
      window.removeEventListener("storage", refreshFromStorage);
    };
  }, [mutateStore]);

  const deliveredInYER = orders.filter(
    (order) => order.status === "delivered" && order.currency === "YER",
  );
  const sellerShareInYER = deliveredInYER.reduce(
    (sum, order) => sum + Number(order.seller_amount),
    0,
  );
  const pendingOrders = orders.filter((order) => !["delivered", "cancelled"].includes(order.status)).length;

  useEffect(() => {
    if (!showProducts) return;
    productsSectionRef.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
  }, [showProducts]);

  if (authLoading || storeLoading) {
    return (
      <main dir="rtl" className="mx-auto max-w-6xl px-4 py-12">
        <h1 className="mb-4 text-2xl font-bold">بوابة التاجر</h1>
        <p className="text-sm text-muted-foreground">جارٍ تحميل بوابة التاجر…</p>
      </main>
    );
  }
  if (storeError) {
    return (
      <main dir="rtl" className="mx-auto max-w-6xl px-4 py-12">
        <h1 className="mb-4 text-2xl font-bold">بوابة التاجر</h1>
        <Card><CardContent className="py-10 text-center text-destructive">تعذر التحقق من المتجر. حدّث الصفحة أو تواصل مع الإدارة.</CardContent></Card>
      </main>
    );
  }
  if (!store) {
    return (
      <main dir="rtl" className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="mb-4 text-2xl font-bold">بوابة التاجر</h1>
        <Card className="rounded-3xl"><CardHeader><div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Store aria-hidden="true" /></div><CardTitle>لا يوجد متجر مرتبط بحسابك</CardTitle><CardDescription>تُنشئ الإدارة حسابات المتاجر بعد مراجعة بيانات التاجر. تواصل مع فريق السوق الشامل لبدء التسجيل.</CardDescription></CardHeader></Card>
      </main>
    );
  }

  if (addProductMode) {
    return (
      <main dir="rtl" className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-8 sm:px-6 lg:px-8">
        <Link to="/merchant" className="w-fit text-sm font-semibold text-primary hover:underline">العودة إلى لوحة متجري</Link>
        <header><Badge variant="secondary">{store.name}</Badge><h1 className="mt-3 text-3xl font-bold">إضافة منتج</h1><p className="mt-2 text-muted-foreground">أضف صورة واضحة ووصفًا وسعرًا وكمية. سيظهر المنتج للزبائن بعد اعتماد الإدارة.</p></header>
        <ProductForm store={store} onCreated={() => void mutateProducts()} />
      </main>
    );
  }

  return (
    <main dir="rtl" className="merchant-dashboard-theme mx-auto flex min-h-screen w-full max-w-[1240px] flex-col gap-4 bg-[#f3f7fc] px-3 py-4 sm:gap-5 sm:px-6 sm:py-7 xl:px-8">
      <style>{merchantDashboardStyles}</style>
      <header className="md-section md-hero relative isolate overflow-hidden rounded-2xl bg-gradient-to-l from-[#0B3A66] via-[#0E4577] to-[#0B3A66] p-5 text-white shadow-xl shadow-[#0B3A66]/15 sm:rounded-[28px] sm:p-7 lg:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -left-16 -top-24 -z-10 size-72 rounded-full bg-[#F58220]/25 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 right-1/3 -z-10 size-56 rounded-full bg-white/10 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-sm font-semibold"><span className={`md-live-dot size-2 rounded-full ${store.status === "active" ? "bg-emerald-400" : "bg-rose-400"}`} />{store.status === "active" ? "المتجر نشط" : "المتجر موقوف"}</span>
              <span className="rounded-full bg-[#F58220] px-3 py-1.5 text-xs font-bold text-white">بوابة التاجر</span>
            </div>
            <h1 className="mt-5 text-3xl font-extrabold tracking-tight sm:text-4xl">مرحبًا بك في {store.name}</h1>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-white/75 sm:text-base">أدر منتجاتك وطلباتك من مكان واحد، وتابع أداء متجرك بكل وضوح.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-36 rounded-2xl border border-white/15 bg-white/10 px-5 py-3 backdrop-blur-sm"><p className="text-xs text-white/70">حالة المتجر</p><p className="mt-1 text-2xl font-extrabold">{store.status === "active" ? "نشط" : "متوقف"}</p></div>
            <Button asChild disabled={store.status !== "active"} className="min-h-11 w-full rounded-xl bg-[#F58220] px-5 font-bold text-white shadow-lg shadow-black/10 transition-colors hover:bg-[#e97514] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFC531] focus-visible:ring-offset-2 sm:w-auto"><a href="/merchant?view=add-product"><PackagePlus aria-hidden="true" className="ml-2 size-4" />أضف منتج</a></Button>
          </div>
        </div>
        <div aria-hidden="true" className="absolute bottom-0 right-0 h-1 w-1/3 bg-gradient-to-l from-[#F58220] to-[#FFC531]" />
      </header>

      <section className="md-section grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4" aria-label="ملخص المتجر">
        <button
          type="button"
          aria-label={showProducts ? "إخفاء إدارة المنتجات" : "عرض إدارة المنتجات"}
          aria-expanded={showProducts}
          aria-controls="merchant-products"
          onClick={() => setShowProducts((visible) => !visible)}
          className="md-products-link rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F58220] focus-visible:ring-offset-2"
        >
          <Metric tone="navy" icon={<PackagePlus aria-hidden="true" />} label="المنتجات" value={products.length.toLocaleString("ar-YE")} />
        </button>
        <Metric tone="orange" icon={<Truck aria-hidden="true" />} label="الطلبات النشطة" value={pendingOrders.toLocaleString("ar-YE")} />
        <Metric tone="green" icon={<BadgeCheck aria-hidden="true" />} label="حصة التاجر من الطلبات المسلّمة · YER" value={formatMoney(sellerShareInYER, "YER")} />
        <Metric tone="gold" icon={<Store aria-hidden="true" />} label="عمولة المنصة" value={`${(Number(store.commission_rate) * 100).toLocaleString("ar-YE")}٪`} />
      </section>

      {store.status === "suspended" && <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">المتجر موقوف مؤقتًا. يمكنك الاطلاع على بياناتك، لكن الإضافة والطلبات الجديدة غير متاحة.</p>}

      <section aria-label="إضافة المنتجات وبيانات المتجر" className="md-section md-workspace-grid">
        <div className="md-form-area">
          <ProductForm store={store} onCreated={() => void mutateProducts()} />
        </div>
        <div className="md-store-area">
          <StoreProfile store={store} onSaved={() => void mutateStore()} />
        </div>

        <section aria-labelledby="merchant-store-products-heading" className="md-section md-shisha-area md-store-products rounded-3xl border border-[#0B3A66]/10 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Badge variant="secondary" className="mb-2">ملخص المتجر</Badge>
              <h2 id="merchant-store-products-heading" className="text-lg font-bold">منتجات المتجر</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">إدارة الأسعار والمخزون والمراجعة من قسم واحد عند الحاجة.</p>
            </div>
            <PackagePlus aria-hidden="true" className="mt-1 size-5 shrink-0 text-[#0B3A66]" />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-[#DCE5F2] bg-[#F8FAFD] p-3">
              <p className="text-xs text-muted-foreground">إجمالي المنتجات</p>
              <p className="mt-1 font-extrabold text-[#0B3A66]">{products.length.toLocaleString("ar-YE")}</p>
            </div>
            <div className="rounded-xl border border-[#DCE5F2] bg-[#F8FAFD] p-3">
              <p className="text-xs text-muted-foreground">معسلات وشيشة</p>
              <p className="mt-1 font-extrabold text-[#0B3A66]">{products.filter(isShishaProduct).length.toLocaleString("ar-YE")}</p>
            </div>
          </div>
          <div className="mt-3 grid gap-2" aria-label="معاينة منتجات المتجر">
            {products.slice(0, 2).map((product) => (
              <article key={product.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-[#DCE5F2] bg-white p-2.5">
                <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#F2F6FC]">
                  {product.image_url ? <img src={product.image_url} alt={product.title} className="size-full object-cover" loading="lazy" /> : <PackagePlus aria-hidden="true" className="size-5 text-[#0B3A66]/50" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#0B2440]">{product.title}</p>
                  <p className="mt-1 truncate text-xs text-muted-foreground">{formatMoney(Number(product.price), product.currency)} · {productStatusLabels[product.status]}</p>
                </div>
              </article>
            ))}
            {products.length === 0 && <p className="rounded-xl border border-dashed border-[#DCE5F2] p-3 text-center text-xs text-muted-foreground">لا توجد منتجات مضافة بعد.</p>}
          </div>
          <Button type="button" variant="outline" className="mt-3 min-h-10 w-full border-[#0B3A66]/20 font-semibold text-[#0B3A66] hover:bg-[#0B3A66]/5" onClick={() => setShowProducts(true)}>
            عرض إدارة المنتجات
          </Button>
        </section>
      </section>

      <section
        ref={productsSectionRef}
        id="merchant-products"
        aria-label="إدارة المنتجات"
        className="md-section md-products"
        hidden={!showProducts}
      >
        {showProducts && (
          <ProductInventory
            products={products}
            error={productsError}
            onSaved={() => void mutateProducts()}
            active={store.status === "active"}
          />
        )}
      </section>

      <section aria-label="طلبات المتجر" className="md-section md-orders">
        <MerchantOrders orders={orders} error={ordersError} onStatusChanged={() => { void mutateOrders(); void mutateProducts(); }} />
      </section>
    </main>
  );
}

function Metric({ icon, label, value, tone = "navy" }: { icon: ReactNode; label: string; value: string; tone?: "navy" | "orange" | "green" | "gold" }) {
  return <Card className={`md-card md-metric md-metric-${tone} rounded-2xl border bg-white shadow-sm`}><CardContent className="flex min-h-24 items-center gap-3 p-4 sm:p-5"><div className="md-metric-icon flex size-11 shrink-0 items-center justify-center rounded-2xl">{icon}</div><div className="min-w-0"><p className="text-xs leading-5 text-muted-foreground sm:text-sm">{label}</p><p className="mt-1 break-words text-lg font-extrabold sm:text-xl">{value}</p></div></CardContent></Card>;
}

function StoreProfile({ store, onSaved }: { store: MerchantStorePrivate; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: store.name,
    description: store.description,
    contact_phone: store.contact_phone,
    city: store.city,
  });
  const [storeImagePath, setStoreImagePath] = useState<string | null>(
    store.store_image_path ?? null,
  );
  const [storeImageFile, setStoreImageFile] = useState<File | null>(null);
  const [storeImagePreview, setStoreImagePreview] = useState<string | null>(null);
  const [storeImageFit, setStoreImageFit] = useState<"cover" | "contain">(
    store.store_image_fit ?? "cover",
  );
  const [storeImagePosition, setStoreImagePosition] = useState<"left" | "center" | "right">(
    store.store_image_position ?? "center",
  );
  const [savedStoreImageUrl, setSavedStoreImageUrl] = useState<string | null>(null);
  const storeImageInput = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    if (storeImagePath) {
      void getSignedProductImage(storeImagePath).then((url) => {
        if (active) setSavedStoreImageUrl(url);
      });
    } else {
      setSavedStoreImageUrl(null);
    }
    return () => {
      active = false;
    };
  }, [storeImagePath]);

  function selectStoreImage(file?: File) {
    if (!file) return;
    if (
      ["image/jpeg", "image/png", "image/webp"].includes(file.type) === false ||
      file.size > 6 * 1024 * 1024
    ) {
      setMessage("اختر صورة JPG أو PNG أو WebP بحجم لا يتجاوز 6 ميجابايت.");
      return;
    }
    if (storeImagePreview) URL.revokeObjectURL(storeImagePreview);
    setStoreImageFile(file);
    setStoreImagePreview(URL.createObjectURL(file));
    setMessage("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    let nextImagePath = storeImagePath;
    let uploadedPath: string | null = null;
    if (storeImageFile) {
      let compressedStoreImage: File;
      try {
        compressedStoreImage = await createStoreWebp(storeImageFile);
      } catch {
        setBusy(false);
        setMessage("تعذر ضغط الصورة إلى WebP بحجم لا يتجاوز 300 كيلوبايت. جرّب صورة أصغر.");
        return;
      }
      uploadedPath = `${store.id}/store/${crypto.randomUUID()}.webp`;
      const { error: uploadError } = await supabase.storage
        .from("merchant-product-images")
        .upload(uploadedPath, compressedStoreImage, {
          contentType: "image/webp",
          cacheControl: "31536000",
          upsert: false,
        });
      if (uploadError) {
        setBusy(false);
        setMessage("تعذر رفع الصورة. تأكد من نوعها وحجمها ثم أعد المحاولة.");
        return;
      }
      nextImagePath = uploadedPath;
    }
    const { error } = await db
      .from("merchant_stores")
      .update({
        ...form,
        store_image_path: nextImagePath,
        store_image_fit: storeImageFit,
        store_image_position: storeImagePosition,
      })
      .eq("id", store.id);
    setBusy(false);
    if (error) {
      console.error("[merchant-store] extended profile update failed", {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      // Keep the basic profile editable while the optional store-image migration is absent.
      const { error: basicUpdateError } = await db
        .from("merchant_stores")
        .update(form)
        .eq("id", store.id);
      if (basicUpdateError) {
        console.error("[merchant-store] basic profile update failed", {
          code: basicUpdateError.code,
          message: basicUpdateError.message,
          details: basicUpdateError.details,
          hint: basicUpdateError.hint,
        });
        if (uploadedPath) {
          await supabase.storage.from("merchant-product-images").remove([uploadedPath]);
        }
        setMessage(`تعذر حفظ بيانات المتجر (الرمز ${basicUpdateError.code ?? "غير متوفر"}). لم تتغير البيانات.`);
        return;
      }
      if (uploadedPath) {
        await supabase.storage.from("merchant-product-images").remove([uploadedPath]);
      }
      setMessage("تم حفظ بيانات المتجر، لكن لم تُحفظ الصورة لأن تحديث قاعدة البيانات الخاص بصور المتاجر لم يُطبّق بعد.");
      onSaved();
      return;
    }
    if (store.store_image_path && store.store_image_path !== nextImagePath) {
      await supabase.storage.from("merchant-product-images").remove([store.store_image_path]);
    }
    setStoreImagePath(nextImagePath);
    setStoreImageFile(null);
    if (storeImagePreview) URL.revokeObjectURL(storeImagePreview);
    setStoreImagePreview(null);
    setMessage("تم حفظ بيانات المتجر وصورته.");
    window.dispatchEvent(new Event("merchant-store-updated"));
    onSaved();
  }

  return (
    <Card className="md-card rounded-2xl border-[#0B3A66]/10 shadow-sm">
      <CardHeader>
        <CardTitle>بيانات المتجر</CardTitle>
        <CardDescription>هذه المعلومات تظهر للعملاء في السوق.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="grid gap-3">
          <Field label="اسم المتجر">
            <Input
              required
              minLength={2}
              maxLength={100}
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </Field>
          <Field label="رقم التواصل">
            <Input
              required
              minLength={7}
              maxLength={24}
              inputMode="tel"
              value={form.contact_phone}
              onChange={(event) => setForm({ ...form, contact_phone: event.target.value })}
            />
          </Field>
          <Field label="المدينة">
            <Input
              maxLength={80}
              value={form.city}
              onChange={(event) => setForm({ ...form, city: event.target.value })}
            />
          </Field>
          <Field label="نبذة قصيرة">
            <Textarea
              maxLength={1000}
              rows={3}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </Field>
          <div className="grid gap-3 rounded-xl border p-3 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold">صورة المتجر</p>
                <p className="text-xs text-muted-foreground">
                  JPG أو PNG أو WebP، بحد أقصى 6 ميجابايت.
                </p>
              </div>
              <input
                ref={storeImageInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                aria-label="اختيار صورة المتجر"
                onChange={(event) => {
                  selectStoreImage(event.currentTarget.files?.[0]);
                  event.currentTarget.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={busy || store.status !== "active"}
                onClick={() => storeImageInput.current?.click()}
              >
                رفع صورة المتجر
              </Button>
            </div>
            {storeImagePreview || savedStoreImageUrl ? (
              <div className="flex min-h-36 items-center justify-center overflow-hidden rounded-xl bg-muted p-2">
                <img
                  src={storeImagePreview ?? savedStoreImageUrl ?? ""}
                  alt="معاينة صورة المتجر"
                  className="h-36 w-full rounded-lg"
                  style={{ objectFit: storeImageFit, objectPosition: storeImagePosition }}
                />
              </div>
            ) : (
              <div className="flex h-36 items-center justify-center rounded-xl bg-muted text-sm text-muted-foreground">
                تظهر الأيقونة الافتراضية إذا لم تُرفع صورة
              </div>
            )}
            {storeImageFile && (
              <p className="text-xs text-muted-foreground">{storeImageFile.name}</p>
            )}
            {storeImagePath && (
              <Button
                type="button"
                variant="ghost"
                className="min-h-10 w-fit text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                disabled={busy}
                onClick={() => {
                  setStoreImagePath(null);
                  setSavedStoreImageUrl(null);
                  setStoreImageFile(null);
                  if (storeImagePreview) URL.revokeObjectURL(storeImagePreview);
                  setStoreImagePreview(null);
                }}
              >
                إزالة صورة المتجر
              </Button>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-medium">
                طريقة عرض الصورة
                <select
                  value={storeImageFit}
                  onChange={(event) => setStoreImageFit(event.target.value as "cover" | "contain")}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="cover">تغطية (Cover)</option>
                  <option value="contain">احتواء (Contain)</option>
                </select>
              </label>
              <label className="grid gap-1 text-xs font-medium">
                موضع الصورة
                <select
                  value={storeImagePosition}
                  onChange={(event) =>
                    setStoreImagePosition(event.target.value as "left" | "center" | "right")
                  }
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="left">يسار</option>
                  <option value="center">وسط</option>
                  <option value="right">يمين</option>
                </select>
              </label>
            </div>
          </div>
          {message && (
            <p role="status" className="text-sm text-muted-foreground">
              {message}
            </p>
          )}
          <Button type="submit" className="min-h-11 w-full rounded-xl bg-[#0B3A66] px-5 font-bold text-white hover:bg-[#082f54] focus-visible:ring-2 focus-visible:ring-[#FFC531] sm:w-auto" disabled={busy || store.status !== "active"}>
            {busy ? "جارٍ الحفظ…" : "حفظ بيانات المتجر"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function ProductForm({
  store,
  onCreated,
  presetCategory,
}: {
  store: MerchantStorePrivate;
  onCreated: () => void;
  presetCategory?: string;
}) {
  const [form, setForm] = useState({
    title: "",
    description: "",
    category: presetCategory ?? "",
    price: "",
    oldPrice: "",
    discountPercent: "",
    sku: "",
    currency: "YER" as MerchantProduct["currency"],
    stock: "1",
  });
  const [image, setImage] = useState<File | null>(null);
  const [selectedImagePath, setSelectedImagePath] = useState<string | null>(null);
  const [uploadedImagePath, setUploadedImagePath] = useState<string | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageUploadMessage, setImageUploadMessage] = useState("");
  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftImagePath, setDraftImagePath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  function resetForm() {
    setForm({
      title: "",
      description: "",
      category: presetCategory ?? "",
      price: "",
      oldPrice: "",
      discountPercent: "",
      sku: "",
      currency: "YER" as MerchantProduct["currency"],
      stock: "1",
    });
    setImage(null);
    setSelectedImagePath(null);
    setUploadedImagePath(null);
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setImagePreviewUrl(null);
    setImageUploadMessage("");
    setDraftId(null);
    setDraftImagePath(null);
    if (formElement) formElement.reset();
  }

  async function handleImageSelection(file: File | undefined) {
    if (!file) return;
    setMessage("");
    setImageUploadMessage("");
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 6 * 1024 * 1024
    ) {
      setImage(null);
      setSelectedImagePath(null);
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
      setImagePreviewUrl(null);
      setImageUploadMessage("ارفع صورة JPG أو PNG أو WebP بحجم لا يتجاوز 6 ميجابايت.");
      return;
    }
    const previousTemporaryPath = uploadedImagePath;
    setSelectedImagePath(null);
    setImage(file);
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setImagePreviewUrl(URL.createObjectURL(file));
    setUploadingImage(true);
    setImageUploadMessage("جارٍ ضغط الصورة إلى WebP بعرض أقصى 800px وجودة 70% وحجم أقصى 300 كيلوبايت…");
    let uploadedPaths: string[] = [];
    try {
      const variants = await createProductWebpVariants(file);
      const basePath = `${store.id}/${crypto.randomUUID()}`;
      for (const variant of variants) {
        const variantPath = `${basePath}-${variant.width}.webp`;
        const { error: uploadError } = await supabase.storage
          .from("merchant-product-images")
          .upload(variantPath, variant.file, {
            contentType: "image/webp",
            cacheControl: "31536000",
            upsert: false,
          });
        if (uploadError) throw uploadError;
        uploadedPaths.push(variantPath);
      }
      const fullVariantPath = `${basePath}-800.webp`;
      setSelectedImagePath(fullVariantPath);
      setUploadedImagePath(fullVariantPath);
      if (previousTemporaryPath && previousTemporaryPath !== draftImagePath) {
        const previousVariants = productImageVariantPaths(previousTemporaryPath);
        await supabase.storage
          .from("merchant-product-images")
          .remove(previousVariants ?? [previousTemporaryPath]);
      }
      setImageUploadMessage("تم ضغط الصورة ورفع نسختي WebP (400px و800px)، كل نسخة لا تتجاوز 300 كيلوبايت.");
    } catch (error) {
      if (uploadedPaths.length) {
        await supabase.storage.from("merchant-product-images").remove(uploadedPaths);
      }
      setImage(null);
      setImageUploadMessage(
        error instanceof Error && error.message.includes("200 KB")
          ? "تعذر ضغط الصورة إلى أقل من 200 كيلوبايت. جرّب صورة أصغر أو أوضح."
          : "تعذر تجهيز الصورة أو رفع نسختي WebP. أعد المحاولة بصورة JPG أو PNG أو WebP.",
      );
    } finally {
      setUploadingImage(false);
    }
  }

  async function persist() {
    if (!formElement?.reportValidity()) return;
    if (store.status !== "active") return;
    if (uploadingImage) {
      setMessage("انتظر اكتمال رفع الصورة.");
      return;
    }
     const price = Number(form.price);
    const oldPrice = form.oldPrice.trim() ? Number(form.oldPrice) : null;
    const discountPercent = form.discountPercent.trim() ? Number(form.discountPercent) : null;
    const stock = Number(form.stock);
    if (
      !Number.isFinite(price) ||
      price <= 0 ||
      !Number.isInteger(stock) ||
      stock < 0 ||
      stock > 1_000_000 ||
      (oldPrice !== null && (!Number.isFinite(oldPrice) || oldPrice <= price)) ||
      (discountPercent !== null &&
        (!Number.isInteger(discountPercent) || discountPercent < 1 || discountPercent > 99))
    ) {
      setMessage(
        "تحقق من السعر السابق والخصم والكمية. يجب أن يكون السعر السابق أعلى من السعر الحالي.",
      );
      return;
    }

    setBusy(true);
    setMessage("");
    const imagePath = selectedImagePath ?? draftImagePath ?? `${store.id}/${EMPTY_PRODUCT_IMAGE}`;

    const values = {
      store_id: store.id,
      title: form.title.trim(),
      description: form.description.trim(),
      category: presetCategory ?? form.category.trim(),
      price,
      old_price: oldPrice,
      discount_percent: discountPercent,
      sku: form.sku.trim() || null,
      currency: form.currency,
      stock,
      image_path: imagePath,
    };

    let productId = draftId;
    if (productId) {
      const { error } = await db
        .from("merchant_products")
        .update(values)
        .eq("id", productId)
        .eq("store_id", store.id);
      if (error) {
        setBusy(false);
        setMessage("تعذر تحديث المنتج. لم يتغير المنتج المحفوظ.");
        return;
      }
      if (draftImagePath && draftImagePath !== imagePath) {
        await supabase.storage
          .from("merchant-product-images")
          .remove(productImageVariantPaths(draftImagePath) ?? [draftImagePath]);
      }
    } else {
      const { data, error } = await db
        .from("merchant_products")
        .insert(values)
        .select("id")
        .single();
      if (error || !data) {
        const issue = error as {
          code?: string;
          message?: string;
          details?: string;
          hint?: string;
        } | null;
        console.error("[merchant-marketplace] product insert failed", {
          code: issue?.code,
          message: issue?.message,
          details: issue?.details,
          hint: issue?.hint,
        });
        setBusy(false);
        setMessage(
          error
            ? `تعذر حفظ المنتج (الرمز ${issue?.code ?? "غير متوفر"}): ${issue?.message ?? "خطأ غير معروف"}`
            : "تعذر حفظ المنتج: لم تُرجع قاعدة البيانات رقم المنتج. لا تعاود الإرسال قبل التحقق من قائمة المنتجات.",
        );
        return;
      }
      productId = data.id as string;
    }

    setDraftId(productId);
    setDraftImagePath(imagePath);
    setSelectedImagePath(null);
    setUploadedImagePath(null);
    setImage(null);
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setImagePreviewUrl(null);
    onCreated();

    const { error: submitError } = await db.rpc("merchant_submit_product", {
      _product_id: productId,
    });
    setBusy(false);
    if (submitError) {
      setMessage("تم حفظ المنتج، لكن تعذر إرساله للمراجعة. أعد المحاولة لاحقًا.");
      return;
    }

    resetForm();
    setMessage("تم الإرسال بنجاح. المنتج بانتظار اعتماد الإدارة.");
    onCreated();
  }

  return (
    <Card className="md-card rounded-2xl border-[#0B3A66]/10 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PackagePlus aria-hidden="true" className="size-5 text-primary" />{" "}
          {presetCategory ? "إضافة معسل أو منتج شيشة" : "إضافة منتج"}
        </CardTitle>
        <CardDescription>
          {presetCategory
            ? "أرسل المعسل لمراجعة الإدارة؛ التصنيف يضبط تلقائيًا إلى معسلات."
            : "أرسل المنتج للمراجعة؛ لن يظهر للعملاء قبل اعتماد الإدارة."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          ref={setFormElement}
          onSubmit={(event) => {
            event.preventDefault();
            void persist();
          }}
          className="grid min-w-0 gap-4 sm:gap-5 2xl:grid-cols-[minmax(0,1fr)_280px]"
        >
          <div className="grid min-w-0 content-start gap-4 sm:grid-cols-2">
          <Field label="اسم المنتج">
            <Input
              required
              minLength={2}
              maxLength={120}
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </Field>
          {!presetCategory && (
            <Field label="التصنيف">
              <Input
                maxLength={60}
                value={form.category}
                onChange={(event) => setForm({ ...form, category: event.target.value })}
                placeholder="مثال: عطور"
              />
            </Field>
          )}
          <Field label="السعر">
            <Input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={form.price}
              onChange={(event) => setForm({ ...form, price: event.target.value })}
            />
          </Field>
          <Field label="السعر السابق (اختياري)">
            <Input
              type="number"
              min="0.01"
              step="0.01"
              value={form.oldPrice}
              onChange={(event) => setForm({ ...form, oldPrice: event.target.value })}
            />
          </Field>
          <Field label="نسبة الخصم ٪ (اختياري)">
            <Input
              type="number"
              min="1"
              max="99"
              step="1"
              value={form.discountPercent}
              onChange={(event) => setForm({ ...form, discountPercent: event.target.value })}
            />
          </Field>
          <Field label="رقم الصنف (اختياري)">
            <Input
              maxLength={80}
              value={form.sku}
              onChange={(event) => setForm({ ...form, sku: event.target.value })}
            />
          </Field>
          <Field label="العملة">
            <select
              value={form.currency}
              onChange={(event) => setForm({ ...form, currency: event.target.value as MerchantProduct["currency"] })}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="YER">ريال يمني (YER)</option>
              <option value="SAR">ريال سعودي (SAR)</option>
              <option value="USD">دولار (USD)</option>
            </select>
          </Field>
          <Field label="الكمية المتاحة">
            <Input
              required
              type="number"
              min="0"
              max="1000000"
              step="1"
              value={form.stock}
              onChange={(event) => setForm({ ...form, stock: event.target.value })}
            />
          </Field>
        <div className="grid gap-1.5 text-sm font-medium">
          <span>صورة المنتج</span>
            <span className="text-xs font-normal text-muted-foreground">
              ارفع صورة واضحة للمنتج - JPG أو PNG أو WebP - بحد أقصى 6 ميجابايت. الصورة اختيارية.
            </span>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full border-[#0B3A66]/20 text-[#0B3A66] hover:border-[#0B3A66]/40 hover:bg-[#0B3A66]/5 sm:w-auto"
                disabled={busy || uploadingImage || store.status !== "active"}
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera aria-hidden="true" className="ml-2 size-4" />
                التقاط صورة بالكاميرا
            </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full border-[#0B3A66]/20 text-[#0B3A66] hover:border-[#0B3A66]/40 hover:bg-[#0B3A66]/5 sm:w-auto"
                disabled={busy || uploadingImage || store.status !== "active"}
                onClick={() => galleryInputRef.current?.click()}
              >
                <ImagePlus aria-hidden="true" className="ml-2 size-4" />
                اختيار من الصور
            </Button>
          </div>
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              onChange={(event) => {
                void handleImageSelection(event.target.files?.[0]);
                event.currentTarget.value = "";
              }}
              className="sr-only"
              tabIndex={-1}
              aria-label="التقاط صورة المنتج بالكاميرا"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => {
                void handleImageSelection(event.target.files?.[0]);
                event.currentTarget.value = "";
              }}
              className="sr-only"
              tabIndex={-1}
              aria-label="اختيار صورة المنتج من الصور"
            />
            {imagePreviewUrl && (
              <img
                src={imagePreviewUrl}
                alt="معاينة صورة المنتج"
                className="mt-2 h-36 w-full rounded-xl border object-cover"
              />
            )}
            {imageUploadMessage && (
              <span
                role="status"
                className={`text-xs font-medium ${selectedImagePath ? "text-primary" : "text-muted-foreground"}`}
              >
                {imageUploadMessage}
              </span>
            )}
            {image?.name && (
              <span className="text-xs font-normal text-muted-foreground">{image.name}</span>
            )}
        </div>
          <Field label="وصف المنتج" className="sm:col-span-2">
            <Textarea
              maxLength={1200}
              rows={3}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </Field>
          {message && (
            <p role="status" className="text-sm text-muted-foreground sm:col-span-2">
              {message}
            </p>
          )}
          <p className="flex items-center gap-2 text-xs text-muted-foreground sm:col-span-2">
            <ImagePlus aria-hidden="true" className="size-4" /> على الهاتف يمكنك التقاط الصورة
            مباشرة بالكاميرا، ولن تظهر للزبائن إلا بعد اعتماد الإدارة.
          </p>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" className="min-h-12 w-full rounded-xl bg-[#F58220] px-6 font-bold text-white shadow-sm transition-colors hover:bg-[#e97514] focus-visible:ring-2 focus-visible:ring-[#0B3A66] sm:w-auto" disabled={busy || uploadingImage || store.status !== "active"}>
              {busy ? "جارٍ الإرسال…" : "إرسال للمراجعة"}
            </Button>
        </div>
          </div>
          <aside aria-label="معاينة المنتج" className="rounded-2xl border border-[#0B3A66]/10 bg-gradient-to-b from-[#0B3A66]/[0.035] to-white p-4 2xl:sticky 2xl:top-6 2xl:self-start">
            <div className="mb-3 flex items-center justify-between gap-2"><p className="font-bold text-[#0B3A66]">معاينة المنتج</p><span className="rounded-full bg-[#F58220]/10 px-2.5 py-1 text-xs font-semibold text-[#C65E0C]">مباشرة</span></div>
            <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-muted/70">
              {imagePreviewUrl ? <img src={imagePreviewUrl} alt="معاينة المنتج" className="h-full w-full object-cover" /> : <div className="grid justify-items-center gap-2 text-muted-foreground"><ImagePlus aria-hidden="true" className="size-9" /><span className="text-xs">ستظهر صورة المنتج هنا</span></div>}
            </div>
            <div className="mt-4 space-y-2">
              <p className="line-clamp-2 min-h-6 font-bold">{form.title.trim() || "اسم المنتج"}</p>
              <p className="line-clamp-3 min-h-12 text-sm leading-6 text-muted-foreground">{form.description.trim() || "سيظهر وصف المنتج هنا بعد إدخاله."}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"><span className="font-extrabold text-[#F58220]">{form.price ? formatMoney(Number(form.price), form.currency) : "السعر"}</span><span className="rounded-full bg-[#0B3A66]/[0.06] px-2.5 py-1 text-xs text-[#0B3A66]">{form.category.trim() || presetCategory || "التصنيف"}</span></div>
              <p className="text-xs text-muted-foreground">المخزون: {form.stock || "0"} · يظهر بعد اعتماد الإدارة</p>
            </div>
          </aside>
        </form>
      </CardContent>
    </Card>
  );
}

function isShishaProduct(product: MerchantProduct) {
  const searchable = `${product.category} ${product.title}`.trim().toLowerCase();
  return /معسل|شيشة|ارجيلة|أرجيلة/.test(searchable);
}

function ProductInventory({ products, error, onSaved, active, title = "إدارة المنتجات", description = "غيّر السعر والمخزون مباشرة. تعديل وصف أو صورة منتج منشور يعيده للمراجعة." }: { products: (MerchantProduct & { image_url: string | null })[]; error?: Error; onSaved: () => void; active: boolean; title?: string; description?: string }) {
  if (error) return <Card className="rounded-2xl"><CardContent className="py-8 text-sm text-destructive">تعذر تحميل المنتجات.</CardContent></Card>;
  return (
    <Card className="md-card rounded-2xl border-[#0B3A66]/10 shadow-sm">
      <CardHeader><CardTitle>{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
      <CardContent className="md-inventory-list grid gap-3">
        {products.length === 0 ? <p className="rounded-xl bg-muted/50 p-6 text-center text-sm text-muted-foreground">لم تضف منتجات بعد.</p> : products.map((product) => <InventoryRow key={product.id} product={product} onSaved={onSaved} active={active} />)}
      </CardContent>
    </Card>
  );
}

function InventoryRow({
  product,
  onSaved,
  active,
}: {
  product: MerchantProduct & { image_url: string | null };
  onSaved: () => void;
  active: boolean;
}) {
  const [price, setPrice] = useState(String(product.price));
  const [oldPrice, setOldPrice] = useState(
    product.old_price == null ? "" : String(product.old_price),
  );
  const [discountPercent, setDiscountPercent] = useState(
    product.discount_percent == null ? "" : String(product.discount_percent),
  );
  const [sku, setSku] = useState(product.sku ?? "");
  const [stock, setStock] = useState(String(product.stock));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const currentPrice = Number(price);
    const previousPrice = oldPrice.trim() ? Number(oldPrice) : null;
    const discount = discountPercent.trim() ? Number(discountPercent) : null;
    if (
      !Number.isFinite(currentPrice) ||
      currentPrice <= 0 ||
      (previousPrice !== null &&
        (!Number.isFinite(previousPrice) || previousPrice <= currentPrice)) ||
      (discount !== null && (!Number.isInteger(discount) || discount < 1 || discount > 99))
    ) {
    setBusy(false);
      setMessage("تحقق من السعر السابق ونسبة الخصم.");
      return;
    }
    const { error } = await db
      .from("merchant_products")
      .update({
        price: currentPrice,
        old_price: previousPrice,
        discount_percent: discount,
        sku: sku.trim() || null,
        stock: Number(stock),
      })
      .eq("id", product.id);
    setBusy(false);
    if (error) {
      setMessage("تعذر الحفظ");
      return;
    }
    setMessage("تم الحفظ");
    onSaved();
  }
  return (
    <form
      onSubmit={save}
      className="md-inventory-row grid gap-3 rounded-xl border p-3 sm:grid-cols-[auto_1fr_auto] sm:items-center"
    >
      {product.image_url ? (
        <img
          src={product.image_url}
          alt=""
          className="size-16 rounded-lg object-cover"
          loading="lazy"
        />
      ) : (
        <div className="flex size-16 items-center justify-center rounded-lg bg-muted">
          <ImagePlus aria-hidden="true" className="size-5 text-muted-foreground" />
        </div>
      )}
      <div className="min-w-0">
        <p className="truncate font-semibold">{product.title}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Badge
            variant={
              product.status === "approved"
                ? "secondary"
                : product.status === "rejected"
                  ? "destructive"
                  : "outline"
            }
          >
            {productStatusLabels[product.status]}
          </Badge>
          {product.review_note && (
            <span className="text-xs text-destructive">{product.review_note}</span>
          )}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="grid gap-1 text-xs text-muted-foreground">
            السعر
            <Input
              type="number"
              min="0.01"
              step="0.01"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              className="h-8"
            />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            السعر السابق
            <Input
              type="number"
              min="0.01"
              step="0.01"
              value={oldPrice}
              onChange={(event) => setOldPrice(event.target.value)}
              className="h-8"
            />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            الخصم ٪
            <Input
              type="number"
              min="1"
              max="99"
              value={discountPercent}
              onChange={(event) => setDiscountPercent(event.target.value)}
              className="h-8"
            />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            رقم الصنف
            <Input
              maxLength={80}
              value={sku}
              onChange={(event) => setSku(event.target.value)}
              className="h-8"
            />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            المخزون
            <Input
              type="number"
              min="0"
              max="1000000"
              value={stock}
              onChange={(event) => setStock(event.target.value)}
              className="h-8"
            />
          </label>
        </div>
      </div>
      <div className="flex flex-col items-start gap-2 sm:items-end">
        <span className="text-xs text-muted-foreground">{product.currency}</span>
        <Button size="sm" type="submit" className="min-h-10 rounded-lg border-[#0B3A66]/25 px-4 font-semibold text-[#0B3A66] hover:bg-[#0B3A66]/5" variant="outline" disabled={busy || !active}>
          {busy ? "حفظ…" : "حفظ"}
        </Button>
        {message && (
          <span role="status" className="text-xs text-muted-foreground">
            {message}
          </span>
        )}
      </div>
    </form>
  );
}

function MerchantOrders({ orders, error, onStatusChanged }: { orders: MerchantOrder[]; error?: Error; onStatusChanged: () => void }) {
  if (error) return <Card className="rounded-2xl"><CardContent className="py-8 text-sm text-destructive">تعذر تحميل الطلبات.</CardContent></Card>;
  return (
    <Card className="md-card rounded-2xl border-[#0B3A66]/10 shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <div><CardTitle>أحدث الطلبات</CardTitle><CardDescription>راجع التفاصيل وحدّث الحالة بعد التواصل مع العميل.</CardDescription></div>
        <Badge variant="secondary">{orders.length.toLocaleString("ar-YE")} طلب</Badge>
      </CardHeader>
      <CardContent>
        {orders.length === 0 ? (
          <p className="rounded-xl bg-muted/50 p-6 text-center text-sm text-muted-foreground">ستظهر طلبات العملاء هنا.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#DCE5F2]">
            <table className="md-orders-table w-full min-w-[900px] border-collapse text-right text-sm">
              <thead className="bg-[#F4F8FD] text-xs text-[#536B82]">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">المنتج</th>
                  <th scope="col" className="px-4 py-3 font-semibold">العميل</th>
                  <th scope="col" className="px-4 py-3 font-semibold">التوصيل</th>
                  <th scope="col" className="px-4 py-3 font-semibold">التاريخ</th>
                  <th scope="col" className="px-4 py-3 font-semibold">الإجمالي</th>
                  <th scope="col" className="px-4 py-3 font-semibold">الحالة</th>
                  <th scope="col" className="px-4 py-3 font-semibold">الإجراءات</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => <OrderRow key={order.id} order={order} onChanged={onStatusChanged} />)}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function OrderRow({ order, onChanged }: { order: MerchantOrder; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const next: Partial<Record<MerchantOrder["status"], { status: MerchantOrder["status"]; label: string }>> = {
    pending: { status: "confirmed", label: "تأكيد" },
    confirmed: { status: "preparing", label: "بدء التجهيز" },
    preparing: { status: "ready", label: "جاهز" },
    ready: { status: "delivered", label: "تم التسليم" },
  };
  const action = next[order.status];
  async function changeStatus(status: MerchantOrder["status"]) {
    setBusy(true);
    setError("");
    const { error: updateError } = await db.rpc("merchant_update_order_status", { _order_id: order.id, _next_status: status });
    setBusy(false);
    if (updateError) { setError("تعذر تحديث الحالة."); return; }
    if (order.customer_id) {
      void sendOrderNotificationToCustomer({
        customerId: order.customer_id,
        orderId: order.id,
        productTitle: order.product_title,
        status,
      });
    }
    onChanged();
  }
  return (
    <tr className="align-middle">
      <td className="max-w-52 px-4 py-3"><p className="truncate font-semibold text-[#0B2440]">{order.product_title}</p><p className="mt-1 text-xs text-muted-foreground">الكمية: {order.quantity.toLocaleString("ar-YE")}</p></td>
      <td className="px-4 py-3"><p className="font-medium">{order.customer_name}</p><p className="mt-1 text-xs text-muted-foreground" dir="ltr">{order.customer_phone}</p></td>
      <td className="max-w-56 px-4 py-3"><p className="font-medium">{order.customer_city}</p><p className="mt-1 truncate text-xs text-muted-foreground">{order.delivery_address}</p></td>
      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">{formatDate(order.created_at)}</td>
      <td className="whitespace-nowrap px-4 py-3 font-semibold">{formatMoney(Number(order.total_amount), order.currency)}</td>
      <td className="whitespace-nowrap px-4 py-3"><Badge variant={order.status === "delivered" ? "secondary" : order.status === "cancelled" ? "destructive" : "outline"}>{orderStatusLabels[order.status]}</Badge></td>
      <td className="px-4 py-3"><div className="flex min-w-36 flex-wrap gap-1.5">{action && <Button className="min-h-8 rounded-lg bg-[#0B3A66] px-2.5 text-xs font-semibold text-white hover:bg-[#082f54]" size="sm" onClick={() => void changeStatus(action.status)} disabled={busy}>{busy ? "جارٍ التحديث…" : action.label}</Button>}{!['delivered', 'cancelled'].includes(order.status) && <Button className="min-h-8 rounded-lg border-rose-200 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50" size="sm" variant="outline" onClick={() => void changeStatus("cancelled")} disabled={busy}>إلغاء</Button>}{error && <span role="alert" className="basis-full text-xs text-destructive">{error}</span>}</div></td>
    </tr>
  );
}

function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`grid gap-1.5 text-sm font-medium ${className}`}><span>{label}</span>{children}</label>;
}
