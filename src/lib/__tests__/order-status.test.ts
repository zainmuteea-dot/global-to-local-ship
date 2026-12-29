import { describe, expect, it } from "vitest";
import {
  ORDER_STATUS_LABELS,
  getOrderStatusLabel,
  isCancelledStatus,
} from "@/lib/order-status";

const CANONICAL_STATUSES = [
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
  "cancelled",
];

const LEGACY_STATUSES = [
  "pending",
  "awaiting_review",
  "reviewing",
  "confirmed",
  "payment_review",
  "warehouse_china",
  "international_warehouse",
  "international_transit",
  "customs_local",
  "rejected",
  "جديد",
  "قيد المراجعة",
  "تم الشراء",
  "المستودع الدولي",
  "شحن دولي",
  "الفرز والتوصيل",
  "تم التسليم",
  "ملغي",
];

describe("getOrderStatusLabel", () => {
  it("returns an Arabic label for every status the app can store", () => {
    for (const status of [...CANONICAL_STATUSES, ...LEGACY_STATUSES]) {
      const label = getOrderStatusLabel(status);
      if (/^[\x00-\x7F]+$/.test(status)) {
        expect(label).not.toBe(status);
      }
      expect(label).not.toBe("");
      expect(label).not.toBe("قيد المتابعة");
      expect(label).toMatch(/[\u0600-\u06FF]/);
    }
  });

  it("never leaks raw English values for unknown or empty statuses", () => {
    expect(getOrderStatusLabel("some_future_status")).toBe("قيد المتابعة");
    expect(getOrderStatusLabel("")).toBe("قيد المتابعة");
    expect(getOrderStatusLabel(null)).toBe("قيد المتابعة");
    expect(getOrderStatusLabel(undefined)).toBe("قيد المتابعة");
  });

  it("handles trimmed and upper-case status values", () => {
    expect(getOrderStatusLabel("  DELIVERED ")).toBe("تم التسليم");
    expect(getOrderStatusLabel(" Cancelled ")).toBe("ملغي");
  });

  it("labels every cancelled spelling as cancelled", () => {
    expect(getOrderStatusLabel("cancelled")).toBe("ملغي");
    expect(getOrderStatusLabel("canceled")).toBe("ملغي");
    expect(getOrderStatusLabel("ملغي")).toBe("ملغي");
    expect(getOrderStatusLabel("ملغى")).toBe("ملغي");
  });

  it("keeps every label in Arabic", () => {
    for (const label of Object.values(ORDER_STATUS_LABELS)) {
      expect(label).toMatch(/[\u0600-\u06FF]/);
    }
  });
});

describe("isCancelledStatus", () => {
  it("detects cancelled orders in every stored spelling", () => {
    expect(isCancelledStatus("cancelled")).toBe(true);
    expect(isCancelledStatus("CANCELLED")).toBe(true);
    expect(isCancelledStatus(" canceled ")).toBe(true);
    expect(isCancelledStatus("ملغي")).toBe(true);
    expect(isCancelledStatus("ملغى")).toBe(true);
  });

  it("does not flag active or delivered orders as cancelled", () => {
    expect(isCancelledStatus("new")).toBe(false);
    expect(isCancelledStatus("shipped")).toBe(false);
    expect(isCancelledStatus("delivered")).toBe(false);
    expect(isCancelledStatus("مرسل")).toBe(false);
    expect(isCancelledStatus("")).toBe(false);
    expect(isCancelledStatus(null)).toBe(false);
  });
});
