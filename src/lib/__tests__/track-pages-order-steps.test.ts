import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const pages = ["src/routes/track/index.tsx", "src/routes/track/$trackingCode.tsx"];

// صفحات التتبع يجب أن تأخذ الأسماء والترتيب من ORDER_STATUS_STEPS فقط، لا من قوائم محلية قديمة.
describe("track pages use the shared 11 order stages", () => {
  for (const relativePath of pages) {
    const source = readFileSync(path.resolve(__dirname, "../../..", relativePath), "utf8");

    it(`${relativePath} builds its stages from ORDER_STATUS_STEPS`, () => {
      expect(source).toMatch(
        /ORDER_STATUS_STEPS\.(map|findIndex)\(|ORDER_STATUS_STEPS\[/,
      );
      expect(source).toContain('from "@/lib/order-status"');
      expect(source).not.toMatch(/getOrderStatusLabel|isCancelledStatus|ORDER_STATUS_LABELS/);
    });

    it(`${relativePath} keeps no hardcoded legacy stage list`, () => {
      for (const legacyStage of [
        "warehouse_china",
        "international_warehouse",
        "international_transit",
        "customs_local",
        "payment_review",
        "targetStatus",
        "currentIf",
      ]) {
        expect(source).not.toContain(legacyStage);
      }
      expect(source).not.toContain("المراحل السبع");
      expect(source).not.toContain("المراحل الثماني");
    });
  }
});
