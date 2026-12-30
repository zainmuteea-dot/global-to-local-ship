import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  vite: {
    // ذاكرة مؤقتة مستقلة لكل عملية تطوير حتى لا تتعارض نسخ الخادم المتزامنة على نفس ملفات الاعتماديات.
    cacheDir: `/tmp/v0-vite-cache-${process.pid}`,
    server: {
      // يبدأ من DEV_PORT (منفذ المعاينة) ثم PORT إن وُجد، وإذا كان المنفذ مشغولًا يختار Vite المنفذ الحر التالي بدل إيقاف التشغيل.
      port: Number(process.env["DEV_PORT"] ?? process.env["PORT"] ?? 8080),
      strictPort: false,
    },
  },
  // يستخدم Vercel preset عند البناء على Vercel،
  // وNetlify preset في بيئة Lovable.
  nitro: {
    preset: process.env["VERCEL"] ? "vercel" : "netlify",
  },
  tanstackStart: {
    router: { routeFileIgnorePattern: "(test|received-summary|payment-approval)\\.ts" },
    client: { entry: "client" },
    server: { entry: "server" },
  },
});
