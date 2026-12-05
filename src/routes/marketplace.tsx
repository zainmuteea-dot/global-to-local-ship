import { createFileRoute } from "@tanstack/react-router";
import { MerchantMarketplace } from "@/components/merchant-marketplace";

export const Route = createFileRoute("/marketplace")({
  head: () => ({
    meta: [
      { title: "سوق التجار | السوق الشامل" },
      { name: "description", content: "تصفح منتجات التجار المحليين واطلبها نقدًا عند الاستلام." },
      { property: "og:title", content: "سوق التجار | السوق الشامل" },
      { property: "og:description", content: "تصفح منتجات التجار المحليين واطلبها نقدًا عند الاستلام." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MerchantMarketplace,
});
