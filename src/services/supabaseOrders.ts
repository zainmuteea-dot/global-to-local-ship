import type { OrderItem } from "@/types/orders";
import { orderStatusLabel } from "@/lib/order-status";

export const OrdersService = {
  getLocalOrders(): OrderItem[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("alsouk_orders");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as OrderItem[]) : [];
    } catch {
      return [];
    }
  },

  getStatusLabel(status: string): string {
    return orderStatusLabel(status);
  },
};
