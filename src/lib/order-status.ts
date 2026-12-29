export const ORDER_STATUS_LABELS: Record<string, string> = {
  new: "تم استلام الطلب",
  "جديد": "تم استلام الطلب",
  pending: "قيد المراجعة",
  awaiting_review: "قيد المراجعة",
  reviewing: "قيد المراجعة",
  "قيد المراجعة": "قيد المراجعة",
  accepted: "طلب معتمد",
  confirmed: "طلب مؤكد",
  pricing: "قيد التسعير",
  "قيد التسعير": "قيد التسعير",
  priced_waiting_pay: "بانتظار الدفع",
  "بانتظار الدفع": "بانتظار الدفع",
  payment_review: "التدقيق المالي والدفع",
  "تدقيق مالي": "التدقيق المالي والدفع",
  purchased: "تم الشراء من المتجر",
  "تم الشراء": "تم الشراء من المتجر",
  "قيد الشراء والتجهيز": "قيد التجهيز والتغليف",
  processing: "قيد التجهيز والتغليف",
  warehouse_china: "وصل المستودع الدولي",
  international_warehouse: "وصل المستودع الدولي",
  "المستودع الدولي": "وصل المستودع الدولي",
  international_ship: "الشحن الدولي",
  international_transit: "الشحن الدولي",
  "شحن دولي": "الشحن الدولي",
  shipped: "تم الشحن الدولي",
  "الفرز والتوصيل": "الفرز والتوصيل",
  customs_local: "الجمارك والفرز المحلي",
  local_warehouse: "وصل المستودع المحلي في اليمن",
  out_for_delivery: "جاري التوصيل مع المندوب",
  delivered: "تم التسليم",
  "تم التسليم": "تم التسليم",
  rejected: "مرفوض",
  cancelled: "ملغي",
  canceled: "ملغي",
  "ملغي": "ملغي",
  "ملغى": "ملغي",
};

const CANCELLED_STATUSES = new Set(["cancelled", "canceled", "ملغي", "ملغى"]);

const UNKNOWN_STATUS_LABEL = "قيد المتابعة";

export function normalizeOrderStatus(raw: string | null | undefined): string {
  return (raw ?? "").trim().toLowerCase();
}

export function isCancelledStatus(raw: string | null | undefined): boolean {
  return CANCELLED_STATUSES.has(normalizeOrderStatus(raw));
}

/** يترجم أي حالة قادمة من قاعدة البيانات إلى تسمية عربية، ولا يعرض القيمة الخام للعميل. */
export function getOrderStatusLabel(raw: string | null | undefined): string {
  const key = normalizeOrderStatus(raw);
  if (isCancelledStatus(key)) return "ملغي";
  return ORDER_STATUS_LABELS[key] ?? UNKNOWN_STATUS_LABEL;
}
