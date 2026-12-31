import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router";
import { AdminAlerts } from "@/components/admin/AdminAlerts";
import {
  AdminDashboardShell,
  type ActivityPreview,
  type DashboardStats,
  type ShipmentPreview,
} from "@/components/admin/AdminDashboardShell";
import { AdminRouteGuard } from "@/components/admin/AdminRouteGuard";
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import {
  Bell,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  DollarSign,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Home,
  MapPin,
  MessageCircle,
  MessageSquare,
  Package,
  Phone,
  Plane,
  PlusCircle,
  Printer,
  Receipt,
  RefreshCw,
  ScanLine,
  Search,
  Send,
  Store,
  Trash2,
  TrendingUp,
  Truck,
  User,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { checkTextBeeConfiguration } from "@/services/checkTextBee";
import { AccountsTreeModal } from "@/components/admin/AccountsTreeModal";
import { AddShipmentModal } from "@/components/admin/AddShipmentModal";
import { QuickScanModal } from "@/components/admin/QuickScanModal";
import { PrintReceiptModal } from "@/components/admin/PrintReceiptModal";
import type { OrderItem, OrderStatus } from "@/types/orders";
import {
  CANCELLED_ORDER_STATUS,
  ORDER_STATUS_STEPS,
  normalizeOrderStatus,
  type OrderStatusKey,
} from "@/lib/order-status";
import { appDatabase } from "@/lib/app-database";
import {
  computeFundBalances,
  normalizeCurrency,
  pickFundForLedger,
  type FinanceFund,
  type FinanceLedger,
  type FinanceVoucher,
} from "@/lib/finance-vouchers";
function AdminRouteError({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error);

  return (
    <main
      dir="rtl"
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
        background: "#f8fafc",
        fontFamily: "sans-serif",
      }}
    >
      <section
        role="alert"
        style={{
          width: "min(100%, 680px)",
          padding: 24,
          border: "1px solid #fecaca",
          borderRadius: 16,
          background: "#fff",
          color: "#7f1d1d",
        }}
      >
        <h1>تعذّر تحميل لوحة الإدارة</h1>
        <p>انسخ رسالة الخطأ أدناه لمعرفة السبب:</p>

        <pre
          dir="ltr"
          style={{
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            padding: 12,
            borderRadius: 8,
            background: "#fef2f2",
          }}
        >
          {message}
        </pre>

        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            padding: "10px 16px",
            border: 0,
            borderRadius: 8,
            background: "#7f1d1d",
            color: "#fff",
            cursor: "pointer",
          }}
        >
          إعادة تحميل الصفحة
        </button>
      </section>
    </main>
  );
}

function ProtectedAdminRoute() {
  const { pathname } = useLocation();

  return (
    <AdminRouteGuard>
      {pathname === "/admin" ? <AdminOperationsPage /> : <Outlet />}
    </AdminRouteGuard>
  );
}

export const Route = createFileRoute("/admin")({
  component: ProtectedAdminRoute,
  errorComponent: AdminRouteError,
});

// كادر الموظفين المعتمد
interface Employee {
  id: string;
  name: string;
  role: string;
  department: string;
  phone: string;
  status: "online" | "busy" | "offline";
  tasksCompleted: number;
}

const INITIAL_EMPLOYEES: Employee[] = [
  {
    id: "1",
    name: "زين مطيع",
    role: "المدير العام ومسؤول النظام (Super Admin)",
    department: "الإدارة العليا",
    phone: "772399745",
    status: "online",
    tasksCompleted: 142,
  },
  {
    id: "2",
    name: "أحمد المهندس",
    role: "مسؤول المشتريات الدولية",
    department: "الشراء الدولي",
    phone: "771234567",
    status: "online",
    tasksCompleted: 98,
  },
  {
    id: "3",
    name: "سارة الخولاني",
    role: "المديرة المالية ورئيسة المحاسبة",
    department: "المالية والمحاسبة",
    phone: "777890123",
    status: "online",
    tasksCompleted: 85,
  },
  {
    id: "4",
    name: "عمر الشامي",
    role: "مشرف مستودع الفرز - صنعاء",
    department: "المستودعات الميدانية",
    phone: "775678901",
    status: "online",
    tasksCompleted: 114,
  },
  {
    id: "5",
    name: "فؤاد العريقي",
    role: "منسق التوزيع والشحن - عدن",
    department: "فرع عدن",
    phone: "733456789",
    status: "online",
    tasksCompleted: 67,
  },
  {
    id: "6",
    name: "ريهام العنسي",
    role: "خدمة العملاء والتتبع الفوري",
    department: "الدعم الفني",
    phone: "774567890",
    status: "online",
    tasksCompleted: 130,
  },
  {
    id: "7",
    name: "طارق الحمادي",
    role: "مندوب التوصيل الميداني - صنعاء",
    department: "التوصيل الميداني",
    phone: "778901234",
    status: "online",
    tasksCompleted: 88,
  },
  {
    id: "8",
    name: "كمال اليافعي",
    role: "مندوب التوصيل الميداني - عدن ولحج",
    department: "التوصيل الميداني",
    phone: "735678901",
    status: "online",
    tasksCompleted: 52,
  },
];

function AdminNotificationComposer() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const sendNotification = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const cleanTitle = title.trim();
    const cleanMessage = body.trim();

    if (!cleanTitle || !cleanMessage || sending) return;

    setSending(true);
    setFeedback(null);

    try {
      const { error } = await (supabase.from("notifications") as any).insert({
        user_id: null,
        title: cleanTitle,
        message: cleanMessage,
        type: "system",
        is_active: true,
      });

      if (error) throw error;

      setTitle("");
      setBody("");
      setFeedback({
        type: "success",
        text: "تم نشر الإشعار للعملاء بنجاح.",
      });
    } catch (error) {
      console.error("تعذر إرسال إشعار العملاء:", error);
      setFeedback({
        type: "error",
        text: "تعذر إرسال الإشعار. تحقق من الاتصال وصلاحيات قاعدة البيانات ثم حاول مجددًا.",
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="rounded-2xl border border-sky-100 bg-white p-4 shadow-sm" dir="rtl">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="grid size-9 place-items-center rounded-xl bg-orange-100 text-[#EA580C]">
            <Bell className="size-4" />
          </span>

          <div>
            <h3 className="text-sm font-black text-[#0A2540]">بث إشعار فوري للعملاء</h3>
            <p className="text-[11px] text-slate-500">
              سينشر الإشعار في حسابات العملاء ضمن الإشعارات داخل الموقع.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={sendNotification} className="grid grid-cols-1 gap-2.5 md:grid-cols-4">
        <input
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="عنوان الإشعار"
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold outline-none focus:border-[#0284C7] md:col-span-1"
          maxLength={150}
          required
          disabled={sending}
        />

        <input
          type="text"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="نص الإشعار التفصيلي"
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-[#0284C7] md:col-span-2"
          maxLength={2000}
          required
          disabled={sending}
        />

        <button
          type="submit"
          disabled={sending || !title.trim() || !body.trim()}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] px-4 py-2 text-xs font-bold text-white shadow-sm hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Send className="size-3.5" />
          <span>{sending ? "جارٍ الإرسال..." : "إرسال الإشعار"}</span>
        </button>
      </form>

      {feedback && (
        <p
          role={feedback.type === "error" ? "alert" : "status"}
          aria-live={feedback.type === "error" ? "assertive" : "polite"}
          className={`mt-3 rounded-xl border p-3 text-xs font-bold ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {feedback.text}
        </p>
      )}
    </section>
  );
}

// أسماء الحالات من المصدر الموحد (نفس خطوات صفحة تتبع الشحنة في التطبيق وبنفس الترتيب).
const STATUS_MAP_TO_ARABIC: Record<OrderStatus, string> = {
  ...(Object.fromEntries(ORDER_STATUS_STEPS.map((s) => [s.key, s.label])) as Record<
    OrderStatusKey,
    string
  >),
  cancelled: CANCELLED_ORDER_STATUS.label,
};
const STATUS_TEXT = STATUS_MAP_TO_ARABIC;

export default function AdminOperationsPage() {
  const [activeTab, setActiveTab] = useState<"operations" | "finance" | "employees">("operations");
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [ordersLoadedFromDatabase, setOrdersLoadedFromDatabase] = useState(false);
  const [registeredCustomersCount, setRegisteredCustomersCount] = useState<number | null>(null);

  const [employees, setEmployees] = useState<Employee[]>(() => {
    try {
      const saved = localStorage.getItem("alsouk_admin_employees");
      return saved ? JSON.parse(saved) : INITIAL_EMPLOYEES;
    } catch {
      return INITIAL_EMPLOYEES;
    }
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStore, setSelectedStore] = useState("ALL");
  const [statusNotice, setStatusNotice] = useState<{
    type: "success" | "error" | "warning";
    message: string;
  } | null>(null);
  const [updatingOrderIds, setUpdatingOrderIds] = useState<Set<string>>(() => new Set());
  const updatingOrderIdsRef = useRef<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [pendingPaymentsCount, setPendingPaymentsCount] = useState(0);
  const [newOrdersCount, setNewOrdersCount] = useState(0);
  const [salesInvoicesOrdersCount, setSalesInvoicesOrdersCount] = useState(0);
  const [routeOrders, setRouteOrders] = useState<
    Array<{ id: string; tracking_code?: string; status?: string }>
  >([]);
  const [backupLoading, setBackupLoading] = useState(false);
  const [isPosOpen, setIsPosOpen] = useState(false);
  const [posItemName, setPosItemName] = useState("");
  const [posQuantity, setPosQuantity] = useState("1");
  const [posUnitPrice, setPosUnitPrice] = useState("");
  const [posNotice, setPosNotice] = useState("");
  const [textBeeCheck, setTextBeeCheck] = useState<{
    loading: boolean;
    valid: boolean | null;
    deviceIdConfigured: boolean | null;
    message: string;
  }>({
    loading: false,
    valid: null,
    deviceIdConfigured: null,
    message: "",
  });

  // Modals state
  const [isAccountsTreeOpen, setIsAccountsTreeOpen] = useState(false);
  const [isQuickScanOpen, setIsQuickScanOpen] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [printingOrder, setPrintingOrder] = useState<OrderItem | null>(null);

  // Financial Voucher Modal
  const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
  const [voucherType, setVoucherType] = useState<"receipt" | "payment">("receipt");
  const [voucherAmount, setVoucherAmount] = useState("");
  const [voucherCurrency, setVoucherCurrency] = useState("SAR");
  const [voucherFund, setVoucherFund] = useState("");
  const [voucherParty, setVoucherParty] = useState("");
  const [voucherSaving, setVoucherSaving] = useState(false);
  const [voucherNotice, setVoucherNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [funds, setFunds] = useState<FinanceFund[]>([]);
  const [vouchers, setVouchers] = useState<FinanceVoucher[]>([]);
  const [vouchersError, setVouchersError] = useState("");
  const [deletingVoucherId, setDeletingVoucherId] = useState<string | null>(null);

  const navigateTo = (path: string) => {
    if (typeof window !== "undefined") window.location.href = path;
  };

  const fetchPendingMerchantOrders = async () => {
    const { data, count, error } = await (supabase as any)
      .from("merchant_orders")
      .select("id", { count: "exact" })
      .in("status", ["pending", "new", "awaiting_review"])
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;
    return {
      ids: (data ?? []).map((row: { id: string }) => String(row.id)),
      count: count ?? 0,
    };
  };

  const {
    data: pendingMerchantOrders,
    error: pendingMerchantOrdersError,
    isLoading: pendingMerchantOrdersLoading,
  } = useSWR("admin-pending-merchant-orders", fetchPendingMerchantOrders, {
    refreshInterval: 30_000,
    revalidateOnFocus: true,
  });

  const openMerchantMarket = () => {
    if (pendingMerchantOrdersLoading || !pendingMerchantOrders) {
      window.alert("جارٍ التحقق من طلبات التجار. حاول مرة أخرى بعد لحظات.");
      return;
    }
    if (pendingMerchantOrdersError) {
      window.alert("تعذّر التحقق من طلبات التجار. لن يتم عرض العدد على أنه صفر.");
      return;
    }
    if (pendingMerchantOrders.count === 0) {
      navigateTo("/admin/merchant-market");
      return;
    }

    const orderNumbers = pendingMerchantOrders.ids
      .slice(0, 12)
      .map((id: string) => `#${id.replaceAll("-", "").slice(0, 8).toUpperCase()}`)
      .join(" ، ");
    const moreOrders =
      pendingMerchantOrders.count > 12 ? `، و${pendingMerchantOrders.count - 12} طلبات أخرى` : "";

    if (
      window.confirm(
        `يوجد ${pendingMerchantOrders.count} طلبات من التجار بانتظار التوزيع: ${orderNumbers}${moreOrders} - هل تريد فتح إدارة سوق التجار؟`,
      )
    ) {
      navigateTo("/admin/merchant-market");
    }
  };

  const fetchLedger = async () => {
    const { data, error } = await appDatabase.rpc("finance_ledger");
    if (error) {
      console.error("تعذر تحميل دفتر المالية:", error);
      setVouchersError("تعذّر تحميل السندات المالية. تأكد أن حسابك يملك صلاحية المالية.");
      return;
    }
    const ledger = (data ?? {}) as Partial<FinanceLedger>;
    setVouchersError("");
    setFunds(Array.isArray(ledger.funds) ? ledger.funds : []);
    setVouchers(Array.isArray(ledger.vouchers) ? ledger.vouchers : []);
  };

  useEffect(() => {
    void fetchLedger();
    // funds/vouchers مقفلة على service_role بعد Block B1، فلا يصلهما Realtime؛ نعيد القراءة دوريًا.
    const timer = window.setInterval(() => {
      void fetchLedger();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const fundBalances = useMemo(() => computeFundBalances(vouchers), [vouchers]);

  const openVoucherModal = (type: "receipt" | "payment") => {
    const firstFund = voucherFund ? funds.find((fund) => fund.id === voucherFund) ?? funds[0] : funds[0];
    setVoucherType(type);
    setVoucherAmount("");
    setVoucherParty("");
    setVoucherFund(firstFund?.id ?? "");
    if (firstFund?.currency) setVoucherCurrency(normalizeCurrency(firstFund.currency));
    setVoucherNotice(null);
    setIsVoucherModalOpen(true);
  };

  const saveVoucher = async () => {
    const amount = Number(voucherAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setVoucherNotice({ type: "error", message: "أدخل مبلغاً صحيحاً أكبر من صفر." });
      return;
    }
    if (!voucherFund) {
      setVoucherNotice({ type: "error", message: "اختر الصندوق أو البنك أولاً." });
      return;
    }
    setVoucherSaving(true);
    setVoucherNotice(null);
    try {
      const { error } = await appDatabase.rpc("finance_create_voucher", {
        _fund_id: voucherFund,
        _voucher_type: voucherType,
        _amount: Math.round(amount * 100) / 100,
        _currency: voucherCurrency,
        _party: voucherParty.trim().slice(0, 200),
      });
      if (error) throw error;
      const fundName = funds.find((fund) => fund.id === voucherFund)?.name ?? "الصندوق المحدد";
      setIsVoucherModalOpen(false);
      setVoucherNotice({
        type: "success",
        message: `تم حفظ ${voucherType === "receipt" ? "سند القبض" : "سند الصرف"} بمبلغ ${amount.toLocaleString("en-US")} ${voucherCurrency} وترحيله إلى ${fundName}.`,
      });
      void fetchLedger();
    } catch (error) {
      console.error("تعذر حفظ السند:", error);
      setVoucherNotice({
        type: "error",
        message:
          error instanceof Error && error.message
            ? error.message
            : "تعذّر حفظ السند. تأكد أن حسابك يملك صلاحية إدارة المالية ثم حاول مجدداً.",
      });
    } finally {
      setVoucherSaving(false);
    }
  };

  const deleteVoucher = async (voucher: FinanceVoucher) => {
    if (!window.confirm(`حذف السند بمبلغ ${voucher.amount} ${voucher.currency} نهائياً؟`)) return;
    setDeletingVoucherId(voucher.id);
    const { data, error } = await appDatabase.rpc("finance_delete_voucher", {
      _voucher_id: voucher.id,
    });
    setDeletingVoucherId(null);
    if (error || !data) {
      const message = error?.message
        ? error.message
        : "تعذّر حذف السند. الحذف متاح للمشرف العام فقط.";
      setVoucherNotice({ type: "error", message });
      setVouchersError(message);
      return;
    }
    setVouchersError("");
    setVouchers((prev) => prev.filter((v) => v.id !== voucher.id));
  };


  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const refreshPendingPayments = async () => {
    const { count, error } = await supabase
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending");
    if (!error) setPendingPaymentsCount(count ?? 0);
  };

  useEffect(() => {
    refreshPendingPayments();
    const channel = supabase
      .channel("admin_pending_payments_badge")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "payments" },
        refreshPendingPayments,
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const fetchNewOrdersCount = async () => {
    try {
      const { count, error } = await supabase
        .from("orders")
        .select("id", { count: "exact", head: true })
        .in("status", ["جديد", "new"]);
      if (!error && typeof count === "number") {
        setNewOrdersCount(count);
      }
    } catch (err) {
      console.error("فشل جلب عدد الطلبات الجديدة:", err);
    }
  };

  useEffect(() => {
    void fetchNewOrdersCount();
    const interval = setInterval(() => {
      void fetchNewOrdersCount();
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const fetchSalesInvoicesOrdersCount = async () => {
    try {
      const clearedAt =
        typeof window !== "undefined" ? localStorage.getItem("sales_invoices_cleared_at") : null;
      let query = supabase
        .from("orders")
        .select("id", { count: "exact", head: true })
        .in("status", ["new", "pending", "جديد", "NEW", "PENDING"]);

      if (clearedAt) {
        query = query.gt("created_at", clearedAt);
      }

      const { count, error } = await query;
      if (!error && typeof count === "number") {
        setSalesInvoicesOrdersCount(count);
      }
    } catch (err) {
      console.error("فشل جلب عدد طلبات فواتير المبيعات:", err);
    }
  };

  useEffect(() => {
    void fetchSalesInvoicesOrdersCount();
    const interval = setInterval(() => {
      void fetchSalesInvoicesOrdersCount();
    }, 30000);

    const channel = supabase
      .channel("admin_sales_invoices_orders_realtime")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "orders" }, (payload) => {
        const newRecord = payload.new as { status?: string } | null;
        const status = String(newRecord?.status ?? "").toLowerCase();
        if (["new", "pending", "جديد"].includes(status)) {
          setSalesInvoicesOrdersCount((prev) => prev + 1);
        }
      })
      .subscribe();

    return () => {
      clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, []);

  const handleSalesInvoicesClick = () => {
    try {
      if (typeof window !== "undefined") {
        localStorage.setItem("sales_invoices_cleared_at", new Date().toISOString());
      }
    } catch {}
    setSalesInvoicesOrdersCount(0);
    navigateTo("/sales-invoices");
  };

  const fetchRouteOrders = async () => {
    try {
      const { data, error } = await supabase
        .from("orders")
        .select("id, tracking_code, status, created_at")
        .in("status", ["pending", "new", "awaiting_review", "جديد", "قيد المراجعة"])
        .order("created_at", { ascending: false });
      if (!error && data) {
        setRouteOrders(data as any);
      }
    } catch (err) {
      console.error("فشل جلب طلبات توزيع المسارات:", err);
    }
  };

  useEffect(() => {
    void fetchRouteOrders();
    const interval = setInterval(() => {
      void fetchRouteOrders();
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const handleRouteDispatchClick = async () => {
    let currentOrders = routeOrders;
    try {
      const { data, error } = await supabase
        .from("orders")
        .select("id, tracking_code, status, created_at")
        .in("status", ["pending", "new", "awaiting_review", "جديد", "قيد المراجعة"])
        .order("created_at", { ascending: false });
      if (!error && data) {
        currentOrders = data as any;
        setRouteOrders(currentOrders);
      }
    } catch (err) {
      console.error("فشل التحقق من طلبات توزيع المسارات:", err);
    }

    if (!currentOrders || currentOrders.length === 0) {
      window.alert("لا توجد طلبات جديدة للتوزيع حالياً");
      return;
    }

    const orderNumbers = currentOrders.map(
      (o: any) => `#${o.tracking_code || o.order_number || String(o.id).slice(0, 8)}`,
    );
    const displayNumbers =
      orderNumbers.length > 8
        ? `${orderNumbers.slice(0, 8).join(" ، ")} ... و ${orderNumbers.length - 8} أخرى`
        : orderNumbers.join(" ، ");
    const confirmMessage = `يوجد ${currentOrders.length} طلب بانتظار التوزيع: ${displayNumbers} - هل تريد فتح صفحة توزيع المسارات؟`;

    if (window.confirm(confirmMessage)) {
      navigateTo("/admin/routes");
    }
  };

  const downloadLocalBackup = async () => {
    setBackupLoading(true);

    try {
      const batchSize = 500;
      const rows: unknown[] = [];
      let from = 0;

      while (true) {
        const { data, error } = await supabase
          .from("orders")
          .select("*")
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, from + batchSize - 1);

        if (error) throw error;

        const batch = data ?? [];
        rows.push(...batch);

        if (batch.length < batchSize) break;
        from += batchSize;
      }

      const payload = {
        exportedAt: new Date().toISOString(),
        exportType: "orders_export",
        warning:
          "تصدير للطلبات التي يستطيع هذا الحساب قراءتها فقط، وليس نسخة احتياطية كاملة من قاعدة البيانات.",
        count: rows.length,
        orders: rows,
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `alsouk-orders-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error("فشل تصدير الطلبات:", error);
      window.alert(
        `تعذّر تصدير الطلبات: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setBackupLoading(false);
    }
  };

  const copyTrackingCode = async (order: OrderItem) => {
    const tracking = order.intlTrackingNumber || order.orderNumber;
    try {
      await navigator.clipboard.writeText(tracking);
      window.alert(`تم نسخ رقم التتبع: ${tracking}`);
    } catch {
      window.prompt("انسخ رقم التتبع:", tracking);
    }
  };

  const printPosReceipt = async () => {
    const qty = Math.max(1, Number(posQuantity) || 1);
    const unit = Math.max(0, Number(posUnitPrice) || 0);
    const total = qty * unit;
    if (!posItemName.trim() || total <= 0) {
      setPosNotice("أدخل اسم الصنف وسعراً صحيحاً قبل الطباعة.");
      return;
    }
    const receiptWindow = window.open("", "_blank", "width=420,height=640");
    if (!receiptWindow) {
      setPosNotice("اسمح بالنوافذ المنبثقة لطباعة الفاتورة.");
      return;
    }
    receiptWindow.document.write(
      `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>فاتورة كاشير</title><style>body{font-family:Arial,sans-serif;padding:28px;color:#123}h1{font-size:20px}table{width:100%;border-collapse:collapse;margin-top:24px}td,th{border-bottom:1px solid #ddd;padding:12px;text-align:right}.total{font-size:18px;font-weight:bold;margin-top:24px}</style><h1>السوق الشامل — فاتورة كاشير</h1><p>${new Date().toLocaleString("en-US")}</p><table><tr><th>الصنف</th><th>الكمية</th><th>السعر</th></tr><tr><td>${posItemName.replace(/[<>]/g, "")}</td><td>${qty}</td><td>${unit.toLocaleString("en-US")}</td></tr></table><p class="total">الإجمالي: ${total.toLocaleString("en-US")} YER</p><script>window.onload=()=>window.print()<\/script></html>`,
    );
    receiptWindow.document.close();

    setPosNotice("جارٍ تسجيل المبلغ في الصندوق النقدي…");
    const cashFund = pickFundForLedger(funds, "YER");
    if (!cashFund) {
      setPosNotice(
        "طُبع الإيصال، لكن لا يوجد صندوق نقدي بالريال اليمني في جدول المحافظ. جهّز الصندوق أولًا.",
      );
      return;
    }
    const { error } = await appDatabase.rpc("finance_create_voucher", {
      _fund_id: cashFund.id,
      _voucher_type: "receipt",
      _amount: total,
      _currency: "YER",
      _party: `كاشير POS — ${posItemName.trim().slice(0, 160)} × ${qty}`,
    });
    if (error) {
      console.error("تعذر تسجيل بيع POS:", error);
      setPosNotice("طُبع الإيصال، لكن تعذّر تسجيل المبلغ بالقاعدة. تحقق من صلاحية المالية.");
      return;
    }
    setPosNotice(
      `تم طباعة الإيصال وتسجيل ${total.toLocaleString("en-US")} YER في ${cashFund.name}.`,
    );
    setPosItemName("");
    setPosQuantity("1");
    setPosUnitPrice("");
    void fetchLedger();
  };

  useEffect(() => {
    try {
      localStorage.setItem("alsouk_admin_employees", JSON.stringify(employees));
    } catch {}
  }, [employees]);

  const fetchRegisteredCustomerCount = async () => {
    const { data, error } = await supabase.functions.invoke("admin-customers", {
      body: { action: "count" },
    });
    const customerCount = data?.customerCount;
    if (
      !error &&
      data?.success === true &&
      typeof customerCount === "number" &&
      Number.isSafeInteger(customerCount) &&
      customerCount >= 0
    ) {
      setRegisteredCustomersCount(customerCount);
      return;
    }

    // Older deployed Edge Functions may not support the count action yet.
    const { count, error: profileCountError } = await supabase
      .from("profiles")
      .select("id", { count: "exact", head: true });
    if (profileCountError || typeof count !== "number" || count < 0) {
      console.error(
        "تعذر تحميل عدد حسابات العملاء:",
        profileCountError ?? error ?? data?.error ?? "invalid response",
      );
      setRegisteredCustomersCount(null);
      return;
    }
    setRegisteredCustomersCount(count);
  };

  // دالة جلب الشحنات من قاعدة بيانات Lovable Cloud
  const fetchOrdersFromDatabase = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("orders")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;

      const mappedOrders: OrderItem[] = (data ?? []).map((item: any) => {
        const link = String(item.product_link || "").toLowerCase();
        let store = "متجر غير محدد";
        if (link.includes("amazon")) store = "Amazon";
        else if (link.includes("aliexpress")) store = "AliExpress";
        else if (link.includes("alibaba")) store = "Alibaba";
        else if (link.includes("temu")) store = "TEMU";
        else if (link.includes("trendyol")) store = "Trendyol";
        const uiStatus: OrderStatus = normalizeOrderStatus(item.status) ?? "new";
        return {
          id: String(item.id),
          orderNumber: item.tracking_code || `SQ-${String(item.id).slice(0, 8)}`,
          customerName: item.customer_name || "عميل مسجل",
          customerPhone: item.phone ?? "",
          userId: item.user_id ?? null,
          productTitle: item.product_name || "شحنة وساطة دولية",
          productUrl: item.product_link || "",
          storeName: store,
          status: uiStatus,
          originalPrice: item.total_cost_sar ?? undefined,
          totalCostUSD: item.total_cost_usd ?? undefined,
          totalCostSAR: item.total_cost_sar ?? undefined,
          totalCostYER: item.total_cost_yer ?? undefined,
          intlTrackingNumber: item.tracking_code || "",
          notes: item.notes ?? "",
          createdAt: item.created_at || new Date().toISOString(),
          updatedAt: item.updated_at || undefined,
        };
      });
      setOrders(mappedOrders);
      setOrdersLoadedFromDatabase(true);
    } catch (err) {
      console.error("خطأ في قراءة الطلبات من القاعدة:", err);
      setOrdersLoadedFromDatabase(false);
      setStatusNotice({
        type: "error",
        message:
          "تعذر تحميل الطلبات من قاعدة البيانات؛ لم تُعرض بيانات محلية على أنها سجلات حقيقية.",
      });
    } finally {
      setLoading(false);
    }
  };

  // تحديث الطلبات والعملاء من قاعدة البيانات، مع استماع للتغييرات وفحص ��حتياطي دوري.
  useEffect(() => {
    fetchOrdersFromDatabase();
    void fetchRegisteredCustomerCount();

    const refreshCustomerCount = () => void fetchRegisteredCustomerCount();
    const ordersChannel = supabase
      .channel("admin_orders_realtime_sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
        fetchOrdersFromDatabase();
      })
      .subscribe();
    const customersChannel = supabase
      .channel("admin_registered_customers_realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles" },
        refreshCustomerCount,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "user_roles" },
        refreshCustomerCount,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "customer_delete_jobs" },
        refreshCustomerCount,
      )
      .subscribe();
    const customerCountTimer = window.setInterval(refreshCustomerCount, 60_000);

    return () => {
      window.clearInterval(customerCountTimer);
      void supabase.removeChannel(ordersChannel);
      void supabase.removeChannel(customersChannel);
    };
  }, []);

  // تحديث حالة الشحنة، مع منع الطلبات المتكررة ورسالة نتيجة واضحة.
  const handleStatusChange = async (orderId: string, newStatus: OrderStatus) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (
      !targetOrder ||
      targetOrder.status === newStatus ||
      updatingOrderIdsRef.current.has(orderId)
    )
      return;

    const currentStatus = STATUS_MAP_TO_ARABIC[targetOrder.status] || targetOrder.status;
    const nextStatus = STATUS_MAP_TO_ARABIC[newStatus] || newStatus;
    const confirmed = window.confirm(
      `تأكيد تحديث الطلب ${targetOrder.orderNumber}:\n\nالحالة الحالية: ${currentStatus}\nالحالة الجديدة: ${nextStatus}\n\nهل تريد المتابعة؟`,
    );
    if (!confirmed) return;

    updatingOrderIdsRef.current.add(orderId);
    setUpdatingOrderIds(new Set(updatingOrderIdsRef.current));
    setStatusNotice(null);

    try {
      const { error } = await supabase
        .from("orders")
        // نحفظ مفتاح الحالة الموحد في نفس الحقل الذي تقرأه صفحة التتبع.
        .update({ status: newStatus, updated_at: new Date().toISOString() })
        .eq("id", orderId);
      if (error) throw error;

      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, status: newStatus, updatedAt: new Date().toISOString() } : o,
        ),
      );

      // Send one TextBee notice for each mapped shipment milestone. The server
      // validates the persisted status and deduplicates by (order, stage).
      // رموز مراحل SMS الحالية في الخادم (لم تتغير)، مقابل الحالات الموحدة.
      const stageSmsCode: Partial<Record<OrderStatus, string>> = {
        priced_waiting_pay: "payment_review",
        purchased: "purchased",
        processing: "international_warehouse",
        international_ship: "international_transit",
        local_warehouse: "customs_local",
        out_for_delivery: "out_for_delivery",
        delivered: "delivered",
      };
      let stageSmsNotice = "";
      const stageCode = stageSmsCode[newStatus];
      if (stageCode) {
        const { data: smsResult, error: smsError } = await supabase.functions.invoke(
          "send-shipment-stage-sms",
          { body: { orderId, stageCode } },
        );
        if (smsError) {
          stageSmsNotice = " SMS: افحص سجل المرحلة قبل أي إعادة إرسال؛ قد تكون النتيجة غير مؤكدة.";
        } else if (smsResult?.status === "accepted") {
          stageSmsNotice = " SMS: قبل TextBee الطلب، وهذا لا يؤكد وصوله للهاتف.";
        } else {
          stageSmsNotice = ` SMS: ${smsResult?.message || "راجع سجل SMS للمرحلة."}`;
        }
      }

      if (targetOrder.userId) {
        const { error: notificationError } = await (supabase.from("notifications") as any).insert({
          user_id: targetOrder.userId,
          title: `تحديث مسار الشحنة (${targetOrder.orderNumber})`,
          message: `مرحباً ${targetOrder.customerName}، شحنتك أصبحت في مرحلة: ${STATUS_TEXT[newStatus]}`,
          type: "shipment_update",
          is_active: true,
        });
        if (notificationError) {
          console.error("تم تحديث حالة الطلب لكن تعذر إنشاء الإشعار:", notificationError);
          setStatusNotice({
            type: "warning",
            message: `تم تحديث حالة الطلب ${targetOrder.orderNumber}، لكن تعذر حفظ إشعار التطبيق.${stageSmsNotice}`,
          });
          return;
        }
      } else {
        setStatusNotice({
          type: "warning",
          message: `تم تحديث حالة الطلب ${targetOrder.orderNumber}، لكن الطلب غير مرتبط بحساب عميل لإشعار التطبيق.${stageSmsNotice}`,
        });
        return;
      }

      setStatusNotice({
        type: stageSmsNotice ? "warning" : "success",
        message: `تم تحديث حالة الطلب ${targetOrder.orderNumber} إلى «${nextStatus}» بنجاح.${stageSmsNotice}`,
      });
    } catch (error) {
      console.error("فشل تحديث حالة الطلب:", error);
      setStatusNotice({
        type: "error",
        message: `تعذر تحديث حالة الطلب ${targetOrder.orderNumber}. تحقق من الاتصال ثم حاول مرة أخرى.`,
      });
    } finally {
      updatingOrderIdsRef.current.delete(orderId);
      setUpdatingOrderIds(new Set(updatingOrderIdsRef.current));
    }
  };

  // حذف الطلب من قاعدة البيانات أولاً، ثم إزالته من الشاشة بعد تأكيد النجاح.
  const handleDeleteOrder = async (orderId: string, orderNumber: string) => {
    // يمنع حذف الطلب أثناء تحديثه أو بدء أكثر من عملية على الطلب نفسه.
    if (updatingOrderIdsRef.current.has(orderId)) return;

    if (!window.confirm(`هل أنت متأكد من حذف الشحنة (${orderNumber}) نهائياً؟`)) return;

    updatingOrderIdsRef.current.add(orderId);
    setUpdatingOrderIds(new Set(updatingOrderIdsRef.current));
    setStatusNotice(null);

    try {
      const { data, error } = await supabase
        .from("orders")
        .delete()
        .eq("id", orderId)
        .select("id")
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        throw new Error("لم يُحذف أي سجل؛ قد يكون الطلب غير موجود أو لا تتوفر صلاحية الحذف.");
      }

      // لا تُحدّث القائمة إلا بعد تأكيد قاعدة البيانات حذف السجل.
      setOrders((prev) => prev.filter((order) => order.id !== orderId));
      setStatusNotice({
        type: "success",
        message: `تم حذف الطلب ${orderNumber} بنجاح.`,
      });
    } catch (error) {
      console.error("فشل حذف الطلب من قاعدة البيانات:", error);
      setStatusNotice({
        type: "error",
        message: `تعذر حذف الطلب ${orderNumber}. بقي في القائمة. تحقق من الاتصال أو صلاحية الحذف ثم حاول مرة أخرى.`,
      });
    } finally {
      updatingOrderIdsRef.current.delete(orderId);
      setUpdatingOrderIds(new Set(updatingOrderIdsRef.current));
    }
  };

  // إضافة شحنة جديدة وحفظها بالقاعدة
  const handleCreateShipment = async (newOrder: OrderItem) => {
    const originalPriceSAR = Number(newOrder.originalPrice);
    const hasValidOriginalPrice = Number.isFinite(originalPriceSAR) && originalPriceSAR > 0;
    const totalCostYER = hasValidOriginalPrice ? Math.round(originalPriceSAR * 142) : undefined;

    // السعر المدخل في نموذج الإدارة موسوم بـ SAR. نخزن الأصل كما هو،
    // ونحفظ مقابله بالريال اليمني ح��ب معامل التحويل المستخدم في صفحة الطلبات.
    const orderCode = String(newOrder.orderNumber ?? "").trim();
    if (!orderCode) {
      setStatusNotice({
        type: "error",
        message: "تعذّر حفظ الطلب: يجب إنشاء رقم طلب ورمز تتبع أولاً.",
      });
      return;
    }

    const insertPayload = {
      tracking_code: orderCode,
      order_number: orderCode,
      customer_name: newOrder.customerName,
      phone: newOrder.customerPhone,
      product_link: `https://${newOrder.storeName.toLowerCase()}.com`,
      product_name: newOrder.productTitle,
      status: normalizeOrderStatus(newOrder.status) ?? "new",
      notes: newOrder.customerCity || "صنعاء",
      ...(hasValidOriginalPrice
        ? {
            total_cost_sar: originalPriceSAR,
            total_cost_yer: totalCostYER,
            quote_currency: "YER",
            original_currency: "SAR",
          }
        : {}),
    };

    try {
      const { data: savedOrder, error } = await (supabase.from("orders") as any)
        .insert(insertPayload)
        .select("id, tracking_code, order_number")
        .single();
      if (error) throw error;
      if (
        !savedOrder?.id ||
        savedOrder.tracking_code !== orderCode ||
        savedOrder.order_number !== orderCode
      ) {
        throw new Error("لم يتأكد حفظ رقم الطلب ورمز التتبع بالقيمة نفسها.");
      }

      setOrders((prev) => [newOrder, ...prev]);
      setIsAddModalOpen(false);
      setStatusNotice({
        type: "success",
        message: hasValidOriginalPrice
          ? `تم حفظ الشحنة ${newOrder.orderNumber} والتكلفة ${totalCostYER?.toLocaleString("en-US")} ر.ي.`
          : `تم حفظ الشحنة ${newOrder.orderNumber} دون تكلفة؛ لم يُدخل سعر موجب.`,
      });
    } catch (e) {
      console.error("فشل حفظ الشحنة بالقاعدة:", e);
      setIsAddModalOpen(false);
      setStatusNotice({
        type: "error",
        message:
          "تعذّر حفظ الشحنة. لم تُضف للقائمة؛ تحقق من اتصال قاعدة البيانات ومن وجود أعمدة التكلفة في جدول orders ثم أعد المحاولة.",
      });
    }
  };

  const sendWhatsAppNotification = (order: OrderItem) => {
    const rawPhone = String(order.customerPhone ?? "").replace(/\D/g, "");
    const phone = rawPhone.startsWith("00")
      ? rawPhone.slice(2)
      : rawPhone.startsWith("967")
        ? rawPhone
        : `967${rawPhone.replace(/^0+/, "")}`;

    if (!/^9677\d{8}$/.test(phone)) {
      window.alert("رقم العميل غير صالح لواتساب. تحقق من الرقم اليمني المسجل.");
      return;
    }

    const statusLabel = STATUS_TEXT[order.status] || order.status;
    const message =
      `مرحباً ${order.customerName}،\n` +
      `شحنتك رقم (${order.orderNumber}) من متجر ${order.storeName}:\n` +
      `الحالة الحالية: ${statusLabel}\n` +
      `رقم التتبع: ${order.intlTrackingNumber || order.orderNumber}\n\n` +
      "شكراً لتسوقك مع السوق الشامل 🌟";
    const url = new URL(`https://wa.me/${phone}`);
    url.searchParams.set("text", message);
    window.open(url.toString(), "_blank", "noopener,noreferrer");
  };

  // تصفية الشحنات
  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      const matchStore =
        selectedStore === "ALL" || o.storeName.toUpperCase() === selectedStore.toUpperCase();
      const matchSearch =
        searchQuery === "" ||
        o.orderNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (o.customerName ?? "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        (o.customerPhone ?? "").includes(searchQuery) ||
        (o.intlTrackingNumber &&
          o.intlTrackingNumber.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchStore && matchSearch;
    });
  }, [orders, selectedStore, searchQuery]);

  // المؤشرات KPIs
  const totalShipments = orders.length;
  const transitShipments = orders.filter((o) =>
    ["purchased", "processing", "international_ship", "shipped"].includes(o.status),
  ).length;
  const deliveredShipments = orders.filter((o) => o.status === "delivered").length;
  const yerReceipts = vouchers
    .filter((v) => v.voucher_type === "receipt" && v.currency === "YER")
    .reduce((sum, v) => sum + Number(v.amount), 0);
  const yerPayments = vouchers
    .filter((v) => v.voucher_type === "payment" && v.currency === "YER")
    .reduce((sum, v) => sum + Number(v.amount), 0);
  const billedRevenue: number | null = vouchersError ? null : yerReceipts;
  const netProfit: number | null = vouchersError ? null : yerReceipts - yerPayments;
  const dashboardOrders = ordersLoadedFromDatabase
    ? [...orders].sort((a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? ""))
    : [];
  const totalCollectedYER = ordersLoadedFromDatabase
    ? dashboardOrders.reduce((total, order) => total + (order.totalCostYER ?? 0), 0)
    : null;
  const hasCollectedYER =
    ordersLoadedFromDatabase && dashboardOrders.some((order) => order.totalCostYER != null);
  const dashboardStats: DashboardStats = {
    activeShipments: ordersLoadedFromDatabase
      ? dashboardOrders.filter((order) => !["delivered", "cancelled"].includes(order.status)).length
      : null,
    registeredCustomers: registeredCustomersCount,
    followUpOrders: ordersLoadedFromDatabase
      ? dashboardOrders.filter((order) =>
          ["new", "accepted", "pricing", "priced_waiting_pay"].includes(order.status),
        ).length
      : null,
    completedShipments: ordersLoadedFromDatabase
      ? dashboardOrders.filter((order) => order.status === "delivered").length
      : null,
    totalCollected: hasCollectedYER ? String(totalCollectedYER) : null,
  };
  const dashboardShipments: ShipmentPreview[] = dashboardOrders.slice(0, 3).map((order) => ({
    id: order.orderNumber,
    status: STATUS_MAP_TO_ARABIC[order.status] || order.status,
    detail: `الحالة المسجلة في الطلب: ${STATUS_MAP_TO_ARABIC[order.status] || order.status}`,
    progress: null,
    tone:
      order.status === "delivered"
        ? "green"
        : ["new", "accepted", "pricing", "priced_waiting_pay"].includes(order.status)
          ? "orange"
          : "blue",
  }));
  const relativeArabicTime = (isoDate: string) => {
    const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(isoDate)) / 60_000));
    if (minutes < 1) return "الآن";
    if (minutes < 60) return `منذ ${minutes} دقيقة`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `منذ ${hours} ساعة`;
    return `منذ ${Math.floor(hours / 24)} يوم`;
  };
  const dashboardActivities: ActivityPreview[] = dashboardOrders.slice(0, 3).map((order) => ({
    icon: "plus",
    text: `تم تسجيل الطلب #${order.orderNumber} للعميل ${order.customerName ?? "غير معروف"}`,
    time: relativeArabicTime(order.createdAt ?? ""),
  }));

  const runTextBeeCheck = async () => {
    setTextBeeCheck({
      loading: true,
      valid: null,
      deviceIdConfigured: null,
      message: "جارٍ فحص إعداد TextBee دون إرسال رسالة…",
    });

    try {
      const result = await checkTextBeeConfiguration();
      setTextBeeCheck({ loading: false, ...result });
    } catch (error) {
      setTextBeeCheck({
        loading: false,
        valid: false,
        deviceIdConfigured: null,
        message: error instanceof Error ? error.message : "تعذّر فحص إعداد TextBee.",
      });
    }
  };

  return (
    <AdminDashboardShell
      stats={dashboardStats}
      shipments={dashboardShipments}
      activities={dashboardActivities}
      dataNotice={
        ordersLoadedFromDatabase
          ? "الأرقام والشحنات والنشاط مشتقة من جدول orders. مبلغ التحصيل غير معروض لعدم اعتماد مصدر مالي."
          : "لم يتم تحميل بيانات موثقة من جدول orders بعد؛ القيم المالية والنشاط التجريبي غير معروضين."
      }
      onSearch={setSearchQuery}
      toolbar={
        <div className="flex w-full min-w-0 flex-wrap items-center justify-start gap-2" dir="rtl">
          <button
            type="button"
            onClick={() => navigateTo("/admin/orders")}
            className="relative inline-flex min-h-10 items-center gap-2 text-white shadow-sm transition-opacity hover:opacity-90 active:scale-[0.98]"
            style={{
              backgroundColor: "#FD7E14",
              borderRadius: "10px",
              fontSize: "16px",
              fontWeight: "bold",
              padding: "8px 16px",
            }}
          >
            <span className="text-[18px] leading-none" aria-hidden="true">
              📦
            </span>
            <span>طلبات العملاء</span>
            {newOrdersCount > 0 && (
              <span
                className="absolute -top-2 -left-2 flex items-center justify-center rounded-full text-white font-bold animate-pulse shadow-md"
                style={{
                  backgroundColor: "#DC3545",
                  width: "20px",
                  height: "20px",
                  fontSize: "11px",
                  lineHeight: 1,
                }}
              >
                {newOrdersCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={handleSalesInvoicesClick}
            className="relative inline-flex min-h-10 items-center gap-2 bg-[#198754] text-white font-bold px-5 py-3 rounded-[10px] text-[16px] transition-opacity hover:opacity-90 active:scale-[0.98] shadow-sm"
          >
            <Receipt className="size-5 shrink-0" aria-hidden="true" />
            <span>فواتير المبيعات</span>
            {salesInvoicesOrdersCount > 0 && (
              <span
                className="absolute -top-2 -left-2 flex items-center justify-center rounded-full text-white font-bold animate-pulse shadow-md"
                style={{
                  backgroundColor: "#DC3545",
                  width: "20px",
                  height: "20px",
                  fontSize: "11px",
                  lineHeight: 1,
                }}
              >
                {salesInvoicesOrdersCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => navigateTo("/admin/payments")}
            className="relative inline-flex min-h-10 items-center gap-2 bg-[#198754] text-white font-bold px-5 py-3 rounded-[10px] text-[16px] transition-opacity hover:opacity-90 active:scale-[0.98] shadow-sm"
          >
            <span className="text-[18px] leading-none" aria-hidden="true">
              💳
            </span>
            <span>طرق الدفع</span>
            {pendingPaymentsCount > 0 && (
              <span className="absolute -top-2 -left-2 bg-[#DC3545] text-white text-[12px] font-bold w-[22px] h-[22px] rounded-full flex items-center justify-center animate-pulse shadow-md">
                {pendingPaymentsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={fetchOrdersFromDatabase}
            disabled={loading}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> تحديث
          </button>
          <button
            type="button"
            onClick={handleRouteDispatchClick}
            className="relative inline-flex min-h-10 items-center gap-2 text-white shadow-sm transition-opacity hover:opacity-90 active:scale-[0.98]"
            style={{
              backgroundColor: "#0F4C81",
              borderRadius: "10px",
              fontSize: "16px",
              fontWeight: "bold",
              padding: "8px 16px",
            }}
          >
            <span className="text-[18px] leading-none" aria-hidden="true">
              🚚
            </span>
            <span>توزيع الطلبات على المسارات</span>
            {routeOrders.length > 0 && (
              <span
                className="absolute -top-2 -left-2 flex items-center justify-center rounded-full text-white font-bold animate-bounce shadow-md"
                style={{
                  backgroundColor: "#DC3545",
                  minWidth: "22px",
                  height: "22px",
                  padding: "0 5px",
                  fontSize: "11px",
                  lineHeight: 1,
                }}
              >
                {routeOrders.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={openMerchantMarket}
            className="relative inline-flex min-h-10 max-w-full items-center gap-2 rounded-xl bg-emerald-800 px-3 py-2 text-xs font-bold leading-5 text-white shadow-sm transition-colors hover:bg-emerald-900 active:scale-[0.98]"
            aria-label={`إدارة سوق التجار على المسارات، ${pendingMerchantOrders?.count ?? 0} طلبات جديدة`}
          >
            <Store className="size-4 shrink-0" aria-hidden="true" />
            <span className="whitespace-normal text-right sm:whitespace-nowrap">
              إدارة سوق التجار على المسارات
            </span>
            {(pendingMerchantOrders?.count ?? 0) > 0 && (
              <span
                className="absolute -left-2 -top-2 grid size-5 place-items-center rounded-full bg-red-600 text-[10px] font-black text-white shadow-md animate-bounce"
                aria-live="polite"
              >
                {pendingMerchantOrders?.count}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => navigateTo("/notifications")}
            className="relative grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600"
            aria-label="الإشعارات"
          >
            <Bell className="size-4" />
            {pendingPaymentsCount > 0 && (
              <span className="absolute -top-1 -left-1 grid size-5 place-items-center rounded-full bg-red-600 text-[10px] font-black text-white">
                {pendingPaymentsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={runTextBeeCheck}
            disabled={textBeeCheck.loading}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`size-4 ${textBeeCheck.loading ? "animate-spin" : ""}`} />
            {textBeeCheck.loading ? "جارٍ الفحص…" : "فحص TextBee"}
          </button>
          {textBeeCheck.message && (
            <span
              role="status"
              aria-live="polite"
              className={`text-xs font-bold ${
                textBeeCheck.valid === true
                  ? "text-emerald-700"
                  : textBeeCheck.valid === false
                    ? "text-red-700"
                    : "text-slate-600"
              }`}
            >
              {textBeeCheck.message}
              {textBeeCheck.deviceIdConfigured === true && " · معرّف الجهاز مُعدّ"}
              {textBeeCheck.deviceIdConfigured === false && " · معرّف الجهاز غير مُعدّ"}
            </span>
          )}
        </div>
      }
    >
      <div className="mx-auto w-full min-w-0 max-w-[1600px] space-y-4 px-3 py-4 sm:space-y-6 sm:px-5 sm:py-6 lg:px-6 xl:px-8">
        {/* شريط التبويبات الثلاثية */}
        <div className="mx-auto flex w-full min-w-0 flex-wrap items-center gap-1 border-t border-slate-100 px-2 sm:gap-2 sm:px-5 lg:px-6 xl:px-8">
          <button
            onClick={() => setActiveTab("operations")}
            className={`flex min-w-0 items-center gap-2 border-b-2 px-2 py-3 text-[11px] leading-5 sm:flex-none sm:px-3 sm:text-xs font-bold transition-colors ${
              activeTab === "operations"
                ? "border-[#0284C7] text-[#0284C7]"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Truck className="w-4 h-4" />
            <span>إدارة الشحنات والعمليات الميدانية</span>
          </button>

          <button
            type="button"
            onClick={() => window.location.assign("/products/manage")}
            className="flex min-w-0 items-center gap-2 rounded-xl bg-[#161616] px-2 py-3 text-[11px] leading-5 sm:flex-none sm:px-3 sm:text-xs font-bold text-white transition hover:bg-[#2c2419]"
          >
            <Store className="size-4" />
            <span>إدارة بوابات المتاجر</span>
          </button>
          <button
            type="button"
            onClick={() => window.location.assign("/admin/merchants")}
            className="flex min-w-0 items-center gap-2 rounded-xl bg-[#161616] px-2 py-3 text-[11px] leading-5 sm:flex-none sm:px-3 sm:text-xs font-bold text-white transition hover:bg-[#2c2419]"
          >
            <Store className="size-4" />
            <span>إدارة سوق التجار</span>
          </button>

          <button
            onClick={() => setActiveTab("finance")}
            className={`flex min-w-0 items-center gap-2 border-b-2 px-2 py-3 text-[11px] leading-5 sm:flex-none sm:px-3 sm:text-xs font-bold transition-colors ${
              activeTab === "finance"
                ? "border-[#0284C7] text-[#0284C7]"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Coins className="w-4 h-4" />
            <span>النظام المالي والمحاسبي الموحد</span>
          </button>

          <button
            onClick={() => setActiveTab("employees")}
            className={`flex min-w-0 items-center gap-2 border-b-2 px-2 py-3 text-[11px] leading-5 sm:flex-none sm:px-3 sm:text-xs font-bold transition-colors ${
              activeTab === "employees"
                ? "border-[#0284C7] text-[#0284C7]"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Users className="w-4 h-4" />
            <span>طاقم العمل والموظفين ({employees.length})</span>
          </button>
        </div>

        {/* شريط الإحصائيات الحية الخماسي */}
        <AdminAlerts />
        <section className="grid grid-cols-1 md:grid-cols-2 gap-3" aria-label="التنبيهات العاجلة">
          <button
            type="button"
            onClick={() => navigateTo("/payments")}
            className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-right hover:bg-amber-100"
          >
            <span>
              <b className="block text-sm text-amber-900">طلبات الدفع المعلقة</b>
              <small className="mt-1 block text-amber-800">
                {pendingPaymentsCount} طلب بانتظار المراجعة من قاعدة البيانات
              </small>
            </span>
            <span className="rounded-xl bg-white px-3 py-2 text-lg font-black text-amber-700">
              {pendingPaymentsCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => navigateTo("/admin-tracking")}
            className="flex items-center justify-between gap-3 rounded-2xl border border-orange-200 bg-orange-50 p-4 text-right hover:bg-orange-100"
          >
            <span>
              <b className="block text-sm text-orange-900">شحنات التخليص الجمركي والفرز المحلي</b>
              <small className="mt-1 block text-orange-800">
                اضغط لفتح لوحة تتبع الشحنات وتحديث مراحلها.
              </small>
            </span>
            <span className="rounded-xl bg-white px-3 py-2 text-lg font-black text-orange-700">
              {orders.filter((o) => o.status === "local_warehouse").length}
            </span>
          </button>
        </section>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <div className="bg-white p-4 rounded-2xl border border-sky-100 shadow-xs">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold">إجمالي الشحنات</span>
              <Package className="w-4 h-4 text-[#0F4C81]" />
            </div>
            <div className="text-2xl font-black text-[#0A2540] font-mono">{totalShipments}</div>
            <div className="text-[11px] text-emerald-600 font-bold mt-1">تحديث لحظي من القاعدة</div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-sky-100 shadow-xs">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold">الترانزيت الدولي</span>
              <Plane className="w-4 h-4 text-[#F97316]" />
            </div>
            <div className="text-2xl font-black text-[#F97316] font-mono">{transitShipments}</div>
            <div className="text-[11px] text-slate-500 mt-1">بالجو والشحن البحري</div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-sky-100 shadow-xs">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold">تم التسليم بنجاح</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-black text-emerald-600 font-mono">
              {deliveredShipments}
            </div>
            <div className="text-[11px] text-emerald-600 font-bold mt-1">تسليم لباب البيت</div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-sky-100 shadow-xs">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold">المبيعات المفوترة</span>
              <DollarSign className="w-4 h-4 text-[#0284C7]" />
            </div>
            <div className="text-2xl font-black text-[#0284C7] font-mono">
              {billedRevenue === null ? "—" : Number(billedRevenue).toLocaleString("en-US")}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">تظهر بعد ربط بيانات الفواتير</div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-sky-100 shadow-xs col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold">صافي أرباح الوساطة</span>
              <TrendingUp className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-black text-emerald-600 font-mono">
              {netProfit === null ? "—" : Number(netProfit).toLocaleString("en-US")}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">تظهر بعد ربط بيانات الفواتير</div>
          </div>
        </div>

        <section className="grid grid-cols-1 xl:grid-cols-3 gap-4" aria-label="التحليل الأسبوعي">
          <div className="xl:col-span-2 rounded-2xl border border-sky-100 bg-white p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-black text-[#0A2540]">حركة المبيعا�� والمشتريات — آخر 7 أيام</h2>
                <p className="mt-1 text-[11px] text-slate-500">
                  عرض توضيحي فقط؛ لا يمثل بيانات فعلية.
                </p>
              </div>
              <span className="rounded-full bg-sky-50 px-3 py-1 text-[10px] font-bold text-sky-700">
                أسبوعي
              </span>
            </div>
            <div className="mt-5 flex h-40 items-end justify-around gap-3 border-b border-slate-100 px-2">
              {[
                { d: "السبت", s: 55, p: 31 },
                { d: "الأحد", s: 72, p: 38 },
                { d: "الاثنين", s: 61, p: 49 },
                { d: "الثلاثاء", s: 39, p: 43 },
                { d: "الأربعاء", s: 28, p: 20 },
                { d: "الخميس", s: 58, p: 91 },
                { d: "الجمعة", s: 34, p: 24 },
              ].map((day) => (
                <div
                  key={day.d}
                  className="flex h-full min-w-7 flex-1 flex-col items-center justify-end gap-2"
                >
                  <div className="flex h-[118px] items-end gap-1">
                    <span
                      className="w-3 rounded-t bg-blue-500"
                      style={{ height: `${day.s}%` }}
                      title="مبيعات توضيحية"
                    />
                    <span
                      className="w-3 rounded-t bg-rose-400"
                      style={{ height: `${day.p}%` }}
                      title="مشتريات توضيحية"
                    />
                  </div>
                  <span className="pb-2 text-[9px] text-slate-500">{day.d}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px]">
              <span className="text-rose-700">
                يوم الذروة المعلن: 501,000 YER • يحتاج مطابقة مع الفواتير الفعلية
              </span>
              <span className="flex gap-3">
                <span className="text-blue-700">■ المبيعات</span>
                <span className="text-rose-600">■ المشتريات</span>
              </span>
            </div>
          </div>
          <div className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm">
            <h2 className="font-black text-[#0A2540]">ملخص سير العمليات</h2>
            <p className="mt-1 text-[11px] text-slate-500">محسوب من الشحنات المحمّلة في الصفحة.</p>
            <div className="mt-5 space-y-4">
              {[
                {
                  label: "طلبات قيد المراجعة",
                  count: orders.filter((o) => ["accepted", "pricing"].includes(o.status)).length,
                  color: "bg-amber-500",
                },
                {
                  label: "طلبات قيد الشراء",
                  count: orders.filter((o) => o.status === "purchased").length,
                  color: "bg-blue-500",
                },
                {
                  label: "شحنات دولية",
                  count: orders.filter((o) => o.status === "international_ship").length,
                  color: "bg-violet-500",
                },
                { label: "تم التسليم", count: deliveredShipments, color: "bg-emerald-500" },
              ].map((x) => (
                <div key={x.label}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span>{x.label}</span>
                    <b>{x.count}</b>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100">
                    <div
                      className={`h-2 rounded-full ${x.color}`}
                      style={{
                        width: `${orders.length ? Math.max(4, Math.min(100, (x.count / orders.length) * 100)) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <a
              href="/payments"
              className="mt-5 block w-full rounded-xl bg-slate-50 px-3 py-2 text-center text-xs font-bold text-[#0F4C81]"
            >
              مراجعة المدفوعات المعلقة ({pendingPaymentsCount})
            </a>
          </div>
        </section>

        {/* مكون بث التنبيهات المباشرة */}
        <AdminNotificationComposer />

        {/* 1. تبويب العمليات والشحنات */}
        {activeTab === "operations" && (
          <div className="space-y-4">
            {/* المحطات اللوجستية الأربع */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3.5 bg-gradient-to-br from-blue-50 to-white border border-blue-100 rounded-2xl">
                <span className="text-[11px] font-bold text-blue-600">المحطة 1</span>
                <h4 className="font-bold text-xs text-[#0A2540] mt-1">المستودعات الخارجية</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">أمريكا، الصين، تركيا</p>
              </div>

              <div className="p-3.5 bg-gradient-to-br from-orange-50 to-white border border-orange-100 rounded-2xl">
                <span className="text-[11px] font-bold text-orange-600">المحطة 2</span>
                <h4 className="font-bold text-xs text-[#0A2540] mt-1">الشحن الدولي</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">رحلا�� ��وية وبحرية مباشرة</p>
              </div>

              <div className="p-3.5 bg-gradient-to-br from-sky-50 to-white border border-sky-100 rounded-2xl">
                <span className="text-[11px] font-bold text-sky-600">المحطة 3</span>
                <h4 className="font-bold text-xs text-[#0A2540] mt-1">مستودعات الفرز</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">صنعاء وعدن والتخليص</p>
              </div>

              <div className="p-3.5 bg-gradient-to-br from-emerald-50 to-white border border-emerald-100 rounded-2xl">
                <span className="text-[11px] font-bold text-emerald-600">المحطة 4</span>
                <h4 className="font-bold text-xs text-[#0A2540] mt-1">التوزيع والتسليم</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">مع المناديب لباب البيت</p>
              </div>
            </div>

            {/* أدوات البحث وفلاتر المتاجر */}
            <div className="flex min-w-0 flex-col items-stretch gap-3 rounded-2xl border border-sky-100 bg-white p-3 shadow-xs sm:p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative w-full min-w-0 lg:w-auto lg:min-w-72 lg:flex-1">
                <label htmlFor="orders-search" className="sr-only">
                  البحث في الطلبات
                </label>
                <input
                  id="orders-search"
                  type="search"
                  aria-label="بحث برقم الشحنة أو اسم العميل أو الهاتف"
                  placeholder="بحث برقم الشحنة، اسم العميل، أو الهاتف..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-4 pr-10 text-xs font-bold outline-none transition focus:border-[#0284C7] focus:bg-white focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
                />
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400"
                />
              </div>

              <div
                role="group"
                aria-label="تصفية الطلبات حسب المتجر"
                className="grid w-full min-w-0 grid-cols-2 gap-2 min-[390px]:grid-cols-3 lg:flex lg:w-auto lg:flex-wrap lg:justify-end"
              >
                {["ALL", "SHEIN", "Amazon", "AliExpress", "Trendyol", "iHerb", "TEMU"].map(
                  (store) => (
                    <button
                      key={store}
                      type="button"
                      onClick={() => setSelectedStore(store)}
                      aria-pressed={selectedStore === store}
                      className={`flex min-h-10 min-w-0 items-center justify-center rounded-xl px-2 py-2 text-center text-[11px] font-bold leading-tight transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 px-1.5 sm:px-3 sm:text-xs ${
                        selectedStore === store
                          ? "bg-[#0F4C81] text-white shadow-xs"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      <span className="break-words">
                        {store === "ALL"
                          ? "جميع المتاجر"
                          : store === "iHerb"
                            ? "آي هيرب iHerb"
                            : store === "SHEIN"
                              ? "شي إن SHEIN"
                              : store === "Amazon"
                                ? "أمازون Amazon"
                                : store === "AliExpress"
                                  ? "علي إكسبريس"
                                  : store}
                      </span>
                    </button>
                  ),
                )}
              </div>
              <p
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className="w-full min-w-0 break-words text-xs font-bold text-slate-600 lg:basis-full"
              >
                عدد الطلبات المطابقة:{" "}
                <span className="text-[#0F4C81]">{filteredOrders.length}</span>
                {searchQuery.trim() || selectedStore !== "ALL" ? " وفق البحث والفلاتر الحالية" : ""}
              </p>
            </div>

            {statusNotice && (
              <div
                role={statusNotice.type === "error" ? "alert" : "status"}
                aria-live={statusNotice.type === "error" ? "assertive" : "polite"}
                className={`flex min-w-0 items-start gap-2 rounded-xl border px-3 py-3 text-xs font-bold sm:px-4 ${statusNotice.type === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : statusNotice.type === "warning" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-red-200 bg-red-50 text-red-800"}`}
              >
                <span className="min-w-0 flex-1 break-words">{statusNotice.message}</span>
                <button
                  type="button"
                  onClick={() => setStatusNotice(null)}
                  aria-label="إغلاق رسالة تحديث الحالة"
                  className="shrink-0 rounded-md px-2 py-1 hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                >
                  إغلاق
                </button>
              </div>
            )}

            {/* بطاقات الطلبات للجوال: محتوى قابل للالتفاف بلا تمرير أفقي */}
            <section
              className="min-w-0 space-y-3 2xl:hidden"
              aria-label="قائمة الشحنات للشاشات الصغيرة والمتوسطة"
            >
              <div className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-sky-100 bg-white px-3 py-3 sm:px-4">
                <h2 className="min-w-0 font-black text-sm text-[#0A2540]">الطلبات والشحنات</h2>
                <span className="shrink-0 rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-[#0F4C81]">
                  {filteredOrders.length} نتيجة
                </span>
              </div>
              {filteredOrders.length === 0 ? (
                <div className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500">
                  لا توجد شحنات مطابقة.
                </div>
              ) : (
                filteredOrders.map((order) => (
                  <article
                    key={order.id}
                    className="w-full min-w-0 overflow-hidden rounded-2xl border border-sky-100 bg-white p-3 shadow-sm transition-shadow focus-within:border-sky-400 focus-within:ring-2 focus-within:ring-sky-400 focus-within:ring-offset-2 sm:p-4"
                  >
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                      <div className="min-w-0 flex-1">
                        <p className="break-all font-mono text-sm font-black text-[#0F4C81]">
                          {order.orderNumber}
                        </p>
                        <span className="mt-1 inline-flex max-w-full break-words rounded-md bg-orange-50 px-2 py-0.5 text-[10px] font-black text-orange-700">
                          {order.storeName}
                        </span>
                      </div>
                      <span className="max-w-full shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">
                        {STATUS_MAP_TO_ARABIC[order.status]}
                      </span>
                    </div>

                    <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                      <div className="min-w-0 rounded-xl bg-slate-50 p-3">
                        <p className="text-[10px] font-bold text-slate-400">العميل</p>
                        <p className="mt-1 break-words font-bold text-[#0A2540]">
                          {order.customerName || "—"}
                        </p>
                        <p dir="ltr" className="mt-1 break-all text-right font-mono text-slate-500">
                          {order.customerPhone || "—"}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-xl bg-slate-50 p-3">
                        <p className="text-[10px] font-bold text-slate-400">المنتج والمدينة</p>
                        <p className="mt-1 break-words font-bold text-[#0A2540]">
                          {order.productTitle || "—"}
                        </p>
                        <p className="mt-1 break-words text-slate-500">
                          {order.customerCity || "صنعاء"}
                        </p>
                      </div>
                      {order.intlTrackingNumber && (
                        <div className="min-w-0 rounded-xl bg-sky-50 p-3 sm:col-span-2">
                          <p className="text-[10px] font-bold text-slate-400">رقم التتبع الدولي</p>
                          <p
                            dir="ltr"
                            className="mt-1 break-all text-right font-mono font-bold text-[#0F4C81]"
                          >
                            {order.intlTrackingNumber}
                          </p>
                        </div>
                      )}
                    </div>

                    <label className="mt-3 block min-w-0 text-[11px] font-bold text-slate-500">
                      تحديث المرحلة
                      <select
                        aria-label={`تحديث مرحلة الطلب ${order.orderNumber}`}
                        aria-busy={updatingOrderIds.has(order.id)}
                        disabled={updatingOrderIds.has(order.id)}
                        value={order.status}
                        onChange={(e) =>
                          handleStatusChange(order.id, e.target.value as OrderStatus)
                        }
                        className="mt-1 min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-[#0A2540] outline-none transition focus:border-[#0284C7] focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
                      >
                        {ORDER_STATUS_STEPS.map((step, i) => (
                          <option key={step.key} value={step.key}>
                            {i + 1}. {step.label}
                          </option>
                        ))}
                        <option value="cancelled">إلغاء الطلب</option>
                      </select>
                    </label>

                    <div className="mt-3 grid min-w-0 grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => sendWhatsAppNotification(order)}
                        className="flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl bg-emerald-50 px-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
                        aria-label="رسالة واتساب"
                      >
                        <MessageCircle className="size-4 shrink-0" />
                        <span>واتساب</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyTrackingCode(order)}
                        className="flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl bg-amber-50 px-2 text-xs font-bold text-amber-700 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2"
                        aria-label="نسخ رقم التتبع"
                      >
                        <Copy className="size-4 shrink-0" />
                        <span>نسخ التتبع</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrintingOrder(order)}
                        className="flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl bg-blue-50 px-2 text-xs font-bold text-blue-700 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                        aria-label="طباعة السند"
                      >
                        <Printer className="size-4 shrink-0" />
                        <span>طباعة السند</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteOrder(order.id, order.orderNumber)}
                        className="flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl bg-red-50 px-2 text-xs font-bold text-red-600 hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2"
                        aria-label="حذف الشحنة"
                      >
                        <Trash2 className="size-4 shrink-0" />
                        <span>حذف</span>
                      </button>
                    </div>
                  </article>
                ))
              )}
            </section>

            {/* جدول الشحنات للشاشات المتوسطة والكبيرة */}
            <div
              id="orders-table"
              className="hidden min-w-0 rounded-2xl border border-sky-100 bg-white shadow-xs 2xl:block"
            >
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h2 className="font-black text-sm text-[#0A2540]">الطلب��ت والشحنات</h2>
                <span className="text-xs text-slate-500">{filteredOrders.length} نتيجة</span>
              </div>
              <div className="w-full min-w-0 overflow-hidden">
                <table className="w-full table-fixed text-right text-xs">
                  <thead className="bg-[#F0F7FF] text-[#0F4C81] border-b border-sky-100">
                    <tr>
                      <th className="w-[16%] break-words px-2 py-3 font-black sm:px-3">
                        الشحنة / المتجر
                      </th>
                      <th className="w-[18%] break-words px-2 py-3 font-black sm:px-3">
                        العميل والهاتف
                      </th>
                      <th className="w-[22%] break-words px-2 py-3 font-black sm:px-3">
                        المنتج والتفاصيل
                      </th>
                      <th className="w-[24%] break-words px-2 py-3 font-black sm:px-3">
                        المرحلة الحالية
                      </th>
                      <th className="w-[20%] break-words px-1 py-3 text-center font-black sm:px-2">
                        إجراء فوري
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOrders.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-12 text-center text-slate-400">
                          لا توجد شحنات مطابقة للبحث أو الفلتر المختار
                        </td>
                      </tr>
                    ) : (
                      filteredOrders.map((order) => (
                        <tr key={order.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="break-words px-2 py-3 sm:px-3">
                            <div className="break-all font-mono font-bold text-[#0F4C81]">
                              {order.orderNumber}
                            </div>
                            <span className="inline-block mt-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-orange-100 text-[#EA580C]">
                              {order.storeName}
                            </span>
                          </td>

                          <td className="break-words px-2 py-3 sm:px-3">
                            <div className="break-words font-bold text-[#0A2540]">
                              {order.customerName}
                            </div>
                            <div
                              dir="ltr"
                              className="mt-0.5 break-all text-right font-mono text-[11px] text-slate-500"
                            >
                              {order.customerPhone}
                            </div>
                          </td>

                          <td className="max-w-0 break-words px-2 py-3 sm:px-3">
                            <div className="break-words font-bold text-slate-700">
                              {order.productTitle}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {order.customerCity || "صنعاء"}
                            </div>
                          </td>

                          <td className="min-w-0 break-words px-2 py-3 sm:px-3">
                            <select
                              aria-label={`تحديث مرحلة الطلب ${order.orderNumber}`}
                              aria-busy={updatingOrderIds.has(order.id)}
                              disabled={updatingOrderIds.has(order.id)}
                              value={order.status}
                              onChange={(e) =>
                                handleStatusChange(order.id, e.target.value as OrderStatus)
                              }
                              className="w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50 px-1.5 py-2 text-[10px] font-bold text-[#0A2540] sm:px-2 sm:text-xs outline-none transition focus:border-[#0284C7] focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
                            >
                              {ORDER_STATUS_STEPS.map((step, i) => (
                                <option key={step.key} value={step.key}>
                                  {i + 1}. {step.label}
                                </option>
                              ))}
                              <option value="cancelled">إلغاء الطلب</option>
                            </select>
                          </td>

                          <td className="px-1 py-3 text-center sm:px-2">
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              <button
                                onClick={() => sendWhatsAppNotification(order)}
                                className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600 hover:bg-emerald-100 transition cursor-pointer"
                                aria-label="رسالة واتساب للعميل"
                                title="إرسال واتساب للعميل"
                              >
                                <MessageCircle className="w-4 h-4" />
                              </button>

                              <button
                                onClick={() => copyTrackingCode(order)}
                                className="p-2.5 rounded-xl bg-amber-50 text-amber-700 hover:bg-amber-100 transition cursor-pointer"
                                aria-label="نسخ رقم التتبع"
                                title="نسخ رقم التتبع"
                              >
                                <Copy className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setPrintingOrder(order)}
                                className="p-2.5 rounded-xl bg-blue-50 text-blue-600 hover:bg-blue-100 transition cursor-pointer"
                                aria-label="طباعة السند"
                                title="طباعة سند قبض رسمي"
                              >
                                <Printer className="w-4 h-4" />
                              </button>

                              <button
                                onClick={() => handleDeleteOrder(order.id, order.orderNumber)}
                                className="p-2.5 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 transition cursor-pointer"
                                aria-label="حذف الشحنة"
                                title="حذف الشحنة"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 2. تبويب النظام المالي والمحاسبي */}
        {activeTab === "finance" && (
          <div className="space-y-6">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800">
              الأرصدة محسوبة تلقائياً من سندات القبض والصرف المحفوظة بالقاعدة (القبض − الصرف) وتتحدث
              لحظياً.
            </div>
            {vouchersError && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-800"
              >
                {vouchersError}
              </p>
            )}
            {voucherNotice?.type === "success" && (
              <p
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800"
              >
                {voucherNotice.message}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {funds.length === 0 ? (
                <p className="col-span-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-500">
                  لا توجد محافظ مسجّلة في جدول المحافظ بعد.
                </p>
              ) : funds.map((fund) => {
                const balances = fundBalances[fund.id] ?? {};
                const entries = Object.entries(balances).filter(([, v]) => v !== 0);
                return (
                  <div
                    key={fund.id}
                    className="bg-white p-5 rounded-2xl border border-sky-100 shadow-xs"
                  >
                    <span className="text-xs font-bold text-slate-500">{fund.name}</span>
                    <div className="mt-2 space-y-1">
                      {entries.length === 0 ? (
                        <div className="text-xl font-black font-mono text-[#0F4C81]">0 YER</div>
                      ) : (
                        entries.map(([currency, value]) => (
                          <div
                            key={currency}
                            className={`text-xl font-black font-mono ${value < 0 ? "text-red-600" : "text-[#0F4C81]"}`}
                            dir="ltr"
                          >
                            {value.toLocaleString("en-US")} {currency}
                          </div>
                        ))
                      )}
                    </div>
                    <div className="text-[10px] text-emerald-700 mt-2">من سندات القاعدة</div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => openVoucherModal("receipt")}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#0F4C81] to-[#0284C7] text-white font-bold text-xs shadow-sm hover:brightness-105 cursor-pointer"
              >
                + تسجيل سند قبض جديد
              </button>

              <button
                type="button"
                onClick={() => openVoucherModal("payment")}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs cursor-pointer"
              >
                - تسجيل سند صرف مصاريف
              </button>

              <button
                type="button"
                onClick={() => setIsAccountsTreeOpen(true)}
                className="px-4 py-2.5 rounded-xl border border-sky-200 bg-white text-[#0F4C81] font-bold text-xs hover:bg-sky-50 cursor-pointer"
              >
                عرض شجرة الحسابات والدليل
              </button>

              <button
                type="button"
                onClick={() => navigateTo("/payments")}
                className="px-4 py-2.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 font-bold text-xs hover:bg-amber-100 cursor-pointer"
              >
                مراجعة طلبات الدفع ({pendingPaymentsCount})
              </button>
            </div>

            <section
              className="rounded-2xl border border-sky-100 bg-white shadow-xs"
              aria-label="آخر السندات"
            >
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h3 className="text-sm font-black text-[#0A2540]">آخر السندات المالية</h3>
                <span className="text-xs text-slate-500">{vouchers.length} سند</span>
              </div>
              {vouchers.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">
                  لا توجد سندات بعد. سجّل أول سند قبض أو صرف من الأزرار أعلاه.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {vouchers.slice(0, 15).map((voucher) => (
                    <li
                      key={voucher.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#0A2540]">
                          {voucher.voucher_type === "receipt" ? "سند قبض" : "سند صرف"} •{" "}
                          {voucher.fund_name ?? "بدون صندوق"}
                          {voucher.source === "auto" ? " • تلقائي" : ""}
                          {voucher.voucher_number ? ` • #${voucher.voucher_number}` : ""}
                        </p>
                        <p className="mt-0.5 text-slate-500">
                          {voucher.description || "بدون وصف"} •{" "}
                          {new Date(voucher.created_at).toLocaleString("en-US")}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          dir="ltr"
                          className={`font-mono text-sm font-black ${voucher.voucher_type === "receipt" ? "text-emerald-600" : "text-red-600"}`}
                        >
                          {voucher.voucher_type === "receipt" ? "+" : "−"}
                          {Number(voucher.amount).toLocaleString("en-US")} {voucher.currency}
                        </span>
                        <button
                          type="button"
                          onClick={() => void deleteVoucher(voucher)}
                          disabled={deletingVoucherId === voucher.id}
                          aria-label="حذف السند"
                          className="rounded-lg bg-red-50 p-2 text-red-600 hover:bg-red-100 disabled:opacity-50"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {/* 3. تبويب طاقم العمل والمو��فين */}
        {activeTab === "employees" && (
          <div className="space-y-4">
            <div
              role="note"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900"
            >
              <span>
                هذه بطاقات تواصل سريعة. حسابات الموظفين الفعلية وصلاحياتهم تُدار من صفحة إدارة
                الموظفين.
              </span>
              <button
                type="button"
                onClick={() => navigateTo("/employees")}
                className="rounded-xl bg-[#0F4C81] px-3 py-2 text-xs font-bold text-white"
              >
                فتح إدارة الموظفين والصلاحيات
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {employees.map((emp) => (
                <div
                  key={emp.id}
                  className="bg-white p-5 rounded-2xl border border-sky-100 shadow-xs space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-slate-400"></span>
                      <span className="text-xs font-bold text-slate-600">بيانات محلية نموذجية</span>
                    </div>
                    <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
                      {emp.department}
                    </span>
                  </div>

                  <div>
                    <h4 className="font-bold text-sm text-[#0A2540]">{emp.name}</h4>
                    <p className="text-xs text-slate-500 mt-0.5">{emp.role}</p>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-mono text-slate-600">
                    <span>{emp.phone}</span>
                    <div className="flex gap-2">
                      <a
                        href={`https://wa.me/967${emp.phone}`}
                        target="_blank"
                        rel="noreferrer"
                        className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </a>
                      <a
                        href={`tel:${emp.phone}`}
                        className="p-1.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100"
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 2. شجرة الحسابات والدليل المحاسبي */}
      {isAccountsTreeOpen && <AccountsTreeModal onClose={() => setIsAccountsTreeOpen(false)} />}

      {/* 3. نافذة الفحص السريع */}
      {isQuickScanOpen && (
        <QuickScanModal orders={orders} onClose={() => setIsQuickScanOpen(false)} />
      )}

      {/* 4. نافذة إضافة شحنة جديدة وحفظها بالقاعدة */}
      {isAddModalOpen && (
        <AddShipmentModal
          onCreate={handleCreateShipment}
          onClose={() => setIsAddModalOpen(false)}
        />
      )}

      {/* 5. طباعة السند الرسمي مع الباركود */}
      {printingOrder && (
        <PrintReceiptModal order={printingOrder} onClose={() => setPrintingOrder(null)} />
      )}

      {isPosOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pos-title"
        >
          <section className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl" dir="rtl">
            <div className="mb-5 flex items-center justify-between">
              <h2 id="pos-title" className="text-lg font-black text-[#0A2540]">
                كاشير POS سريع
              </h2>
              <button
                type="button"
                onClick={() => setIsPosOpen(false)}
                className="rounded-xl bg-slate-100 p-2"
                aria-label="إغلاق"
              >
                <X className="size-4" />
              </button>
            </div>
            <p className="mb-4 rounded-xl bg-sky-50 p-3 text-xs text-sky-900">
              عند الطباعة يُسجَّل المبلغ تلقائياً كسند قبض في الصندوق النقدي بالريال اليمني.
            </p>
            <div className="space-y-3">
              <label className="block text-xs font-bold">
                اسم الصنف
                <input
                  value={posItemName}
                  onChange={(e) => setPosItemName(e.target.value)}
                  className="mt-1 w-full rounded-xl border p-3"
                  placeholder="مثال: رسوم شحن"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-bold">
                  الكمية
                  <input
                    type="number"
                    min="1"
                    value={posQuantity}
                    onChange={(e) => setPosQuantity(e.target.value)}
                    className="mt-1 w-full rounded-xl border p-3"
                  />
                </label>
                <label className="block text-xs font-bold">
                  سعر الوحدة (YER)
                  <input
                    type="number"
                    min="0"
                    value={posUnitPrice}
                    onChange={(e) => setPosUnitPrice(e.target.value)}
                    className="mt-1 w-full rounded-xl border p-3"
                  />
                </label>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 text-sm font-black">
                الإجمالي:{" "}
                {(
                  Math.max(1, Number(posQuantity) || 1) * Math.max(0, Number(posUnitPrice) || 0)
                ).toLocaleString("en-US")}{" "}
                YER
              </div>
              {posNotice && <p className="text-xs font-bold text-sky-700">{posNotice}</p>}
              <button
                type="button"
                onClick={printPosReceipt}
                className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-black text-white"
              >
                طباعة الإيصال
              </button>
            </div>
          </section>
        </div>
      )}

      {/* 6. نافذة تسجيل سند قبض / صرف فوري */}
      {isVoucherModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white border border-sky-200 rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl text-right text-[#0A2540] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-black">
                {voucherType === "receipt" ? "سند قبض مالي (إيداع)" : "سند صرف مالي (مصاريف)"}
              </h3>
              <button
                onClick={() => setIsVoucherModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">المبلغ:</label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={voucherAmount}
                  onChange={(e) => setVoucherAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm outline-none focus:border-[#0284C7]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">العملة:</label>
                  <select
                    value={voucherCurrency}
                    onChange={(e) => setVoucherCurrency(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold outline-none"
                  >
                    <option value="SAR">ريال سعودي (SAR)</option>
                    <option value="YER">ريال يمني (YER)</option>
                    <option value="USD">دولار أمريكي ($)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-600 mb-1">الصندوق / البنك:</label>
                  <select
                    value={voucherFund}
                    onChange={(e) => {
                      const nextFundId = e.target.value;
                      setVoucherFund(nextFundId);
                      const selectedFund = funds.find((fund) => fund.id === nextFundId);
                      if (selectedFund?.currency) {
                        setVoucherCurrency(normalizeCurrency(selectedFund.currency));
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold outline-none"
                  >
                    {funds.length === 0 && <option value="">لا توجد محافظ</option>}
                    {funds.map((fund) => (
                      <option key={fund.id} value={fund.id}>
                        {fund.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">المستفيد / العميل:</label>
                <input
                  type="text"
                  placeholder="اسم الشخص أو المورد..."
                  value={voucherParty}
                  onChange={(e) => setVoucherParty(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 outline-none focus:border-[#0284C7]"
                />
              </div>
            </div>

            {voucherNotice?.type === "error" && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-800"
              >
                {voucherNotice.message}
              </p>
            )}

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsVoucherModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => void saveVoucher()}
                disabled={voucherSaving}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#0F4C81] to-[#0284C7] text-white font-bold text-xs cursor-pointer shadow-sm disabled:opacity-60"
              >
                {voucherSaving ? "جارٍ الحفظ…" : "حفظ وترحيل"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminDashboardShell>
  );
}
