import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { PermissionRouteGuard } from "@/components/admin/PermissionRouteGuard";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export const Route = createFileRoute("/sales-returns")({
  head: () => ({
    meta: [
      { title: "مرتجعات المبيعات | السوق الشامل" },
      { name: "description", content: "تسجيل ومتابعة مرتجعات المبيعات." },
    ],
  }),
  component: () => (
    <PermissionRouteGuard area="finance" action="view" allowStaff redirectTo="/sales-returns">
      <SalesReturnsPage />
    </PermissionRouteGuard>
  ),
});

type SalesReturnRow = {
  id: string;
  return_number: string | null;
  reason: string | null;
  total_amount: number | null;
  status: string | null;
  created_at: string | null;
  sales_invoices: { invoice_number: string | null } | null;
};

type InvoiceOption = { id: string; invoice_number: string | null };
type ProductOption = { id: string; name: string | null; sale_price: number | null };
type ReturnItemDraft = { product_id: string; quantity: number; unit_price: number };

function SalesReturnsPage() {
  const [returns, setReturns] = useState<SalesReturnRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [invoiceId, setInvoiceId] = useState("");
  const [reason, setReason] = useState("");
  const [items, setItems] = useState<ReturnItemDraft[]>([
    { product_id: "", quantity: 1, unit_price: 0 },
  ]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const [returnsResult, invoicesResult, productsResult] = await Promise.all([
      db
        .from("sales_returns")
        .select("id, return_number, reason, total_amount, status, created_at, sales_invoices(invoice_number)")
        .order("created_at", { ascending: false }),
      db.from("sales_invoices").select("id, invoice_number").order("created_at", { ascending: false }),
      db.from("products").select("id, name, sale_price").order("name", { ascending: true }),
    ]);

    if (returnsResult.error || invoicesResult.error || productsResult.error) {
      console.error("[v0] sales returns load failed", {
        returns: returnsResult.error,
        invoices: invoicesResult.error,
        products: productsResult.error,
      });
      setLoadError("تعذّر تحميل بيانات المرتجعات. تأكد من صلاحية المالية أو أعد تحميل الصفحة.");
    } else {
      setLoadError("");
    }

    setReturns((returnsResult.data ?? []) as SalesReturnRow[]);
    setInvoices((invoicesResult.data ?? []) as InvoiceOption[]);
    setProducts((productsResult.data ?? []) as ProductOption[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    setFormError("");
    setNotice("");

    if (!invoiceId) {
      setFormError("اختر الفاتورة المرتبط بها المرتجع.");
      return;
    }
    const validItems = items.filter(
      (item) => item.product_id && Number.isFinite(item.quantity) && item.quantity > 0 && item.unit_price >= 0,
    );
    if (validItems.length === 0) {
      setFormError("أضف صنفاً واحداً على الأقل مع كمية صحيحة.");
      return;
    }

    setSaving(true);
    try {
      const total = validItems.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
      const { data: createdReturn, error: returnError } = await db
        .from("sales_returns")
        .insert({
          invoice_id: invoiceId,
          return_number: `SR-${Date.now()}`,
          reason: reason.trim().slice(0, 500) || null,
          total_amount: total,
          status: "completed",
        })
        .select("id, return_number")
        .single();
      if (returnError) throw returnError;

      const { error: itemsError } = await db.from("sales_return_items").insert(
        validItems.map((item) => ({
          return_id: createdReturn.id,
          product_id: item.product_id,
          quantity: item.quantity,
          unit_price: item.unit_price,
          total_price: item.quantity * item.unit_price,
        })),
      );

      if (itemsError) {
        // لا نُبقي مرتجعًا بلا أصناف: نتراجع عن الرأس ثم نُظهر الخطأ.
        await db.from("sales_returns").delete().eq("id", createdReturn.id);
        throw itemsError;
      }

      setNotice(`تم حفظ المرتجع ${createdReturn.return_number ?? ""} بأصنافه.`);
      setInvoiceId("");
      setReason("");
      setItems([{ product_id: "", quantity: 1, unit_price: 0 }]);
      await load();
    } catch (error) {
      console.error("[v0] sales return save failed", error);
      setFormError(
        error instanceof Error && error.message
          ? error.message
          : "تعذّر حفظ المرتجع. تحقق من صلاحية إدارة المالية.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div dir="rtl" className="p-6 space-y-6">
      <h1 className="text-2xl font-bold">مرتجعات المبيعات</h1>

      <div className="bg-white p-4 rounded shadow space-y-4">
        {loadError && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-800">
            {loadError}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-bold text-emerald-800">
            {notice}
          </p>
        )}
        {formError && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-800">
            {formError}
          </p>
        )}

        <select
          value={invoiceId}
          onChange={(e) => setInvoiceId(e.target.value)}
          aria-label="الفاتورة"
          className="border p-2 rounded w-full"
        >
          <option value="">اختر الفاتورة</option>
          {invoices.map((invoice) => (
            <option key={invoice.id} value={invoice.id}>
              {invoice.invoice_number}
            </option>
          ))}
        </select>
        <input
          placeholder="سبب الإرجاع"
          aria-label="سبب الإرجاع"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="border p-2 rounded w-full"
        />
        {items.map((item, index) => (
          <div key={index} className="flex gap-2">
            <select
              value={item.product_id}
              aria-label="المنتج"
              onChange={(e) => {
                const product = products.find((p) => p.id === e.target.value);
                setItems((prev) =>
                  prev.map((row, i) =>
                    i === index
                      ? { ...row, product_id: e.target.value, unit_price: Number(product?.sale_price) || 0 }
                      : row,
                  ),
                );
              }}
              className="border p-2 rounded flex-1"
            >
              <option value="">منتج</option>
              {products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              aria-label="الكمية"
              value={item.quantity}
              onChange={(e) => {
                const quantity = Number(e.target.value);
                setItems((prev) =>
                  prev.map((row, i) => (i === index ? { ...row, quantity } : row)),
                );
              }}
              className="border p-2 rounded w-20"
            />
            <input
              type="number"
              min={0}
              aria-label="سعر الوحدة"
              value={item.unit_price}
              onChange={(e) => {
                const unitPrice = Number(e.target.value);
                setItems((prev) =>
                  prev.map((row, i) => (i === index ? { ...row, unit_price: unitPrice } : row)),
                );
              }}
              className="border p-2 rounded w-28"
            />
          </div>
        ))}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() =>
              setItems((prev) => [...prev, { product_id: "", quantity: 1, unit_price: 0 }])
            }
            className="bg-gray-200 px-4 py-2 rounded"
          >
            + صنف
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className="bg-red-700 text-white px-4 py-2 rounded disabled:opacity-60"
          >
            {saving ? "جارٍ الحفظ…" : "حفظ المرتجع"}
          </button>
        </div>
      </div>

      <div className="bg-white p-4 rounded shadow">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b">
              <th className="text-right p-2">الرقم</th>
              <th className="text-right p-2">الفاتورة</th>
              <th className="text-right p-2">الإجمالي</th>
              <th className="text-right p-2">السبب</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={4} className="p-4 text-center text-slate-500">
                  جارٍ التحميل…
                </td>
              </tr>
            )}
            {!loading && returns.length === 0 && (
              <tr>
                <td colSpan={4} className="p-4 text-center text-slate-500">
                  لا توجد مرتجعات مسجلة بعد.
                </td>
              </tr>
            )}
            {returns.map((row) => (
              <tr key={row.id} className="border-b">
                <td className="p-2">{row.return_number}</td>
                <td className="p-2">{row.sales_invoices?.invoice_number}</td>
                <td className="p-2">{row.total_amount}</td>
                <td className="p-2">{row.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
