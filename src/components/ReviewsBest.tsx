import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import useSWR from "swr";
import { supabase } from "@/integrations/supabase/client";
import {
  PUBLISHED_REVIEWS_KEY,
  loadMyReview,
  loadPublishedReviews,
  submitCustomerReview,
} from "@/lib/customer-reviews";

const REVIEWS_KEY = PUBLISHED_REVIEWS_KEY;

const dottedBackground: CSSProperties = {
  backgroundColor: "#0f2a5a",
  backgroundImage: "radial-gradient(circle, #3b82f6 1.8px, transparent 1.8px)",
  backgroundSize: "30px 30px",
};

function Stars({ rating }: { rating: number }) {
  const value = Math.max(1, Math.min(5, Math.round(rating)));
  return (
    <div className="rbg-stars" aria-label={`${value} من 5 نجوم`}>
      {"★".repeat(value)}
      {"☆".repeat(5 - value)}
    </div>
  );
}

export default function ReviewsBest() {
  const {
    data: reviews,
    error: reviewsError,
    mutate: mutateReviews,
  } = useSWR(REVIEWS_KEY, loadPublishedReviews, {
    revalidateOnFocus: true,
    dedupingInterval: 30_000,
    shouldRetryOnError: false,
  });

  const [userId, setUserId] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      setUserId(data.user?.id ?? null);
      setAuthChecked(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setUserId(session?.user?.id ?? null);
      setAuthChecked(true);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const {
    data: myReview,
    error: myReviewError,
    mutate: mutateMyReview,
  } = useSWR(userId ? ["customer-review-mine", userId] : null, () =>
    loadMyReview(userId as string),
  );

  const [displayName, setDisplayName] = useState("");
  const [city, setCity] = useState("");
  const [rating, setRating] = useState(5);
  const [quote, setQuote] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [formNotice, setFormNotice] = useState("");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!userId) return;
    setFormError("");
    setFormNotice("");
    setSaving(true);
    try {
      await submitCustomerReview({ userId, displayName, city, rating, quote });
      setFormNotice("تم استلام تقييمك وسيُنشر بعد المراجعة.");
      setQuote("");
      await mutateMyReview();
      await mutateReviews();
    } catch (error) {
      setFormError(
        error instanceof Error && error.message
          ? error.message
          : "تعذّر إرسال التقييم، حاول لاحقًا.",
      );
    } finally {
      setSaving(false);
    }
  };

  // Hide the whole section instead of showing an error while reviews cannot load
  // (for example before the customer_reviews migration runs in production).
  if (reviewsError) return null;

  return (
    <>
      <style>{`
        @keyframes rbg-card-glow {
          0%, 100% {
            border-color: rgba(0,255,255,.85);
            box-shadow: 0 0 10px rgba(0,255,255,.75), 0 0 20px rgba(255,122,0,.48), 0 0 34px rgba(0,255,255,.22);
          }
          50% {
            border-color: rgba(255,160,0,1);
            box-shadow: 0 0 24px rgba(0,255,255,1), 0 0 44px rgba(255,122,0,.92), 0 0 62px rgba(255,122,0,.42);
          }
        }
        .rbg-section { width: 100%; margin-top: 0; }
        .rbg-title { padding-top: 26px; color: #fff; text-align: center; font-size: 20px; font-weight: 800; }
        .rbg-subtitle { margin-top: 6px; color: #c7d2fe; text-align: center; font-size: 12px; }
        .rbg-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; max-width: 1100px; margin: 0 auto; padding: 28px 20px 12px; }
        .rbg-grid--empty { grid-template-columns: minmax(0, 1fr); }
        .rbg-card {
          isolation: isolate; position: relative; overflow: visible; padding: 24px 20px; color: #fff; text-align: center;
          border: 2.5px solid rgba(0,255,255,.8); border-radius: 16px; background: rgba(25,55,110,.95);
          box-shadow: 0 0 15px rgba(0,255,255,.5), 0 0 25px rgba(255,122,0,.4);
          animation: rbg-card-glow 2.2s ease-in-out infinite;
        }
        .rbg-card::before {
          content: ""; position: absolute; inset: -3px; z-index: -1; pointer-events: none;
          border: 1px solid rgba(0,255,255,.8); border-radius: inherit;
          box-shadow: 0 0 12px rgba(0,255,255,.6), 0 0 22px rgba(255,122,0,.5), 0 0 35px rgba(0,255,255,.2);
          animation: rbg-card-glow 2.2s ease-in-out infinite;
          animation-delay: var(--rbg-delay, 0s);
        }
        .rbg-card:focus-within { outline: 2px solid #fff; outline-offset: 4px; }
        .rbg-card--empty { max-width: 640px; margin: 0 auto; }
        .rbg-stars { margin-bottom: 12px; color: #ffb700; font-size: 16px; letter-spacing: 3px; text-shadow: 0 0 12px rgba(255,183,0,.8); }
        .rbg-quote { color: #fff; font-size: 13px; font-weight: 500; line-height: 1.8; }
        .rbg-divider { height: 1px; max-width: 160px; margin: 14px auto 0; background: linear-gradient(90deg, transparent, rgba(255,140,0,.8), rgba(103,232,249,.8), transparent); }
        .rbg-name { margin: 12px 0 2px; color: #fff; font-size: 14px; font-weight: 700; }
        .rbg-city { color: #ff8c00; font-size: 12px; font-weight: 700; }
        .rbg-hint { max-width: 640px; margin: 8px auto 0; padding: 0 20px; color: #dbeafe; text-align: center; font-size: 13px; line-height: 1.8; }
        .rbg-hint a { color: #ffb700; font-weight: 700; text-decoration: underline; }
        .rbg-form { max-width: 640px; margin: 8px auto 0; padding: 20px; border-radius: 16px; background: rgba(12,30,66,.92); border: 1px solid rgba(103,232,249,.5); color: #fff; display: grid; gap: 12px; }
        .rbg-form-title { font-size: 15px; font-weight: 800; text-align: center; }
        .rbg-field { display: grid; gap: 6px; font-size: 12px; font-weight: 700; color: #cfe4ff; }
        .rbg-field input, .rbg-field select, .rbg-field textarea {
          width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(148,163,184,.45);
          background: #f8fafc; color: #0f172a; font-size: 13px; font-weight: 500;
        }
        .rbg-field textarea { min-height: 96px; resize: vertical; line-height: 1.7; }
        .rbg-form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .rbg-form-error { padding: 10px 12px; border-radius: 10px; background: rgba(127,29,29,.85); color: #fee2e2; font-size: 12px; font-weight: 700; }
        .rbg-form-notice { padding: 10px 12px; border-radius: 10px; background: rgba(6,78,59,.9); color: #d1fae5; font-size: 12px; font-weight: 700; }
        .rbg-submit { justify-self: center; padding: 12px 28px; border: 0; border-radius: 12px; background: linear-gradient(90deg, #f97316, #fb923c); color: #fff; font-size: 13px; font-weight: 800; cursor: pointer; }
        .rbg-submit:disabled { opacity: .6; cursor: default; }
        .rbg-footer { padding: 18px 20px 40px; }
        @media (max-width: 760px) {
          .rbg-grid { grid-template-columns: 1fr; gap: 14px; }
          .rbg-form-row { grid-template-columns: 1fr; }
        }
        @media (prefers-reduced-motion: reduce) { .rbg-card, .rbg-card::before { animation: none !important; } }
      `}</style>
      <section
        className="fx-steps-section reviews rbg-section"
        dir="rtl"
        style={dottedBackground}
        aria-labelledby="rbg-title"
      >
        <h2 id="rbg-title" className="rbg-title">
          آراء عملائنا
        </h2>
        <p className="rbg-subtitle">تقييمات حقيقية يرسلها عملاء مسجّلون وتُنشر بعد المراجعة.</p>

        {reviews && reviews.length > 0 ? (
          <div className="rbg-grid">
            {reviews.map((review) => (
              <figure
                key={review.id}
                className="testimonial-fixed rbg-card"
                style={{ "--rbg-delay": "0s" } as CSSProperties}
              >
                <Stars rating={review.rating} />
                <blockquote className="rbg-quote">“{review.quote}”</blockquote>
                <figcaption>
                  <div className="rbg-divider" />
                  <p className="rbg-name">{review.display_name}</p>
                  {review.city && <p className="rbg-city">{review.city}</p>}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <div className="rbg-grid rbg-grid--empty">
            <figure className="testimonial-fixed rbg-card rbg-card--empty">
              <blockquote className="rbg-quote">
                {reviewsError
                  ? "تعذّر تحميل تقييمات العملاء حاليًا، حاول تحديث الصفحة لاحقًا."
                  : reviews === undefined
                    ? "جارٍ تحميل تقييمات العملاء…"
                    : "لم يُنشر أي تقييم بعد. كن أول من يشارك تجربته مع السوق الشامل."}
              </blockquote>
            </figure>
          </div>
        )}

        <div className="rbg-footer">
          {!authChecked ? null : !userId ? (
            <p className="rbg-hint">
              لديك تجربة معنا؟{" "}
              <a href="/login">سجّل الدخول</a> لتشارك تقييمك بعد المراجعة.
            </p>
          ) : myReviewError ? (
            <p className="rbg-hint" role="alert">
              تعذّر التحقق من تقييمك الحالي، حدّث الصفحة لاحقًا.
            </p>
          ) : myReview === undefined ? (
            <p className="rbg-hint">جارٍ التحقق من تقييمك…</p>
          ) : myReview ? (
            <p className="rbg-hint" role="status">
              {myReview.is_published
                ? "شكرًا لمشاركتك تجربتك — تقييمك منشور الآن."
                : "استلمنا تقييمك وسيُنشر بعد المراجعة."}
            </p>
          ) : (
            <form className="rbg-form" onSubmit={handleSubmit}>
              <h3 className="rbg-form-title">شاركنا تجربتك</h3>
              <div className="rbg-form-row">
                <label className="rbg-field">
                  الاسم الظاهر
                  <input
                    type="text"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    minLength={2}
                    maxLength={60}
                    required
                    autoComplete="name"
                  />
                </label>
                <label className="rbg-field">
                  المدينة (اختياري)
                  <input
                    type="text"
                    value={city}
                    onChange={(event) => setCity(event.target.value)}
                    maxLength={60}
                  />
                </label>
              </div>
              <label className="rbg-field">
                التقييم
                <select value={rating} onChange={(event) => setRating(Number(event.target.value))}>
                  <option value={5}>5 من 5 — ممتاز</option>
                  <option value={4}>4 من 5 — جيد جدًا</option>
                  <option value={3}>3 من 5 — جيد</option>
                  <option value={2}>2 من 5 — مقبول</option>
                  <option value={1}>1 من 5 — ضعيف</option>
                </select>
              </label>
              <label className="rbg-field">
                رأيك
                <textarea
                  value={quote}
                  onChange={(event) => setQuote(event.target.value)}
                  minLength={10}
                  maxLength={500}
                  required
                />
              </label>
              {formError && (
                <p className="rbg-form-error" role="alert">
                  {formError}
                </p>
              )}
              {formNotice && (
                <p className="rbg-form-notice" role="status">
                  {formNotice}
                </p>
              )}
              <button type="submit" className="rbg-submit" disabled={saving}>
                {saving ? "جارٍ الإرسال…" : "إرسال التقييم للمراجعة"}
              </button>
            </form>
          )}
        </div>
      </section>
    </>
  );
}
