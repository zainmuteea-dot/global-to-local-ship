import { describe, it, expect } from "vitest";
import type { SiteTickerMessage } from "@/hooks/use-site-ticker-messages";

describe("Site Ticker Messages Logic", () => {
  it("filters messages within activation window correctly", () => {
    const now = 1700000000000;

    const rowActiveNoDates: SiteTickerMessage = {
      id: "1",
      message: "مرحباً بكم",
      placement: "home_guest",
      badge: "تنبيه",
      href: null,
      sort_order: 1,
      starts_at: null,
      ends_at: null,
      is_active: true,
    };

    const rowExpired: SiteTickerMessage = {
      ...rowActiveNoDates,
      id: "2",
      starts_at: new Date(now - 100000).toISOString(),
      ends_at: new Date(now - 10000).toISOString(),
    };

    const rowUpcoming: SiteTickerMessage = {
      ...rowActiveNoDates,
      id: "3",
      starts_at: new Date(now + 10000).toISOString(),
      ends_at: new Date(now + 100000).toISOString(),
    };

    const rowCurrent: SiteTickerMessage = {
      ...rowActiveNoDates,
      id: "4",
      starts_at: new Date(now - 10000).toISOString(),
      ends_at: new Date(now + 10000).toISOString(),
    };

    function isWithinActivationWindow(row: SiteTickerMessage, currentTime: number) {
      const starts = row.starts_at ? Date.parse(row.starts_at) : null;
      const ends = row.ends_at ? Date.parse(row.ends_at) : null;
      return (
        (starts === null || (Number.isFinite(starts) && starts <= currentTime)) &&
        (ends === null || (Number.isFinite(ends) && ends > currentTime))
      );
    }

    expect(isWithinActivationWindow(rowActiveNoDates, now)).toBe(true);
    expect(isWithinActivationWindow(rowExpired, now)).toBe(false);
    expect(isWithinActivationWindow(rowUpcoming, now)).toBe(false);
    expect(isWithinActivationWindow(rowCurrent, now)).toBe(true);
  });
});
