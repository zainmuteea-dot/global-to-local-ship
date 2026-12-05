// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  useSWR: vi.fn(),
  mutate: vi.fn(),
  getSignedProductImage: vi.fn(async (path: string) => `https://example.test/${path.split("/").pop()}`),
}));

vi.mock("swr", () => ({ default: mocks.useSWR }));
vi.mock("@/lib/merchant-marketplace", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/merchant-marketplace")>(),
  getSignedProductImage: mocks.getSignedProductImage,
}));
vi.mock("@/hooks/use-session", () => ({ useSession: () => ({ user: null }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn(),
    storage: {
      from: vi.fn(() => ({
        createSignedUrl: vi.fn(async (path: string) => ({
          data: { signedUrl: `https://example.test/${path.split("/").pop()}` },
          error: null,
        })),
      })),
    },
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...props }: any) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
}));

import { MerchantMarketplace } from "./merchant-marketplace";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IntersectionObserver", class {
    private callback: IntersectionObserverCallback;
    constructor(callback: IntersectionObserverCallback) { this.callback = callback; }
    observe(target: Element) { this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
    disconnect() {}
    unobserve() {}
    takeRecords() { return []; }
    root = null;
    rootMargin = "0px";
    thresholds = [];
  });
  mocks.useSWR.mockImplementation((key: unknown) =>
    key === "merchant-marketplace"
      ? {
          data: [],
          error: new Error("network unavailable"),
          isLoading: false,
          mutate: mocks.mutate,
        }
      : { data: null, error: undefined, isLoading: false, mutate: vi.fn() },
  );
});

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); window.history.replaceState({}, "", "/"); });

describe("MerchantMarketplace retry and product images", () => {
  it("retries loading marketplace products when the retry button is pressed", () => {
    render(<MerchantMarketplace />);

    fireEvent.click(screen.getByRole("button", { name: "إعادة المحاولة" }));

    expect(mocks.mutate).toHaveBeenCalledTimes(1);
  });

  it("keeps the product image visible and retries when it fails to load", async () => {
    mocks.useSWR.mockImplementation((key: unknown) =>
      key === "merchant-marketplace"
        ? {
            data: [
              {
                id: "product-1",
                store_id: "store-1",
                title: "منتج تجريبي",
                description: "وصف",
                category: "عام",
                price: 100,
                old_price: 150,
                discount_percent: 33,
                sku: "SKU-TEST-42",
                currency: "YER",
                stock: 2,
                image_path: "store-1/image.jpg",
                image_url: "https://example.test/broken.jpg",
                status: "approved",
                created_at: "2026-11-13T12:00:00Z",
                updated_at: "2026-11-13T12:00:00Z",
                store: {
                  id: "store-1",
                  name: "متجر تجريبي",
                  city: "صنعاء",
                  contact_phone: "777000000",
                },
              },
            ],
            error: undefined,
            isLoading: false,
            mutate: mocks.mutate,
          }
        : { data: null, error: undefined, isLoading: false, mutate: vi.fn() },
    );

    render(<MerchantMarketplace />);

    const productImage = await screen.findByRole("img", { name: "منتج تجريبي" }) as HTMLImageElement;
    fireEvent.error(productImage);
    expect(screen.getByText("متجر تجريبي", { selector: ".mkt-image-fallback span" })).toBeTruthy();
    expect(mocks.getSignedProductImage).toHaveBeenCalledWith("store-1/image.jpg", 400, true);
    const retried = await waitFor(() => {
      const img = screen.getByRole("img", { name: "منتج تجريبي" });
      expect(img.getAttribute("src")).toBe("https://example.test/image.jpg");
      return img;
    });
    fireEvent.error(retried);
    expect(screen.getByText("متجر تجريبي", { selector: ".mkt-image-fallback span" })).toBeTruthy();
    expect(mocks.getSignedProductImage).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("السوق الشامل").length).toBeGreaterThan(0);
  });
});

it("opens the new quick view with stock controls and product details", async () => {
  mocks.useSWR.mockImplementation((key: unknown) =>
    key === "merchant-marketplace"
      ? {
          data: [
            {
              id: "product-quick-view",
              store_id: "store-1",
              title: "منتج تجريبي",
              description: "تفاصيل المنتج",
              category: "عام",
              price: 100,
              old_price: 150,
              discount_percent: 33,
              sku: "SKU-TEST-42",
              currency: "YER",
              stock: 2,
              image_path: "store-1/product-800.webp",
              image_url: "https://example.test/product-800.webp",
              status: "approved",
              created_at: "2026-11-13T12:00:00Z",
              updated_at: "2026-11-13T12:00:00Z",
              store: {
                id: "store-1",
                name: "متجر تجريبي",
                city: "صنعاء",
                contact_phone: "777000000",
              },
            },
          ],
          error: undefined,
          isLoading: false,
          mutate: mocks.mutate,
        }
      : { data: null, error: undefined, isLoading: false, mutate: vi.fn() },
  );

  render(<MerchantMarketplace />);
  await waitFor(() => {
    expect(screen.getByRole("img", { name: "منتج تجريبي" }).getAttribute("src")).toBe(
      "https://example.test/product-800.webp",
    );
  });
  fireEvent.click(screen.getByRole("button", { name: "معاينة منتج تجريبي" }));

  expect(screen.getByRole("dialog")).toBeTruthy();
  await waitFor(() => {
    expect(
      screen.getAllByRole("img", { name: "منتج تجريبي" }).map((image) => image.getAttribute("src")),
    ).toContain("https://example.test/product-800.webp");
  });
  expect(screen.getByText("جاهزة فوراً")).toBeTruthy();
  expect(screen.getByText("رقم الصنف")).toBeTruthy();
  expect(screen.getByText(/^\d{8}$/)).toBeTruthy();
  expect(screen.getAllByText("33% OFF").length).toBe(1);
  expect(screen.getByText("-33%")).toBeTruthy();
  expect(screen.getAllByText("السوق الشامل").length).toBeGreaterThan(0);
  expect(screen.getByText("المتوفر ٢ قطعة")).toBeTruthy();
  // The full product description appears only in Quick View, not on the card.
  expect(screen.getAllByText("تفاصيل المنتج")).toHaveLength(1);
  expect(mocks.getSignedProductImage).not.toHaveBeenCalled();
  expect(screen.queryByText("وصف المنتج")).toBeNull();
  expect(screen.getAllByText("100 YER").length).toBe(1);
  expect(screen.getByText("Before Discount 150 YER")).toBeTruthy();
});

it("shows the selected store name in the compact header and removes the old header copy", () => {
  window.history.replaceState({}, "", "/marketplace?store=store-1");
  mocks.useSWR.mockImplementation((key: unknown) =>
    key === "merchant-marketplace"
      ? {
          data: [
            {
              id: "header-product",
              store_id: "store-1",
              title: "قطعة تجريبية",
              description: "وصف",
              category: "عام",
              price: 450,
              old_price: 700,
              discount_percent: null,
              sku: null,
              currency: "YER",
              stock: 1,
              image_path: "store-1/image.webp",
              image_url: "https://example.test/image.webp",
              status: "approved",
              created_at: "2026-11-13T12:00:00Z",
              updated_at: "2026-11-13T12:00:00Z",
              store: {
                id: "store-1",
                name: "عالم الاكسسوارات",
                city: "صنعاء",
                contact_phone: "777000000",
              },
            },
          ],
          error: undefined,
          isLoading: false,
          mutate: mocks.mutate,
        }
      : { data: null, error: undefined, isLoading: false, mutate: vi.fn() },
  );

  render(<MerchantMarketplace />);

  expect(screen.getByRole("heading", { level: 1, name: "عالم الاكسسوارات" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "رجوع إلى المتاجر" }).getAttribute("href")).toBe("/products");
  const cartButton = screen.getByRole("button", { name: /افتح السلة، 0 منتجات/ });
  expect(cartButton).toBeTruthy();
  fireEvent.click(cartButton);
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(screen.getByText("سلتك فارغة")).toBeTruthy();
  expect(screen.getByPlaceholderText("ابحث باسم القطعة، اللون أو المقاس...")).toBeTruthy();
  expect(screen.queryByText("تسوّق من متاجرنا المحلية")).toBeNull();
  expect(screen.queryByText("منتجات مختارة من تجار السوق الشامل")).toBeNull();
  expect(screen.queryByText("بوابة التاجر")).toBeNull();
});

const paginationProducts = Array.from({ length: 11 }, (_, index) => ({
  id: `pagination-${index}`, store_id: "store-1", title: `قطعة ${index + 1}`,
  description: "", category: "عام", price: 100, currency: "YER", stock: 2,
  image_path: "", image_url: null, status: "approved",
  store: { id: "store-1", name: "متجر", city: "صنعاء", contact_phone: "" },
}));

it("paginates products in groups of 10 without losing the remaining product", async () => {
  mocks.useSWR.mockImplementation((key: unknown) => key === "merchant-marketplace"
    ? { data: paginationProducts, isLoading: false, mutate: mocks.mutate }
    : { data: null, isLoading: false, mutate: vi.fn() });
  render(<MerchantMarketplace />);
  expect(screen.getAllByRole("button", { name: /^أضف .* للسلة$/ })).toHaveLength(10);
  expect(screen.queryByRole("button", { name: "أضف قطعة 11 للسلة" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "الصفحة التالية" }));
  expect(screen.getAllByRole("button", { name: /^أضف .* للسلة$/ })).toHaveLength(1);
  expect(screen.getByRole("button", { name: "أضف قطعة 11 للسلة" })).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("ابحث باسم القطعة، اللون أو المقاس..."), { target: { value: "قطعة 1" } });
  await waitFor(() => expect(screen.getAllByRole("button", { name: /^أضف .* للسلة$/ })).toHaveLength(3));
});

it("uses a default image when a product has no image link", () => {
  mocks.useSWR.mockImplementation((key: unknown) => key === "merchant-marketplace"
    ? { data: paginationProducts.slice(0, 1), isLoading: false, mutate: mocks.mutate }
    : { data: null, isLoading: false, mutate: vi.fn() });
  render(<MerchantMarketplace />);
  const fallback = screen.getByRole("img", { name: "قطعة 1" });
  expect(fallback.classList.contains("mkt-image-fallback")).toBe(true);
  expect(fallback.textContent?.trim().length).toBeGreaterThan(0);
  expect(mocks.getSignedProductImage).not.toHaveBeenCalled();
});
