import { useEffect, useState } from "react";

const HOLD_MS = 1400;
const FADE_MS = 300;

type SplashPhase = "visible" | "fading" | "hidden";

export function SplashScreen() {
  const [phase, setPhase] = useState<SplashPhase>("visible");

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setPhase("fading"), HOLD_MS);
    const hideTimer = window.setTimeout(() => setPhase("hidden"), HOLD_MS + FADE_MS);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  if (phase === "hidden") return null;

  return (
    <div
      role="status"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-[#0F4C81] transition-opacity duration-300 ${
        phase === "fading" ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <img src="/icons/icon-512.png" alt="" width={160} height={160} className="size-40 rounded-3xl shadow-2xl" />
      <div className="h-1 w-24 overflow-hidden rounded-full bg-white/20" aria-hidden="true">
        <div className="h-full w-1/2 animate-pulse rounded-full bg-[#FF7A00]" />
      </div>
      <span className="sr-only">جارٍ تحميل السوق الشامل</span>
    </div>
  );
}
