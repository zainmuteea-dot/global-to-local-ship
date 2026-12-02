import { appDatabase } from "@/lib/app-database";
import { supabase } from "@/integrations/supabase/client";
import { customerFromRecord, emptyCartCustomer, readCartCustomer, resolveCartCustomer } from "./cart-customer";

export async function loadCartCustomer(userId: string) {
  if (typeof supabase?.auth?.getUser !== "function" || typeof supabase?.from !== "function") {
    return { ...emptyCartCustomer };
  }
  const { data: { user } = {}, error } = await supabase.auth.getUser();
  if (error || user?.id !== userId) return { ...emptyCartCustomer };
  const [profile, addresses, merchantOrders, orders] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase.from("addresses").select("city, details").eq("user_id", userId).order("created_at", { ascending: false }).limit(1),
    typeof appDatabase?.from === "function" ? appDatabase.from("merchant_orders").select("customer_name, customer_phone, customer_city, delivery_address, created_at").eq("customer_id", userId).order("created_at", { ascending: false }).limit(1) : Promise.resolve({ data: null }),
    supabase.from("orders").select("customer_name, phone, notes, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(1),
  ]);
  // A missing optional marketplace table must not block profile/address loading.
  const latest = [...(merchantOrders?.data ?? []), ...(orders?.data ?? [])]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return resolveCartCustomer(
    customerFromRecord(profile?.data),
    customerFromRecord(addresses?.data?.[0]),
    ...latest.map(customerFromRecord),
    readCartCustomer(userId, window.localStorage),
    customerFromRecord({ ...user?.user_metadata, phone: user?.phone || user?.user_metadata?.["phone"] }),
  );
}
