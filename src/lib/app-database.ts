import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { MerchantOrder, MerchantStorePrivate } from "@/lib/merchant-marketplace";
import type { FinanceLedger } from "@/lib/finance-vouchers";
import type { CustomerReview, CustomerReviewInsert } from "@/lib/customer-reviews";

// Contracts from the checked-in migrations; keep generated types untouched.
type TickerRow = {
  id: string; message: string; placement: "home_guest" | "dashboard" | "both";
  badge: string; href: string | null; sort_order: number; starts_at: string | null;
  ends_at: string | null; is_active: boolean; created_at: string;
  updated_at: string; created_by: string | null;
};
type Table<Row, Insert = Partial<Row>> = {
  Row: Row; Insert: Insert; Update: Partial<Row>; Relationships: [];
};
type AppDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      merchant_orders: Table<MerchantOrder>;
      customer_reviews: Table<CustomerReview, CustomerReviewInsert>;
      site_ticker_messages: Table<TickerRow, Partial<TickerRow> & Pick<TickerRow, "message">>;
    };
    Functions: Database["public"]["Functions"] & {
      merchant_create_order: {
        Args: { _product_id: string; _quantity: number; _customer_name: string; _customer_phone: string; _customer_city: string; _delivery_address: string };
        Returns: string;
      };
      merchant_get_my_store: { Args: Record<string, never>; Returns: MerchantStorePrivate[] };
      finance_ledger: { Args: Record<string, never>; Returns: FinanceLedger };
      finance_create_voucher: {
        Args: { _fund_id: string; _voucher_type: string; _amount: number; _currency: string; _party: string };
        Returns: unknown;
      };
      finance_delete_voucher: { Args: { _voucher_id: string }; Returns: boolean };
    };
  };
};
export const appDatabase = supabase as SupabaseClient<AppDatabase>;
