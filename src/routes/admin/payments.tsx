import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

export const Route = createFileRoute("/admin/payments")({
  head: () => ({ meta: [{ title: "إدارة المدفوعات | الإدارة | السوق الشامل" }, { name: "description", content: "متابعة المدفوعات وتأكيدها من لوحة الإدارة." }] }),
  component: AdminPaymentsRedirect,
});

function AdminPaymentsRedirect() {
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.location.replace("/payments");
    }
  }, []);
  return null;
}
