import { CheckCircle2, Clock, EyeOff, Loader2, Trash2 } from "lucide-react";
import type { CustomerReview } from "@/lib/customer-reviews";

export type ReviewModerationAction = "publish" | "unpublish" | "delete";

type ReviewModerationCardProps = {
  review: CustomerReview;
  busyAction: ReviewModerationAction | null;
  disabled: boolean;
  onPublish: (review: CustomerReview) => void;
  onUnpublish: (review: CustomerReview) => void;
  onDelete: (review: CustomerReview) => void;
};

const dateFormatter = new Intl.DateTimeFormat("ar", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDate(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return dateFormatter.format(date);
}

const actionButtonClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60";

export function ReviewModerationCard({
  review,
  busyAction,
  disabled,
  onPublish,
  onUnpublish,
  onDelete,
}: ReviewModerationCardProps) {
  const rating = Math.max(1, Math.min(5, Math.round(review.rating)));
  const submittedAt = formatDate(review.created_at);
  const publishedAt = formatDate(review.published_at);

  return (
    <article
      dir="rtl"
      className={`rounded-2xl border bg-white p-5 shadow-sm ${
        review.is_published ? "border-[#DCEAF4]" : "border-[#F5C89E] ring-1 ring-[#F97316]/10"
      }`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              review.is_published ? "bg-emerald-50 text-emerald-700" : "bg-orange-50 text-[#A94D0A]"
            }`}
          >
            {review.is_published ? (
              <CheckCircle2 className="size-4" aria-hidden="true" />
            ) : (
              <Clock className="size-4" aria-hidden="true" />
            )}
            {review.is_published ? "منشور" : "بانتظار المراجعة"}
          </span>
          <span className="text-xs font-semibold text-slate-500">
            {review.is_published && publishedAt
              ? `نُشر في ${publishedAt}`
              : `أُرسل في ${submittedAt}`}
          </span>
        </div>
        <p
          className="text-base tracking-[3px] text-[#E08A00]"
          aria-label={`التقييم ${rating} من 5 نجوم`}
        >
          <span aria-hidden="true">
            {"★".repeat(rating)}
            {"☆".repeat(5 - rating)}
          </span>
        </p>
      </header>

      <blockquote className="mt-4 text-pretty text-[15px] leading-8 text-[#0A2540]">
        “{review.quote}”
      </blockquote>

      <footer className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-slate-100 pt-4">
        <div className="min-w-0">
          <p className="break-words text-sm font-extrabold text-[#0A2540]">{review.display_name}</p>
          {review.city && (
            <p className="mt-1 text-xs font-semibold text-slate-500">{review.city}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {review.is_published ? (
            <button
              type="button"
              onClick={() => onUnpublish(review)}
              disabled={disabled}
              className={`${actionButtonClass} border-[#DCEAF4] bg-white text-[#0F4C81] hover:bg-sky-50`}
            >
              {busyAction === "unpublish" ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <EyeOff className="size-4" aria-hidden="true" />
              )}
              {busyAction === "unpublish" ? "جارٍ إلغاء النشر…" : "إلغاء النشر"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onPublish(review)}
              disabled={disabled}
              className={`${actionButtonClass} border-[#047857] bg-[#087853] text-white hover:brightness-110`}
            >
              {busyAction === "publish" ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="size-4" aria-hidden="true" />
              )}
              {busyAction === "publish" ? "جارٍ النشر…" : "نشر التقييم"}
            </button>
          )}

          <button
            type="button"
            onClick={() => onDelete(review)}
            disabled={disabled}
            className={`${actionButtonClass} border-[#E9B9BD] bg-white text-[#B42332] hover:bg-red-50`}
          >
            {busyAction === "delete" ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="size-4" aria-hidden="true" />
            )}
            {busyAction === "delete" ? "جارٍ الحذف…" : "حذف"}
          </button>
        </div>
      </footer>
    </article>
  );
}

export default ReviewModerationCard;
