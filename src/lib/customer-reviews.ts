import { appDatabase } from "@/lib/app-database";

export type CustomerReview = {
  id: string;
  user_id: string;
  display_name: string;
  city: string | null;
  rating: number;
  quote: string;
  is_published: boolean;
  created_at: string;
  published_at: string | null;
};

export type CustomerReviewInsert = {
  user_id: string;
  display_name: string;
  city?: string | null;
  rating: number;
  quote: string;
};

export type PublicReview = Pick<
  CustomerReview,
  "id" | "display_name" | "city" | "rating" | "quote" | "created_at"
>;

export async function loadPublishedReviews(): Promise<PublicReview[]> {
  const { data, error } = await appDatabase
    .from("customer_reviews")
    .select("id, display_name, city, rating, quote, created_at")
    .eq("is_published", true)
    .order("created_at", { ascending: false })
    .limit(9);
  if (error) throw error;
  return (data ?? []) as PublicReview[];
}

export async function loadMyReview(userId: string): Promise<CustomerReview | null> {
  const { data, error } = await appDatabase
    .from("customer_reviews")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return (data as CustomerReview | null) ?? null;
}

export async function submitCustomerReview(input: {
  userId: string;
  displayName: string;
  city: string;
  rating: number;
  quote: string;
}): Promise<void> {
  const displayName = input.displayName.trim();
  const quote = input.quote.trim();
  const city = input.city.trim();

  if (displayName.length < 2 || displayName.length > 60) {
    throw new Error("اكتب اسمًا يظهر للزوار بين حرفين و60 حرفًا.");
  }
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new Error("اختر تقييمًا من 1 إلى 5 نجوم.");
  }
  if (quote.length < 10 || quote.length > 500) {
    throw new Error("اكتب رأيك في 10 أحرف على الأقل وحتى 500 حرف.");
  }
  if (city.length > 60) {
    throw new Error("اسم المدينة طويل جدًا.");
  }

  const insert: CustomerReviewInsert = {
    user_id: input.userId,
    display_name: displayName,
    city: city || null,
    rating: input.rating,
    quote,
  };
  const { error } = await appDatabase.from("customer_reviews").insert(insert as never);
  if (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new Error("لديك تقييم مسجّل بالفعل، ولا يمكن إرسال تقييم ثانٍ.");
    }
    throw new Error(error.message || "تعذّر إرسال التقييم، حاول لاحقًا.");
  }
}
