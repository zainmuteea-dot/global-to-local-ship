<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture rules
- Marketplace cards resolve a visible fallback immediately for missing or failed images, reuse resolved images for the cart and quick view, and paginate filtered products in groups of ten; this prevents blank cards and lost products.
- Cart checkout resolves account-scoped profile/address data before latest orders and local fallbacks, preserving edited fields; this prevents cross-account autofill and late requests overwriting user input.
- Keep migration-backed database contracts absent from generated types in `src/lib/app-database.ts`, reusing the generated client and its RLS; generated schema refreshes must not erase optional app contracts.
- Fund balances and admin revenue figures are derived from the production ledger `vouchers` rows joined to `funds` (receipts minus payments, per fund and currency) via `src/lib/finance-vouchers.ts`; read/write only through the `finance_ledger`, `finance_create_voucher`, and `finance_delete_voucher` RPCs (`supabase/migrations/20270101030000_finance_ledger_rpcs.sql`), never hardcode balances, so accounting stays traceable to saved vouchers.
- Homepage testimonials come only from published `customer_reviews` rows (submitted by signed-in users and published after moderation) via `src/lib/customer-reviews.ts`; never hardcode fake reviews.
- The Chrome extension source lives in `extension/` and is shipped as `public/alshamel-extension.zip`; re-zip after every edit so the `/extension` download stays in sync.
- The extension cart is browser-local (`src/lib/extension-cart.ts`, `/cart`), and items reach it only via `/cart?add=1&...` from the extension; store domains are allow-listed there so lookalike hosts are rejected.
- Offer card colors and images are free per-card values resolved through `src/lib/offer-card-style.ts` (hex-validated, template colors as fallback); pages must still load cards when those columns are missing, since the live site's database may not be updated yet.
