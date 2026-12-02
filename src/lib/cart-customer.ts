export type CartCustomer = { name: string; phone: string; city: string; address: string };
export const emptyCartCustomer: CartCustomer = { name: "", phone: "", city: "", address: "" };
const fields = ["name", "phone", "city", "address"] as const;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function customerFromRecord(value: unknown): CartCustomer {
  const row = record(value);
  const notes = text(row["notes"]);
  return {
    name: text(row["full_name"]) || text(row["customer_name"]) || text(row["name"]),
    phone: text(row["phone"]) || text(row["customer_phone"]),
    city: text(row["customer_city"]) || text(row["city"]),
    address: text(row["delivery_address"]) || text(row["address"]) || text(row["details"]) || notes.match(/(?:^|\|)\s*العنوان:\s*([^|]+)/)?.[1]?.trim() || "",
  };
}
/** Higher-priority sources fill each field separately, never discarding a usable fallback. */
export function resolveCartCustomer(...sources: CartCustomer[]): CartCustomer {
  const result = { ...emptyCartCustomer };
  for (const field of fields) result[field] = sources.map(source => source[field].trim()).find(Boolean) ?? "";
  return result;
}
export function readCartCustomer(userId: string, storage: Pick<Storage, "getItem">): CartCustomer {
  try {
    const cache = customerFromRecord(JSON.parse(storage.getItem(`sc_cart_customer:${userId}`) || "null"));
    const legacy = record(JSON.parse(storage.getItem("alsouk_current_user") || "null"));
    // Unscoped old data is accepted only when its owner matches the signed-in account.
    const ownedLegacy = legacy["user_id"] === userId || legacy["id"] === userId;
    return resolveCartCustomer(cache, customerFromRecord({
      ...(ownedLegacy ? legacy : {}),
      delivery_address: storage.getItem(`sc_delivery_address:${userId}`),
    }));
  } catch {
    return { ...emptyCartCustomer };
  }
}
export function mergeUntouchedCustomer(current: CartCustomer, incoming: CartCustomer, edited: ReadonlySet<keyof CartCustomer>): CartCustomer {
  const result = { ...current };
  for (const field of fields) if (!edited.has(field)) result[field] = incoming[field];
  return result;
}