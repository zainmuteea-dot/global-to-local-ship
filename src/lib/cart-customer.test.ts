import { describe, expect, it } from "vitest";
import { customerFromRecord, emptyCartCustomer, mergeUntouchedCustomer, readCartCustomer, resolveCartCustomer } from "./cart-customer";

describe("cart customer autofill", () => {
  it("prefers profile fields and fills missing city/address from the last order", () => {
    expect(resolveCartCustomer(
      customerFromRecord({ full_name: "أحمد", phone: "777123456" }),
      customerFromRecord({ customer_name: "اسم قديم", customer_phone: "771000000", customer_city: "صنعاء", delivery_address: "شارع الزبيري" }),
      customerFromRecord({ name: "محلي", city: "عدن", address: "عنوان محلي" }),
    )).toEqual({ name: "أحمد", phone: "777123456", city: "صنعاء", address: "شارع الزبيري" });
  });
  it("uses a saved address or the address in an international order's notes", () => {
    expect(customerFromRecord({ city: "تعز", details: "شارع جمال" })).toMatchObject({ city: "تعز", address: "شارع جمال" });
    expect(customerFromRecord({ notes: "العنوان: حي التحرير | السعر المعلن: 50 USD" }).address).toBe("حي التحرير");
  });
  it("uses only the signed-in customer's local cache", () => {
    localStorage.clear();
    localStorage.setItem("alsouk_current_user", JSON.stringify({ user_id: "other", full_name: "عميل آخر", phone: "770000000" }));
    localStorage.setItem("sc_phone", "770000000");
    expect(readCartCustomer("current", localStorage)).toEqual(emptyCartCustomer);
    localStorage.setItem("sc_cart_customer:current", JSON.stringify({ name: "محمد", phone: "777654321", city: "إب", address: "شارع العدين" }));
    expect(readCartCustomer("current", localStorage)).toEqual({ name: "محمد", phone: "777654321", city: "إب", address: "شارع العدين" });
  });
  it("does not overwrite manual input when account data finishes loading", () => {
    expect(mergeUntouchedCustomer({ ...emptyCartCustomer, city: "عدن" }, { name: "علي", phone: "777123456", city: "صنعاء", address: "شارع حدة" }, new Set(["city"]))).toEqual({ name: "علي", phone: "777123456", city: "عدن", address: "شارع حدة" });
  });
  it("tolerates corrupt or disabled local storage", () => {
    expect(readCartCustomer("current", { getItem: () => { throw new Error("disabled"); } })).toEqual(emptyCartCustomer);
  });
});