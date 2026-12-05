import { Link, useLocation } from "@tanstack/react-router";
import { Home, ShoppingCart, Store, User } from "lucide-react";

const NAV_ITEMS = [
  { to: "/", label: "الرئيسية", icon: Home },
  { to: "/marketplace", label: "المتجر", icon: Store },
  { to: "/cart", label: "السلة", icon: ShoppingCart },
  { to: "/my-account", label: "حسابي", icon: User },
] as const;

const NAV_PATHS: ReadonlySet<string> = new Set(NAV_ITEMS.map((item) => item.to));

export function shouldShowMobileNav(pathname: string) {
  return NAV_PATHS.has(pathname);
}

export function MobileBottomNav() {
  const { pathname } = useLocation();

  if (!shouldShowMobileNav(pathname)) return null;

  return (
    <nav
      aria-label="التنقل الرئيسي"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
          const isActive = pathname === to;
          return (
            <li key={to}>
              <Link
                to={to}
                aria-current={isActive ? "page" : undefined}
                className={`flex flex-col items-center gap-1 py-2.5 text-xs font-bold transition-colors ${
                  isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="size-5" aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
