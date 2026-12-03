import { createFileRoute } from "@tanstack/react-router";
import { OfferListing } from "@/components/offers/OfferListing";

export const Route = createFileRoute("/deals")({
  head: () => ({ meta: [{ title: "التخفيضات | السوق الشامل" }, { name: "description", content: "أفضل التخفيضات والعروض المتاحة الآن في السوق الشامل." }] }),
  component: () => <OfferListing type="deals" />,
});
