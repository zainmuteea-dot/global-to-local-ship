import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, CheckCheck, X, ExternalLink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export interface CustomerNotificationItem {
  id: string;
  user_id: string | null;
  title: string;
  body: string | null;
  message?: string | null;
  type?: string | null;
  kind?: string | null;
  href?: string | null;
  created_at: string;
}

export interface CustomerNotificationBellProps {
  variant?: "storefront" | "marketplace" | "default";
  className?: string;
}

function playNotificationChime() {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.15); // A5

    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // Audio autoplay or permissions policy may safely ignore
  }
}

function formatRelativeTime(dateString: string): string {
  try {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);

    if (diffMin < 1) return "الآن";
    if (diffMin < 60) return `منذ ${diffMin} د`;
    if (diffHour < 24) return `منذ ${diffHour} س`;
    if (diffDay < 7) return `منذ ${diffDay} ي`;
    return date.toLocaleDateString("ar-YE", { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

export function CustomerNotificationBell({
  variant = "storefront",
  className = "",
}: CustomerNotificationBellProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<CustomerNotificationItem[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [toastAlert, setToastAlert] = useState<CustomerNotificationItem | null>(null);
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | "unsupported">(
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported",
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const toastTimeoutRef = useRef<number | null>(null);

  // Close when clicking outside or pressing Escape
  useEffect(() => {
    if (!isOpen) return;

    function handlePointerDown(e: MouseEvent | TouchEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  // Load user, notifications, and subscribe to realtime
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    async function init() {
      if (!supabase?.auth?.getSession) {
        if (active) setLoading(false);
        return;
      }
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!active) return;

        const authUser = session?.user ?? null;
        setUserId(authUser?.id ?? null);

        if (!authUser) {
          setLoading(false);
          return;
        }

        const [notifsRes, readsRes] = await Promise.all([
          supabase
            .from("notifications")
            .select("id, user_id, title, message, body, type, kind, href, created_at")
            .or(`user_id.is.null,user_id.eq.${authUser.id}`)
            .neq("type", "new_payment_submitted")
            .order("created_at", { ascending: false })
            .limit(30),
          supabase
            .from("notification_reads")
            .select("notification_id")
            .eq("user_id", authUser.id),
        ]);

        if (!active) return;

        if (notifsRes.data) {
          setNotifications(notifsRes.data as CustomerNotificationItem[]);
        }
        if (readsRes.data) {
          setReadIds(new Set(readsRes.data.map((r: { notification_id: string }) => r.notification_id)));
        }

        // Setup realtime subscription
        if (typeof supabase?.channel === "function") {
          channel = supabase
            .channel(`customer-bell-notifs-${authUser.id}`)
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "notifications" },
            (payload) => {
              const newNotif = payload.new as CustomerNotificationItem;
              if (newNotif.user_id && newNotif.user_id !== authUser.id) return;
              if (newNotif.type === "new_payment_submitted") return;

              // Play gentle chime
              playNotificationChime();

              // Trigger vibration if available
              if (typeof navigator !== "undefined" && "vibrate" in navigator) {
                try {
                  navigator.vibrate([120, 60, 120]);
                } catch {}
              }

              // Fire native browser notification if granted
              if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
                try {
                  new Notification(newNotif.title || "السوق الشامل", {
                    body: (newNotif.message || newNotif.body || "وصلك إشعار جديد بخصوص طلبك").slice(0, 120),
                    icon: "/al-shamel-logo.jpeg",
                  });
                } catch {}
              }

              // Show on-screen toast popup
              setToastAlert(newNotif);
              if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
              toastTimeoutRef.current = window.setTimeout(() => {
                setToastAlert(null);
              }, 6000);

              // Add to state
              setNotifications((prev) => [newNotif, ...prev.filter((item) => item.id !== newNotif.id)].slice(0, 30));
            },
          )
          .subscribe();
        }
      } catch (err) {
        console.warn("Could not load notifications:", err);
      } finally {
        if (active) setLoading(false);
      }
    }

    void init();

    const authListener = supabase?.auth?.onAuthStateChange?.((_event, session) => {
      if (!active) return;
      setUserId(session?.user?.id ?? null);
      if (session?.user?.id) {
        void init();
      } else {
        setNotifications([]);
        setReadIds(new Set());
      }
    });

    return () => {
      active = false;
      authListener?.data?.subscription?.unsubscribe?.();
      if (channel && typeof supabase?.removeChannel === "function") {
        void supabase.removeChannel(channel);
      }
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    };
  }, []);

  const unreadCount = userId
    ? notifications.filter((n) => !readIds.has(n.id)).length
    : 0;

  const handleMarkAllAsRead = useCallback(async () => {
    if (!userId) return;
    const unread = notifications.filter((n) => !readIds.has(n.id));
    if (unread.length === 0) return;

    try {
      const { error } = await supabase.from("notification_reads").upsert(
        unread.map((n) => ({ notification_id: n.id, user_id: userId })),
        { onConflict: "notification_id,user_id" },
      );
      if (error) throw error;

      setReadIds((current) => {
        const next = new Set(current);
        unread.forEach((n) => next.add(n.id));
        return next;
      });
    } catch (err) {
      console.warn("Could not mark all notifications as read:", err);
    }
  }, [notifications, readIds, userId]);

  useEffect(() => {
    if (isOpen && !loading) {
      void handleMarkAllAsRead();
    }
  }, [handleMarkAllAsRead, isOpen, loading]);

  const handleMarkSingleAsRead = async (notifId: string) => {
    if (!userId || readIds.has(notifId)) return;
    try {
      await supabase
        .from("notification_reads")
        .upsert({ notification_id: notifId, user_id: userId }, { onConflict: "notification_id,user_id" });
      setReadIds((current) => new Set(current).add(notifId));
    } catch (err) {
      console.warn("Could not mark notification as read:", err);
    }
  };

  const requestBrowserPermission = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    try {
      const permission = await Notification.requestPermission();
      setBrowserPermission(permission);
    } catch {}
  };

  return (
    <div className={`relative inline-block ${className}`} ref={containerRef} dir="rtl">
      {/* Toast Alert Banner for incoming notification */}
      {toastAlert && (
        <div
          role="alert"
          onClick={() => {
            setIsOpen(true);
            setToastAlert(null);
          }}
          className="fixed top-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-96 z-[100] bg-gradient-to-r from-[#0B3A66] to-[#124F83] text-white p-3.5 rounded-2xl shadow-2xl border border-amber-300/40 flex items-start justify-between gap-3 cursor-pointer animate-in fade-in slide-in-from-top-4 duration-300"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="p-1.5 bg-amber-400/20 text-amber-300 rounded-xl flex-none mt-0.5">
              <Bell className="size-4 animate-bounce" />
            </span>
            <div className="min-w-0">
              <p className="font-black text-xs text-amber-300 truncate">{toastAlert.title}</p>
              <p className="text-[11px] text-white/90 line-clamp-2 mt-0.5 leading-relaxed">
                {toastAlert.message || toastAlert.body || "وصلك تحديث جديد."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setToastAlert(null);
            }}
            className="text-white/60 hover:text-white p-1 rounded-lg"
            aria-label="إغلاق التنبيه"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Bell Trigger Button based on Variant */}
      {variant === "marketplace" ? (
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="mkt-bell relative"
          aria-label={`الإشعارات، ${unreadCount} غير مقروءة`}
          title="الإشعارات"
        >
          <Bell className="size-5" />
          {unreadCount > 0 && <i className="mkt-bell-n">{unreadCount}</i>}
        </button>
      ) : variant === "storefront" ? (
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="pr-bell-link relative"
          aria-label={`الإشعارات، ${unreadCount} غير مقروءة`}
          title="الإشعارات والتحديثات"
        >
          <Bell className="size-4 text-[#F58220]" />
          <span>الإشعارات</span>
          {unreadCount > 0 && <span className="pr-bell-badge">{unreadCount}</span>}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="relative grid size-11 place-items-center rounded-2xl bg-white/[0.09] text-sky-300 ring-1 ring-sky-400/40 shadow-xs hover:bg-white/15 transition active:scale-95 cursor-pointer"
          aria-label={`الإشعارات، ${unreadCount} غير مقروءة`}
          title="مراجعة الإشعارات"
        >
          <Bell className="size-5" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 size-5 bg-[#FF6A00] text-white text-[10px] font-black rounded-full grid place-items-center ring-2 ring-[#0A1E3C] animate-bounce">
              {unreadCount}
            </span>
          )}
        </button>
      )}

      {/* Notifications Dropdown Window */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="قائمة الإشعارات"
          className="absolute left-0 mt-3 w-[calc(100vw-2rem)] max-w-80 sm:max-w-96 rounded-2xl bg-white text-slate-800 shadow-2xl border border-slate-200/90 p-4 text-right z-[70] animate-in fade-in slide-in-from-top-2 duration-200"
          style={{ minWidth: "280px" }}
        >
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-orange-50 text-[#F58220]">
                <Bell className="size-4" />
              </span>
              <span className="font-black text-sm text-[#0B3A66]">إشعاراتي</span>
              {unreadCount > 0 && (
                <span className="bg-[#F58220] text-white text-[10px] font-black px-2 py-0.5 rounded-full">
                  {unreadCount} جديد
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllAsRead}
                  className="text-[11px] text-[#F58220] hover:text-[#d36709] font-bold flex items-center gap-1 transition"
                >
                  <CheckCheck className="size-3.5" />
                  <span>تحديد كمقروء</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-md"
                aria-label="إغلاق"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {/* Browser Notification Banner Prompt */}
          {browserPermission === "default" && (
            <div className="my-2 p-2.5 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-sky-800">تفعيل إشعارات المتصفح للطلبات اللحظية</span>
              <button
                type="button"
                onClick={requestBrowserPermission}
                className="px-2.5 py-1 text-[11px] font-black rounded-lg bg-[#0B3A66] text-white hover:bg-[#082b4c] transition flex-none"
              >
                تفعيل
              </button>
            </div>
          )}

          {/* Body Content */}
          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto my-2 pr-1">
            {loading ? (
              <p className="py-8 text-center text-xs font-bold text-slate-400">جارٍ تحميل الإشعارات...</p>
            ) : !userId ? (
              <div className="py-6 px-2 text-center">
                <p className="text-xs font-bold text-slate-600">سجّل الدخول لعرض إشعارات حسابك وتتبع طلباتك لحظة بلحظة.</p>
                <Link
                  to="/login"
                  onClick={() => setIsOpen(false)}
                  className="mt-3 inline-block px-4 py-2 text-xs font-black rounded-xl bg-[#0B3A66] text-white hover:bg-[#082b4c] transition"
                >
                  تسجيل الدخول
                </Link>
              </div>
            ) : notifications.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-xs font-bold text-slate-400">لا توجد إشعارات جديدة حالياً.</p>
                <p className="text-[11px] text-slate-400/80 mt-1">ستصلك إشعارات فورية عند قبول أو تجهيز طلباتك.</p>
              </div>
            ) : (
              notifications.map((notif) => {
                const isRead = readIds.has(notif.id);
                const content = (notif.message || notif.body || "").trim();
                
                return (
                  <div
                    key={notif.id}
                    onClick={() => void handleMarkSingleAsRead(notif.id)}
                    className={`py-2.5 px-2 rounded-xl transition cursor-pointer ${
                      isRead ? "opacity-75 hover:bg-slate-50" : "bg-orange-50/60 hover:bg-orange-50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {!isRead && <span className="size-2 rounded-full bg-[#F58220] flex-none" />}
                        <span className="font-black text-xs text-slate-800 truncate">{notif.title}</span>
                      </div>
                      <span className="text-[10px] text-slate-400 font-medium flex-none">
                        {formatRelativeTime(notif.created_at)}
                      </span>
                    </div>

                    {content && (
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600 line-clamp-3">
                        {content}
                      </p>
                    )}

                    {notif.href && (
                      <div className="mt-1.5 flex justify-end">
                        <Link
                          to={notif.href as any}
                          onClick={() => {
                            void handleMarkSingleAsRead(notif.id);
                            setIsOpen(false);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0B3A66] hover:text-[#F58220]"
                        >
                          <span>عرض التفاصيل</span>
                          <ExternalLink className="size-3" />
                        </Link>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          {userId && (
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
              <Link
                to="/notifications"
                onClick={() => setIsOpen(false)}
                className="text-[11px] font-bold text-[#0B3A66] hover:text-[#F58220] transition"
              >
                عرض كل الإشعارات ←
              </Link>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-[11px] font-bold text-slate-400 hover:text-slate-600"
              >
                إغلاق
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
