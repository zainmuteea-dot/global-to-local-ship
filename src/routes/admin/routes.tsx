import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

export const Route = createFileRoute("/admin/routes")({
  head: () => ({
    meta: [
      { title: "توزيع الطلبات على المسارات | السوق الشامل" },
      { name: "description", content: "توزيع الطلبات على المسارات من لوحة الإدارة." },
    ],
  }),
  component: AdminRoutesRedirect,
});

function AdminRoutesRedirect() {
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.location.replace("/admin-tracking");
    }
  }, []);
  return null;
}
