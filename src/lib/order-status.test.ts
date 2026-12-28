import { describe, expect, it } from "vitest";
import {
  LEGACY_ORDER_STATUS,
  ORDER_STATUS_STEPS,
  normalizeOrderStatus,
  orderStatusIndex,
  orderStatusLabel,
} from "./order-status";

// نفس الاختبار في مستودع الموقع ومستودع التطبيق: يمنع اختلاف الأسماء أو الترتيب بينهما.
describe("order-status", () => {
  it("keeps the 11 shared steps with the exact names and order", () => {
    expect(ORDER_STATUS_STEPS.map((s) => s.label)).toEqual([
      "تم استلام الطلب",
      "تم قبول الطلب",
      "جارِ التسعير",
      "بانتظار الدفع",
      "تم الشراء",
      "قيد التجهيز",
      "شحن دولي",
      "تم الشحن",
      "وصل المستودع المحلي",
      "خرج للتوصيل",
      "تم التسليم",
    ]);
    expect(ORDER_STATUS_STEPS.map((s) => s.key)).toEqual([
      "new",
      "accepted",
      "pricing",
      "priced_waiting_pay",
      "purchased",
      "processing",
      "international_ship",
      "shipped",
      "local_warehouse",
      "out_for_delivery",
      "delivered",
    ]);
  });

  it("maps keys, labels and old saved values without changing them", () => {
    expect(normalizeOrderStatus("purchased")).toBe("purchased");
    expect(normalizeOrderStatus("تم الشراء")).toBe("purchased");
    expect(normalizeOrderStatus("جديد")).toBe("new");
    expect(normalizeOrderStatus("قيد المراجعة")).toBe("pricing");
    expect(normalizeOrderStatus("الفرز والتوصيل")).toBe("local_warehouse");
    expect(normalizeOrderStatus("international_transit")).toBe("international_ship");
    expect(normalizeOrderStatus(" PURCHASED ")).toBe("purchased");
    expect(normalizeOrderStatus("ملغي")).toBe("cancelled");
    expect(normalizeOrderStatus("شيء آخر")).toBeNull();
    for (const v of Object.values(LEGACY_ORDER_STATUS)) {
      expect(v === "cancelled" || ORDER_STATUS_STEPS.some((s) => s.key === v)).toBe(true);
    }
  });

  it("gives index and label for tracking and the status badge", () => {
    expect(orderStatusIndex("purchased")).toBe(4);
    expect(orderStatusIndex("جديد")).toBe(0);
    expect(orderStatusIndex("cancelled")).toBe(-1);
    expect(orderStatusIndex("unknown")).toBe(-1);
    expect(orderStatusLabel("جديد")).toBe("تم استلام الطلب");
    expect(orderStatusLabel("purchased")).toBe("تم الشراء");
    expect(orderStatusLabel("cancelled")).toBe("ملغي");
    expect(orderStatusLabel("غير معروف")).toBe("غير معروف");
  });
});
