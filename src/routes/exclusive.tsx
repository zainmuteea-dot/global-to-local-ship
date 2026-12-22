import { createFileRoute } from "@tanstack/react-router";
import { OfferListing } from "@/components/offers/OfferListing";

export const Route = createFileRoute("/exclusive")({
  head: () => ({
    meta: [
      { title: "العروض الحصرية | السوق الشامل" },
      { name: "description", content: "عروض حصرية لعملاء السوق الشامل." },
      { property: "og:url", content: "https://alsouq-alshamel.vercel.app/exclusive" },
    ],
    links: [{ rel: "canonical", href: "https://alsouq-alshamel.vercel.app/exclusive" }],
  }),
  component: () => <OfferListing type="exclusive" />,
});
