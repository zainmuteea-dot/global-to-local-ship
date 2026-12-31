import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import useSWR, { mutate as mutateCache } from "swr";
import { ArrowRight, CheckCircle2, Clock, RefreshCw, Search, Star } from "lucide-react";
import { AdminRouteGuard } from "@/components/admin/AdminRouteGuard";
import {
  ReviewModerationCard,
  type ReviewModerationAction,
} from "@/components/admin/ReviewModerationCard";
import {
  ADMIN_REVIEWS_KEY,
  PUBLISHED_REVIEWS_KEY,
  deleteCustomerReview,
  loadReviewsForModeration,
  setCustomerReviewPublished,
  type CustomerReview,
} from "@/lib/customer-reviews";

export const Route = createFileRoute("/admin/reviews")({
  head: () => ({
    meta: [
      { title: "مراجعة التقييمات | السوق الشامل" },
      {
        name: "description",
        content: "اعتماد تقييمات العملاء أو إلغاء نشرها أو حذفها قبل ظهورها في الصفحة الرئيسية.",
      },
    ],
  }),
  component: AdminReviewsRoute,
});

function AdminReviewsRoute() {
  return (
    <AdminRouteGuard allowStaff redirectTo="/admin/reviews">
      <AdminReviewsPage />
    </AdminRouteGuard>
  );
}

type ReviewFilter = "pending" | "published" | "all";

const FILTERS: { key: ReviewFilter; label: string }[] = [
  { key: "pending", label: "بانتظار المراجعة" },
  { key: "published", label: "المنشورة" },
  { key: "all", label: "الكل" },
];

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function AdminReviewsPage() {
  const {
    data: reviews,
    error: loadError,
    isLoading,
    isValidating,
    mutate: mutateReviews,
  } = useSWR(ADMIN_REVIEWS_KEY, loadReviewsForModeration, {
    revalidateOnFocus: true,
    dedupingInterval: 10_000,
  });

  const [filter, setFilter] = useState<ReviewFilter>("pending");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<{ id: string; action: ReviewModerationAction } | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const allReviews = useMemo(() => reviews ?? [], [reviews]);

  const counts = useMemo(() => {
    const published = allReviews.filter((review) => review.is_published).length;
    return { pending: allReviews.length - published, published, total: allReviews.length };
  }, [allReviews]);

  const averageRating = useMemo(() => {
    if (allReviews.length === 0) return null;
    const total = allReviews.reduce((sum, review) => sum + review.rating, 0);
    return (total / allReviews.length).toFixed(1);
  }, [allReviews]);

  const visibleReviews = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allReviews.filter((review) => {
      if (filter === "pending" && review.is_published) return false;
      if (filter === "published" && !review.is_published) return false;
      if (!term) return true;
      return [review.display_name, review.city ?? "", review.quote].some((field) =>
        field.toLowerCase().includes(term),
      );
    });
  }, [allReviews, filter, search]);

  const countFor = (key: ReviewFilter) =>
    key === "pending" ? counts.pending : key === "published" ? counts.published : counts.total;

  const refreshPublicList = async () => {
    try {
      await mutateCache(PUBLISHED_REVIEWS_KEY);
    } catch {
      // The admin list is already updated; the public one refreshes on next visit.
    }
  };

  const applyToCache = async (update: (current: CustomerReview[]) => CustomerReview[]) => {
    await mutateReviews((current) => update(current ?? []), { revalidate: true });
  };

  const handleSetPublished = async (review: CustomerReview, isPublished: boolean) => {
    if (busy) return;
    setActionError("");
    setNotice("");
    setBusy({ id: review.id, action: isPublished ? "publish" : "unpublish" });
    try {
      const updated = await setCustomerReviewPublished(review.id, isPublished);
      await applyToCache((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      await refreshPublicList();
      setNotice(
        isPublished
          ? `تم نشر تقييم «${review.display_name}» وأصبح ظاهرًا للزوار.`
          : `أُلغي نشر تقييم «${review.display_name}» ولن يظهر للزوار.`,
      );
    } catch (error) {
      setActionError(errorText(error, "تعذّر تحديث حالة التقييم، حاول مرة أخرى."));
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (review: CustomerReview) => {
    if (busy) return;
    if (!window.confirm(`هل تريد حذف تقييم «${review.display_name}» نهائيًا؟`)) return;
    setActionError("");
    setNotice("");
    setBusy({ id: review.id, action: "delete" });
    try {
      await deleteCustomerReview(review.id);
      await applyToCache((current) => current.filter((item) => item.id !== review.id));
      await refreshPublicList();
      setNotice(`تم حذف تقييم «${review.display_name}».`);
    } catch (error) {
      setActionError(errorText(error, "تعذّر حذف التقييم، حاول مرة أخرى."));
    } finally {
      setBusy(null);
    }
  };

  const emptyMessage =
    search.trim() && counts.total > 0
      ? "لا توجد تقييمات تطابق كلمة البحث."
      : counts.total === 0
        ? "لم يرسل أي عميل تقييمًا بعد. ستظهر التقييمات الجديدة هنا تلقائيًا."
        : filter === "pending"
          ? "لا توجد تقييمات بانتظار المراجعة الآن."
          : "لم يُنشر أي تقييم بعد.";

  return (
    <main
      dir="rtl"
      className="min-h-[100dvh] overflow-x-hidden bg-[#F3F8FC] px-3 py-4 font-[Tajawal] text-[#0A2540] sm:px-6 sm:py-8 lg:px-10"
    >
      <div className="mx-auto max-w-5xl space-y-5 sm:space-y-6">
        <header className="flex flex-col justify-between gap-5 rounded-3xl bg-gradient-to-l from-[#0F4C81] to-[#0284C7] p-5 text-white shadow-xl sm:flex-row sm:items-center sm:p-8">
          <div className="min-w-0">
            <p className="mb-2 text-xs font-bold tracking-wide text-sky-100">
              لوحة الإدارة · محتوى الموقع
            </p>
            <h1 className="text-balance text-2xl font-black sm:text-3xl">مراجعة تقييمات العملاء</h1>
            <p className="mt-2 max-w-xl text-pretty text-sm leading-7 text-sky-50">
              التقييمات التي يرسلها العملاء لا تظهر للزوار حتى تعتمدها. راجع النص واسم الكاتب ثم
              انشره أو احذفه.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void mutateReviews()}
              disabled={isValidating}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/15 px-4 text-sm font-bold text-white transition hover:bg-white/25 disabled:opacity-60"
            >
              <RefreshCw
                className={`size-4 ${isValidating ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              تحديث
            </button>
            <Link
              to="/admin"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-[#0F4C81] transition hover:bg-sky-50"
            >
              <ArrowRight className="size-4" aria-hidden="true" />
              لوحة القيادة
            </Link>
          </div>
        </header>

        <section aria-label="ملخص التقييمات" className="grid gap-3 sm:grid-cols-3 sm:gap-4">
          <div className="flex items-center gap-4 rounded-2xl border border-[#DCEAF4] bg-white p-4 shadow-sm">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-orange-50 text-[#A94D0A]">
              <Clock className="size-6" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-500">بانتظار المراجعة</p>
              <p className="text-2xl font-black text-[#0A2540]">
                {isLoading ? "…" : counts.pending}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-4 rounded-2xl border border-[#DCEAF4] bg-white p-4 shadow-sm">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
              <CheckCircle2 className="size-6" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-500">تقييمات منشورة</p>
              <p className="text-2xl font-black text-[#0A2540]">
                {isLoading ? "…" : counts.published}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-4 rounded-2xl border border-[#DCEAF4] bg-white p-4 shadow-sm">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#FFF8E5] text-[#795900]">
              <Star className="size-6" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-500">متوسط التقييم</p>
              <p className="text-2xl font-black text-[#0A2540]">
                {isLoading ? "…" : averageRating ? `${averageRating} / 5` : "—"}
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-[#DCEAF4] bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="group"
              aria-label="تصفية التقييمات حسب الحالة"
              className="flex flex-wrap gap-2"
            >
              {FILTERS.map(({ key, label }) => {
                const active = filter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(key)}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 text-sm font-bold transition ${
                      active
                        ? "border-[#0F4C81] bg-[#0F4C81] text-white"
                        : "border-[#DCEAF4] bg-white text-slate-600 hover:border-[#0284C7] hover:bg-sky-50"
                    }`}
                  >
                    {label}
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-black ${
                        active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {isLoading ? "…" : countFor(key)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:max-w-xs">
              <label htmlFor="reviews-search" className="sr-only">
                البحث في التقييمات
              </label>
              <Search
                className="pointer-events-none absolute right-3 top-1/2 size-5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="reviews-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="ابحث بالاسم أو المدينة أو النص"
                className="w-full rounded-xl border border-[#C9DCEB] bg-white py-3 pr-11 pl-4 text-sm text-[#0A2540] outline-none transition focus:border-[#0F4C81] focus:ring-2 focus:ring-[#0F4C81]/15"
              />
            </div>
          </div>
        </section>

        {actionError && (
          <p
            role="alert"
            className="rounded-2xl border border-[#E9B9BD] bg-[#FEF0F0] px-4 py-3 text-sm font-bold text-[#B42332]"
          >
            {actionError}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="rounded-2xl border border-[#B8DDCD] bg-[#EAF6F0] px-4 py-3 text-sm font-bold text-[#087853]"
          >
            {notice}
          </p>
        )}

        <section aria-label="قائمة التقييمات" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-black text-[#0A2540]">
              {FILTERS.find((item) => item.key === filter)?.label}
            </h2>
            <p aria-live="polite" className="text-xs font-semibold text-slate-500">
              {isLoading
                ? "جارٍ تحميل التقييمات…"
                : `عرض ${visibleReviews.length} من ${counts.total} تقييم`}
            </p>
          </div>

          {loadError ? (
            <div
              role="alert"
              className="rounded-2xl border border-[#E9B9BD] bg-white p-6 text-center shadow-sm"
            >
              <p className="text-sm font-bold text-[#B42332]">
                تعذّر تحميل التقييمات: {errorText(loadError, "خطأ غير معروف")}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                تأكد من صلاحية حسابك (مشرف أو موظف) ثم أعد المحاولة.
              </p>
              <button
                type="button"
                onClick={() => void mutateReviews()}
                className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0F4C81] px-5 text-sm font-bold text-white hover:brightness-110"
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                إعادة المحاولة
              </button>
            </div>
          ) : isLoading ? (
            <div className="space-y-4" aria-hidden="true">
              {[0, 1, 2].map((index) => (
                <div
                  key={index}
                  className="h-40 animate-pulse rounded-2xl border border-[#DCEAF4] bg-white"
                />
              ))}
            </div>
          ) : visibleReviews.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#C9DCEB] bg-white p-8 text-center shadow-sm">
              <p className="text-sm font-bold text-[#0A2540]">{emptyMessage}</p>
              {search.trim() && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-[#DCEAF4] bg-white px-4 text-sm font-bold text-[#0F4C81] hover:bg-sky-50"
                >
                  مسح البحث
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {visibleReviews.map((review) => (
                <ReviewModerationCard
                  key={review.id}
                  review={review}
                  busyAction={busy?.id === review.id ? busy.action : null}
                  disabled={busy !== null}
                  onPublish={(item) => void handleSetPublished(item, true)}
                  onUnpublish={(item) => void handleSetPublished(item, false)}
                  onDelete={(item) => void handleDelete(item)}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default AdminReviewsRoute;
