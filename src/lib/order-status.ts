// المصدر الموحد لحالات الطلب: الأسماء والترتيب وربط القيم القديمة.
// نفس الملف حرفيًا في مستودعين:
//   - souq-al-shamel-mobile: src/lib/order-status.ts (صفحة تتبع الشحنة للعميل)
//   - global-to-local-ship:  src/lib/order-status.ts (أزرار حالات الطلب في لوحة الإدارة)
// أي تعديل هنا يُنسخ كما هو للمستودع الآخر، واختبار order-status.test.ts يثبّت الأسماء والترتيب.
// القيمة المحفوظة في orders.status هي المفتاح الإنجليزي (key). القيم القديمة لا تُعدَّل في القاعدة،
// بل تُقرأ عبر LEGACY_ORDER_STATUS.

export const ORDER_STATUS_STEPS = [
  { key: "new", label: "تم استلام الطلب" },
  { key: "accepted", label: "تم قبول الطلب" },
  { key: "pricing", label: "جارِ التسعير" },
  { key: "priced_waiting_pay", label: "بانتظار الدفع" },
  { key: "purchased", label: "تم الشراء" },
  { key: "processing", label: "قيد التجهيز" },
  { key: "international_ship", label: "شحن دولي" },
  { key: "shipped", label: "تم الشحن" },
  { key: "local_warehouse", label: "وصل المستودع المحلي" },
  { key: "out_for_delivery", label: "خرج للتوصيل" },
  { key: "delivered", label: "تم التسليم" },
] as const;

export type OrderStatusKey = (typeof ORDER_STATUS_STEPS)[number]["key"];
export type OrderStatusValue = OrderStatusKey | "cancelled";

export const CANCELLED_ORDER_STATUS = { key: "cancelled", label: "ملغي" } as const;

/** قيم قديمة محفوظة في القاعدة (أسماء عربية سابقة ورموز مراحل قديمة) ← الحالة الجديدة. */
export const LEGACY_ORDER_STATUS: Readonly<Record<string, OrderStatusValue>> = {
  جديد: "new",
  pending: "new",
  awaiting_review: "new",
  "استلام الطلب والتدقيق": "new",
  "استلام الطلب والاعتماد": "new",
  "بانتظار التأكيد": "new",
  confirmed: "accepted",
  "تم التأكيد": "accepted",
  "طلب معتمد ومؤكد": "accepted",
  reviewing: "pricing",
  "قيد المراجعة": "pricing",
  "جارٍ التسعير": "pricing",
  "جاري التسعير": "pricing",
  "جار التسعير": "pricing",
  "قيد التسعير": "pricing",
  payment_review: "priced_waiting_pay",
  awaiting_payment: "priced_waiting_pay",
  unpaid: "priced_waiting_pay",
  "غير مدفوع": "priced_waiting_pay",
  "تدقيق مالي": "priced_waiting_pay",
  "التدقيق المالي والدفع": "priced_waiting_pay",
  "تم الشراء من المتجر": "purchased",
  "قيد الشراء": "purchased",
  "قيد الشراء والتجهيز": "purchased",
  "الشراء من المتجر الدولي": "purchased",
  preparing: "processing",
  warehouse_china: "processing",
  international_warehouse: "processing",
  "المستودع الدولي": "processing",
  "مستودع الصين": "processing",
  "وصول المستودع الدولي": "processing",
  "وصول مستودع التجميع الدولي": "processing",
  "قيد التجهيز والتغليف": "processing",
  international_transit: "international_ship",
  "الشحن الدولي في الترانزيت": "international_ship",
  customs_local: "local_warehouse",
  "الفرز والتوصيل": "local_warehouse",
  "الجمارك والفرز بالمستودع المحلي": "local_warehouse",
  "بالمستودع المحلي باليمن": "local_warehouse",
  "جاري التوصيل مع المندوب": "out_for_delivery",
  "جارٍ التوصيل مع المندوب": "out_for_delivery",
  completed: "delivered",
  مكتمل: "delivered",
  "تم التسليم بنجاح": "delivered",
  "تم التسليم للعميل بنجاح": "delivered",
  canceled: "cancelled",
  ملغي: "cancelled",
  ملغى: "cancelled",
};

const LOOKUP: ReadonlyMap<string, OrderStatusValue> = new Map<string, OrderStatusValue>([
  ...ORDER_STATUS_STEPS.flatMap((s) => [
    [s.key, s.key] as [string, OrderStatusValue],
    [s.label, s.key] as [string, OrderStatusValue],
  ]),
  [CANCELLED_ORDER_STATUS.key, "cancelled"],
  ...Object.entries(LEGACY_ORDER_STATUS).map(
    ([k, v]) => [k.toLowerCase(), v] as [string, OrderStatusValue],
  ),
]);

/** يحوّل أي قيمة محفوظة (جديدة أو قديمة) إلى مفتاح الحالة، أو null إن كانت غير معروفة. */
export function normalizeOrderStatus(raw: unknown): OrderStatusValue | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  return LOOKUP.get(s) ?? LOOKUP.get(s.toLowerCase()) ?? null;
}

/** ترتيب الحالة في الخطوات (0..10)، أو -1 إن كانت ملغاة أو غير معروفة. */
export function orderStatusIndex(raw: unknown): number {
  const key = normalizeOrderStatus(raw);
  return key && key !== "cancelled" ? ORDER_STATUS_STEPS.findIndex((s) => s.key === key) : -1;
}

/** الاسم المعروض للحالة؛ يرجع النص الأصلي إن كانت القيمة غير معروفة. */
export function orderStatusLabel(raw: unknown): string {
  const key = normalizeOrderStatus(raw);
  if (key === "cancelled") return CANCELLED_ORDER_STATUS.label;
  const step = ORDER_STATUS_STEPS.find((s) => s.key === key);
  return step?.label ?? String(raw ?? "").trim();
}
