import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

export const Route = createFileRoute("/admin/orders")({
  head: () => ({ meta: [{ title: "إدارة الطلبات | الإدارة | السوق الشامل" }, { name: "description", content: "متابعة الطلبات وتحديث حالاتها من لوحة الإدارة." }] }),
  component: AdminOrdersRedirect,
});

function AdminOrdersRedirect() {
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.location.replace("/admin-clients");
    }
  }, []);
  return null;
}
