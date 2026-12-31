import { describe, expect, it } from "vitest";
import {
  computeFundBalances,
  normalizeCurrency,
  pickFundForLedger,
  type FinanceFund,
} from "./finance-vouchers";

describe("computeFundBalances", () => {
  it("adds receipts and subtracts payments per fund and currency", () => {
    const balances = computeFundBalances([
      { voucher_type: "receipt", amount: 50000, currency: "YER", fund_id: "cash" },
      { voucher_type: "payment", amount: 12000, currency: "YER", fund_id: "cash" },
      { voucher_type: "receipt", amount: 300, currency: "SAR", fund_id: "kuraimi" },
    ]);
    expect(balances["cash"]?.["YER"]).toBe(38000);
    expect(balances["kuraimi"]?.["SAR"]).toBe(300);
  });

  it("keeps currencies separate inside the same fund", () => {
    const balances = computeFundBalances([
      { voucher_type: "receipt", amount: 100, currency: "USD", fund_id: "najm" },
      { voucher_type: "receipt", amount: 1000, currency: "YER", fund_id: "najm" },
    ]);
    expect(balances["najm"]).toEqual({ USD: 100, YER: 1000 });
  });

  it("merges Arabic currency symbols with their ISO codes", () => {
    // الإنتاج يخلط بين "ر.ي" و "YER" على نفس الصندوق.
    const balances = computeFundBalances([
      { voucher_type: "receipt", amount: 84744, currency: "ر.ي", fund_id: "main" },
      { voucher_type: "receipt", amount: 68478, currency: "YER", fund_id: "main" },
    ]);
    expect(balances["main"]).toEqual({ YER: 153222 });
  });
});

describe("normalizeCurrency", () => {
  it("maps Arabic symbols and lower-case codes to ISO codes", () => {
    expect(normalizeCurrency("ر.ي")).toBe("YER");
    expect(normalizeCurrency("sar")).toBe("SAR");
    expect(normalizeCurrency("دولار")).toBe("USD");
    expect(normalizeCurrency(null)).toBe("YER");
  });
});

describe("pickFundForLedger", () => {
  const funds: FinanceFund[] = [
    { id: "sar-cash", name: "كاش سعودي", type: "cash", currency: "SAR" },
    { id: "main", name: "الصندوق الرئيسي", type: "cash", currency: "ر.ي" },
    { id: "kuraimi", name: "الكريمي", type: "bank", currency: "YER" },
  ];

  it("prefers the cash fund in the requested currency", () => {
    expect(pickFundForLedger(funds, "YER")?.id).toBe("main");
    expect(pickFundForLedger(funds, "SAR")?.id).toBe("sar-cash");
  });

  it("falls back to any fund in the requested currency", () => {
    expect(pickFundForLedger(funds, "USD")).toBeNull();
    expect(
      pickFundForLedger(
        [{ id: "bank-only", name: "الكريمي", type: "bank", currency: "USD" }],
        "USD",
      )?.id,
    ).toBe("bank-only");
  });
});
