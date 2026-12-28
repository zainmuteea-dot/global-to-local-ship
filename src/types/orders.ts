import type { OrderStatusValue } from "@/lib/order-status";

// الحالات من المصدر الموحد src/lib/order-status.ts (نفس خطوات صفحة التتبع في التطبيق).
export type OrderStatus = OrderStatusValue;

export interface OrderItem {
  id: string;
  orderNumber: string;
  userId?: string | null;
  customerName?: string;
  customerPhone?: string;
  customerCity?: string;
  customerAddress?: string;
  productTitle: string;
  productUrl?: string;
  storeName: string;
  status: OrderStatus;
  originalPrice?: number;
  quantity?: number;
  totalCostUSD?: number;
  totalCostSAR?: number;
  totalCostYER?: number;
  intlTrackingNumber?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}
