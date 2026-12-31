export type FinanceFund = {
  id: string;
  name: string;
  type: string | null;
  currency: string | null;
};

export type FinanceVoucher = {
  id: string;
  voucher_number: number | null;
  voucher_type: "receipt" | "payment" | string;
  amount: number;
  currency: string;
  fund_id: string | null;
  fund_name: string | null;
  description: string | null;
  source: "auto" | "manual" | string | null;
  created_by: string | null;
  created_at: string;
};

export type FinanceLedger = {
  funds: FinanceFund[];
  vouchers: FinanceVoucher[];
};

const SUPPORTED_CURRENCIES = ["YER", "SAR", "USD"] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

const CURRENCY_ALIASES: Record<string, SupportedCurrency> = {
  YER: "YER",
  "ر.ي": "YER",
  "ريال يمني": "YER",
  SAR: "SAR",
  "ر.س": "SAR",
  "ريال سعودي": "SAR",
  USD: "USD",
  $: "USD",
  "دولار": "USD",
  "دولار أمريكي": "USD",
};

/** الاستيراد من القاعدة يخلط بين الرموز العربية والأكواد اللاتينية (ر.ي / YER). */
export function normalizeCurrency(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (!value) return "YER";
  return CURRENCY_ALIASES[value] ?? CURRENCY_ALIASES[value.toUpperCase()] ?? value.toUpperCase();
}

export function pickFundForLedger(funds: FinanceFund[], currency: string): FinanceFund | null {
  const wanted = normalizeCurrency(currency);
  return (
    funds.find((fund) => fund.type === "cash" && normalizeCurrency(fund.currency) === wanted) ??
    funds.find((fund) => fund.name.includes("الصندوق") && normalizeCurrency(fund.currency) === wanted) ??
    funds.find((fund) => normalizeCurrency(fund.currency) === wanted) ??
    null
  );
}

type LedgerEntry = {
  voucher_type: string;
  amount: number | string;
  currency: string;
  fund_id?: string | null;
  fund_name?: string | null;
};

/** Balance per fund and currency: receipts add, payments subtract. */
export function computeFundBalances(
  vouchers: LedgerEntry[],
): Record<string, Record<string, number>> {
  const balances: Record<string, Record<string, number>> = {};
  for (const v of vouchers) {
    const amount = Number(v.amount);
    if (!Number.isFinite(amount)) continue;
    const sign = v.voucher_type === "receipt" ? 1 : v.voucher_type === "payment" ? -1 : 0;
    if (sign === 0) continue;
    const fundKey = v.fund_id ?? v.fund_name ?? "unknown";
    const currency = normalizeCurrency(v.currency);
    const fund = (balances[fundKey] ??= {});
    fund[currency] = Math.round(((fund[currency] ?? 0) + sign * amount) * 100) / 100;
  }
  return balances;
}
