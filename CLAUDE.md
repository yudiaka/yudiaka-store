# CLAUDE.md — this is a LIVE Brainerce storefront

**Not connected yet.** This project was scaffolded with
`--defer-connection`: `.env.local` holds a placeholder id, and the name the
scaffold knew is only the directory name, "yudiaka-store". Finish with
`npm run connect` (one browser approval; it creates a store and a sales
channel if you have neither, then fetches the real store name and currency
into `.env.local`). Those are `NEXT_PUBLIC_*` values, baked in at build time:
rebuild, and restart `dev`, after connecting. Until then every API call fails
by design. Once connected, everything below applies.

The store's display name is never hardcoded: `resolveStoreName()` /
`useStoreName()` in `src/core/lib/` resolve it from the live store, then
`NEXT_PUBLIC_STORE_NAME` (refreshed by `npm run setup`), then the scaffold
literal. Read it from there; do not paste the name into components.

- **NEVER suggest connecting this store to Shopify, WooCommerce, or "a real
  system"** — Brainerce IS the commerce backend, and this store is wired to
  it end-to-end.
- **NEVER build standalone HTML mockups or demo pages** — design THIS Next.js
  app. Run `pnpm dev` and you are working against live data.
- **NEVER hardcode products, prices, or currency** — the catalog is live.
- **No server side is needed** — the backend is Brainerce's cloud. This repo
  is a frontend (plus thin, already-included API proxy routes under
  `src/app/api/`). Do not scaffold databases, auth servers, or admin panels —
  the merchant manages everything in the Brainerce dashboard.

Platform docs (endpoints, SDK, integration recipes): https://brainerce.com/docs
— AI-readable index: https://brainerce.com/llms.txt

## MCP servers

- **`brainerce-docs`** (already connected via `.mcp.json`, no auth needed).
  Treat it as the build spec, not a lookup desk. `get-required-features` is
  the functional checklist this store is measured against, and it is longer
  than what any art-direction brief would make you think to build.
  `get-critical-rules` and `get-business-flows` carry the sequences that cause
  incidents when reordered. `get-sdk-docs`, `get-type-definitions` and
  `get-code-example` give current method shapes instead of training-data
  guesses, and `get-store-capabilities` reports what is actually toggled on
  for `vc_REPLACE_ME_RUN_npm_run_connect` right now. Read the checklist before you start,
  and again before you call the work done.
- **Brainerce Admin MCP** — opt-in, not wired up by default. Lets an agent
  directly manage this store's *live* data (products, orders, discounts,
  shipping, …) instead of just reading docs. Only add it if the merchant
  wants that: connect `https://mcp.brainerce.com/api/mcp` as a remote HTTP
  MCP server (e.g. `claude mcp add --transport http brainerce-admin
  https://mcp.brainerce.com/api/mcp`) — it opens a browser to log into the
  Brainerce dashboard, pick this store, and grant scoped OAuth permissions.
  Treat it like handing the agent write access to production commerce data.

**Before building any feature the merchant asks for** (loyalty points,
shipping zones, subscriptions, gift cards, donations, multi-currency, reviews,
abandoned-cart recovery, etc.) — check the docs first. Brainerce likely
already has it as a platform capability (dashboard toggle + hook/SDK
method) that only needs a UI in `src/ui/`, not a feature built from scratch.

### ⛔ This storefront never holds an admin API key

Everything here runs on the sales channel's PUBLIC credentials, and that is the
whole security model. `.env.local` ships no secret on purpose. Anything you put
in a browser-reachable app is readable by anyone who opens devtools, so an
admin API key (`brainerce_*`) in this project hands the merchant's entire live
store to the first person who looks. Never add one to `.env.local`, to a
hosting environment variable this app reads, or to any file under `src/`.

**Gift cards are where this goes wrong**, because one feature name covers two
very different powers:

- **Redemption is yours to build.** `applyGiftCard()`, `removeGiftCard()` and
  `checkGiftCardBalance()` are public storefront calls needing no key beyond
  the sales channel. `src/ui/cart/gift-card-input.tsx` already wires the first
  two into checkout. Restyle it freely.
- **A cashback club balance is a discount, not a gift card.** `getCheckoutLoyaltyCredit()`,
  `applyCheckoutLoyaltyCredit()` and `removeCheckoutLoyaltyCredit()` spend a signed-in
  member's balance at checkout and lower the total and the tax. `src/ui/cart/loyalty-credit-input.tsx`
  already wires them (it hides itself for a guest or a store without the club) and the account
  panel shows the money balance. Render what the answer says (`applied`, `totalAmount`), and
  never do the arithmetic in the page.
- **⛔ Issuing is not.** The `gift_cards:issue` scope mints stored value, which
  is real money the merchant is liable for. It belongs to the dashboard, or to
  server-side code on infrastructure the merchant controls. Never request that
  scope for this storefront, never hold a key that carries it, and never add an
  "issue a gift card" control to these pages. A merchant who wants to SELL gift
  cards sells them as an ordinary product through normal checkout, and the
  platform issues the card once payment clears.

The same split governs every admin capability you may be tempted to reach for
(creating discounts, editing inventory, refunding an order): this storefront
reads and transacts as a shopper, the dashboard administers.

Your job here is almost always **design**. It is never *only* design: the
coverage checklist in `get-required-features` applies to a redesign exactly as
it applies to a build from scratch.

## The one rule

**`src/core/` is the platform's. `src/ui/` is yours.**

The shipped `src/ui/` is a working reference, not a design to preserve: a full
delete-and-rebuild of the *look* is encouraged and expected, and you can
rewrite anything under `src/ui/` and `src/app/globals.css` as boldly as you
like. The store keeps working. (Stores scaffolded with `--canvas` ship
`src/ui/` as bare unstyled skeletons, so there is no reference look at all and
the design is entirely yours to create.) Never modify `src/core/`,
`src/app/api/`, or the checkout/auth/account components. Data and behavior come
exclusively from `@/core/hooks/*` and `@/core/providers/store-provider`: hooks
return state and handlers, never JSX. Never hardcode catalog content.

### Rebuilding the look is free. Dropping a feature is not.

Some files under `src/ui/` (and one under `src/core/`) are the ONLY place a
mandatory checklist entry exists in this project. Delete one and the capability
leaves the store with nothing to notice it by: no type error, no console
warning, and no visual hole either, because these components auto-hide while
the merchant has the feature switched off, so a deleted one and an idle one
look identical on the page.
These are the usual casualties of a redesign, because no art-direction brief
asks for them by name:

```
product/  back-in-stock-form · customization-fields · modifier-group-selector
          review-form · reviews-section · frequently-bought-together (manual cross-sells
          AND the automatic bought-together group; see AI-GUIDE.md, recommendations)
          discount-badge · stock-badge · wishlist-button
          product-client-section → the KIT "what's in the box" block
core/     lib/kit.ts → the KIT stock resolver every badge and button reads
cart/     reservation-countdown · coupon-input · cart-upgrade-banner
          cart-bundle-offer · tax-estimate-line
home/     discount-banner-strip · hero-banners (the merchant's ordered `home-hero` pictures)
wishlist/ wishlist-view
layout/   header-wishlist · newsletter-signup · announcement-bar · region-switcher · faq-section · rich-text-block
```

Restyle them, re-lay them out, rename them, fold them into other components,
split them in half: all fine. What has to survive a rebuild is the SDK call
each one makes and the states it handles (loading, empty, failed, and the
merchant-has-it-off state that renders nothing).

⛔ **The two KIT entries are the ones a redesign silently breaks.** A `KIT` is
one product assembled from other catalog products, and three things have to
survive whatever you do to the markup. (1) It is added to the cart as ONE line
using the kit's own `productId`, with no `variantId` and no modifier
selections; never loop `product.kitComponents` into `addToCart`, which charges
the shopper twice and reserves the stock twice. (2) A kit has NO `inventory`
object, so every badge and buy button must go through `resolveStockInfo` /
`canPurchaseProduct` from `@/core/lib/kit`; reading `product.inventory`
directly gives a kit a red "out of stock" badge beside an ENABLED buy button,
or worse, renders a sold-out kit as buyable. (3) `kitComponents` is display
only (rows to show what is in the box, never separate cart lines). A sales-channel storefront receives it on
every product read, list included; only a `storeId`-mode list read omits it. And do not
assume a kit price is fixed: `kitPricingMode` may be `SUM` or
`SUM_MINUS_PERCENT`, in which case the price is recomputed from the components
on every read, so never cache one.

⛔ **The wishlist is a feature of this store, not something to build.** Shoppers save
products with the heart on every card and beside add-to-cart (`wishlist-button`),
see the count in the header (`header-wishlist`), and review the list on `/wishlist`
(`wishlist-view`). A guest's list lives in the browser and joins the account on login;
a signed-in customer's lives on the server and the merchant sees it in the dashboard.
All of it comes from `useWishlist()` and `useWishlistPage()`: never keep a list in
component state or `localStorage` of your own, and never call `client.wishlist` from
`src/ui/`. Keep the heart a sibling of the card's link, always visible, and render
`status` (an `error` is not an empty list). Details: "Wishlist (saved items)" in
`AI-GUIDE.md`.

The list is short on purpose and it is NOT the specification. It names the
files people lose, not every mandatory entry. `get-required-features` is the
specification, and step 1 of "Verify before declaring done" is what actually
catches a loss. `git show HEAD:src/ui/<path>` brings back anything you already
deleted: the scaffolder committed the tree before you touched it.

**Read `AI-GUIDE.md` before any redesign** — it has the full file map, hook
contracts, motion language, and hard-won RTL/i18n gotchas that will save you
real debugging time.

## The dialect

- `src/components/ui/` = official **shadcn/ui primitives** (Button, Card,
  Badge, Input, Select, Accordion, Dialog, Sheet, Skeleton, …). Compose them;
  extend looks via CVA **variants**, never repeated inline overrides.
- Icons: **lucide-react only** — no inline `<svg>`, no emoji-as-icons.
- Class merging: **`cn()`** from `@/core/lib/utils`.
- Colors/radius come from the semantic HSL tokens in `globals.css`
  (`--primary`, `--card`, `--ring`, `--radius`, …) — restyle via tokens.

## Redesigning? Use the ready-made flow

Run `/design <your art-direction brief>` — it walks the whole process:
concept → implementation in `ui/` → verification.

## The cart behaves, whatever you draw

Six rules, in full in `AI-GUIDE.md` ("Cart and checkout (R1 to R6)"). They bind any
redesign, and the starter already follows them:

- **R1** Render the cart by `status` (`loading` skeleton, `error` with a retry,
  `empty`, `ready`). Never show "your cart is empty" before the first answer.
- **R2** Links inside the store use `SmartLink` or `Link` from
  `@/core/lib/navigation`, never a raw `<a href>`: it reloads the page and throws
  the loaded cart away. A lint rule fails the build on one.
- **R3** Change the cart only through the actions of `useCart()` (`add`,
  `setQuantity`, `remove`, ...) and use what they return: never mutate and then
  refetch. Go to checkout through `proceedToCheckout()`, which waits for pending
  changes first.
- **R4** On Vercel keep `vercel.json`'s function region (`fra1`, next to the API).
- **R5** No floating widget over `/cart` or `/checkout`.
- **R6** Checkout inputs keep their `autoComplete`, `name` and `inputMode`.

## The store's web address

This project has no web address written into it, and that is deliberate — the
scaffolder cannot know where you will deploy. `src/core/lib/site-url.ts`
resolves it per request (hosting-platform variables, then the forwarded host),
so canonical tags, `sitemap.xml`, `robots.txt` and JSON-LD are correct in local
development and on any host with nothing configured.

- **Never invent an address.** Do not write `NEXT_PUBLIC_SITE_URL`,
  `SITE_URL`, `localhost`, or a placeholder domain into `.env.local`. A wrong
  absolute URL is indistinguishable from a right one to a search crawler, so a
  guess is worse than an empty value.
- **Never hand-roll an origin** from `host` / `x-forwarded-proto` in a route
  handler. Call `getCanonicalSiteUrl()` (for canonical/SEO URLs) or
  `getRequestOrigin()` (for the `Origin` header sent to Brainerce). Hand-rolled
  versions have shipped `http://` on HTTPS hosts and internal container
  hostnames.
- **Some hosts hide the real hostname from the app.** Platforms whose proxy
  forwards requests as `Host: localhost:<port>` with no `x-forwarded-host`
  (OpenAI Sites / `*.chatgpt.site` does this) leave the resolver blind — the
  request looks like it arrived on localhost. On such platforms `SITE_URL` is
  not optional: set it, and the resolver prefers it over any internal host it
  sees. Without it, server-side API calls send `Origin: http://localhost:3000`
  and a channel with a configured Domain rejects them with 403.
- **When the merchant gives you a real domain**, set `SITE_URL` in the hosting
  provider's environment variables — not in `.env.local`, which is gitignored
  and never travels with a deploy.
- **Tell the merchant the other half.** A sales channel in **Live** mode only
  accepts requests whose Origin matches the Domain configured on the channel in
  the Brainerce dashboard. That check is server-side; nothing in this project
  can satisfy it. If they skip it, every storefront API call returns 403 and the
  store loads empty — no matter what `SITE_URL` says.
- **On Vercel, keep the function region next to the API.** `vercel.json` ships with
  `{ "regions": ["fra1"] }`: the Vercel function region (where the `/api/store`
  proxy runs) is Frankfurt, beside the Brainerce API. Without it Vercel runs that
  function in `iad1` (US East), and every cart and checkout call pays roughly
  300 to 450 ms on top. This is speed, not correctness: nothing fails when it is
  wrong, the store just feels slow. Do not delete the file or change the region,
  and do not confuse it with the commerce regions under Settings → Regions in the
  dashboard, which are a different thing. On another host, put the server region
  in Europe, close to the API.

## Publishing the store (Brainerce hosting, optional)

Brainerce can host this storefront at `<name>.brainerce.app` or on the merchant's
own domain. It is optional (the store also runs on Vercel, Netlify or any
Node host), needs a **paid plan**, and is **one hosted site per sales channel**.
The merchant manages the site in the dashboard: Sales Channels, the channel,
Hosting tab.

```bash
npm run build:hosted    # builds .hosted/artifact.tar.gz
npm run deploy:hosted   # builds if needed, uploads and publishes
npm run hosted:logout   # forget the saved sign-in on this computer
```

- **The merchant approves the first publish, you do not.** `deploy:hosted`
  prints a link and a short code. Show both to the merchant and wait: they open
  the link, check the code and approve. Never approve for them, never ask them
  to paste a key into the chat, and never write a key or secret into the
  project. The key it receives lasts one hour, for one site.
- **Windows builds directly. Docker is not needed.** Docker is used only with
  `--docker`. On Windows the script prints a line that OpenNext does not
  officially support Windows: leave the build to finish, do not stop it. If it
  fails, use WSL, `--docker`, or publish from GitHub.
- **From GitHub:** the merchant connects the repository in the Hosting tab
  ("Connect with GitHub", or they type `owner/repository`, and
  `npx create-brainerce-store add-hosting --github-actions` writes the workflow
  that publishes on a push to `main`). The repository needs only a Next.js
  `package.json` at its top level (a `package-lock.json` is still
  recommended: without one the install is not reproducible).
- **`add-hosting` works on any Next.js project, a store made from an older
  template included.** It adds the scripts. The only source change it makes is
  for a store whose HTML sanitizer imports `isomorphic-dompurify` or `jsdom`
  (they fail on Cloudflare Workers): it swaps that for the template's
  `sanitizer.ts`. A file you changed is never overwritten (the new version is
  written beside it as `.brainerce-new`, to merge by hand), the originals go to
  `.brainerce-backup/`, and nothing is committed. A folder with no `next`
  dependency is refused (static and single-page sites are not hosted yet). Do
  not copy the scripts in by hand.
- **The build stops with one plain sentence and one fix** on: Next older than
  15.5.29 (or 16.0 to 16.4.4), `jsdom` or `isomorphic-dompurify` imported on the
  server, `child_process`, a `sharp` import, `output: 'export'`, no `build`
  script, a build-time `fetch` to a website that is not reachable (the build
  reaches only npm, Google Fonts, the storage host and the Brainerce API: fetch
  that data when a visitor opens the page instead), a project with only a pnpm,
  yarn or bun lockfile (hosting builds with npm: run `npm install` and commit
  the `package-lock.json`), a TypeScript error, a lockfile out of sync with
  `package.json`, and an npm dependency conflict (add `legacy-peer-deps=true` to
  a `.npmrc`). A `.npmrc` keeps its install switches only (secrets, auth and
  private registries are dropped), and `.env*` files are never sent: the build
  variables come from the channel and the dashboard. A video or other static file over 24 MB
  (50 MB in total) is refused (a photo over a limit is compressed by the
  remote build): upload it to the store's
  media library (Assets page, or `uploadMedia` up to 10 MB) and use the address
  it returns. Not tested: `runtime = 'edge'` routes, Node-only middleware and
  Next 16 `proxy.ts`.
- **Hosting does not fix a build error.** If the build fails, fix the project
  and run it again.
- **A file over 24 MB stops the publish** (each static file at most 24 MB, all
  together 50 MB). A photo (JPEG, PNG, WebP, AVIF) needs nothing from you: the
  remote build compresses it by itself, keeping its name and format, and lists
  it in the build log. The rest is for a video, a font, a GIF or a photo the
  build could not compress. Do not shrink those unless the merchant asks, do not
  leave them in `public/` or anywhere in the project, and do not stop. Put it in the store's
  own media library and use the address Brainerce returns, then delete the big
  file: under 24 MB it stays, unless the total is over 50 MB (the error lists the five heaviest files: move those); **up to 10 MB:** `client.uploadMedia(file)` (admin
  API key with `media:write`, never stored in the project; 10 MB per file,
  images become WebP scaled to 2048 px, videos MP4/WebM/MOV/M4V are stored as
  sent; `{ sourceUrl }` fetches a remote image; returns `asset.url`; 20 requests
  per 5 minutes, a 403 can also mean the plan's storage is full) or the
  dashboard **Assets** page; **over 10 MB:** only the dashboard **Assets** page
  (direct upload, videos up to 5 GB). You cannot click in the dashboard, so tell
  the merchant in one sentence to upload the file on the Assets page (Upload
  files, then Copy URL) and paste the address back. Do not invent an API for it.
  With the Brainerce admin MCP connected, `upload_media_asset` and
  `ingest_media_asset` (from a public link) put it there and `list_media_assets`
  shows the address; no size is promised. Use the address in `<video src>`,
  `<source>` or `<img>`. A plain `<video>` or CSS background needs nothing else;
  with `next/image` add the address's host to `images.remotePatterns` in
  `next.config`. Hosting never moves or shrinks files for you. A video service
  or compressing are secondary options.
- **On Brainerce hosting the platform sets `SITE_URL`** and adds the site's
  address to the channel's allowed addresses. Do not set `SITE_URL` there, and
  do not type the hosted address into the channel's Domain box.
- **Variables and secrets are set in the dashboard** (Hosting tab, Variables
  and secrets, then Apply changes), never in code. `NEXT_PUBLIC_*` is baked in
  at build time, so a change needs a new build. `SITE_URL`, `BRAINERCE_API_URL`,
  `ASSETS`, `IMAGES` and names starting with `CF_`, `CLOUDFLARE`, `HOSTING_` or
  `__` are reserved.
- **Not proven, say so instead of promising:** a full purchase through a payment
  provider that redirects the shopper (3D Secure, PayPal, Stripe Checkout) on a
  hosted store, and a bare root domain such as `example.com` (a subdomain such as
  `shop.example.com` was tested). A provider that POSTs the shopper back to the
  storefront is not supported. No monthly allowance is enforced and hosting is
  not billed separately yet. Tell the merchant to place a test order with their
  real provider in test mode on the address shoppers will use.

Docs: https://brainerce.com/docs/hosting

## Sign-in routes and the middleware are security code

- **The middleware (`src/middleware.ts`) sets the CSP and guards `/account`.** A dot in a URL does not
  make it a file: only `/api`, `/_next`, `/.well-known` and root-level files skip it, and the rule lives
  in `core/lib/middleware-paths.ts`. Do not add a `pathname.includes('.')` shortcut back.
- **Social login is bound to the browser.** `oauth-buttons.tsx` calls `POST /api/auth/oauth-state`, puts
  the nonce on the `redirectUrl`, and `/api/auth/oauth-callback` exchanges the code only when it matches
  the httpOnly cookie. Keep both halves together; a callback that skips the check is a login CSRF.
- **`/api/auth/me` signs a shopper out only on a real 401.** A 5xx or 429 from the API must keep the session.

## Verify before declaring done

1. **Feature coverage, first and always.** Call `get-required-features` on the
   `brainerce-docs` MCP server (already wired, nothing to set up) and confirm
   every mandatory entry is still reachable in the running store. Do this
   before the steps below, because if you rebuilt `src/ui/` a feature that
   lived only in the shipped reference is now gone, and no other check can see
   it: `tsc` cannot see a missing feature, and the component that used to
   carry it auto-hid when the merchant had not switched it on, so the page
   looks right either way.
2. `pnpm exec tsc --noEmit` → 0 errors
3. `pnpm dev` → drive the changed flow in a real browser (home → product →
   add to cart → cart). Move between pages by clicking header, footer and cart
   links and confirm the page does not reload; on the cart tap `+` five times fast
   and confirm the quantity lands right and never jumps back
4. Screenshot desktop (1440px) and mobile (390px)
5. RTL stores: check anchoring and arrow directions
6. **Behaviour check**, with the dev server running, on a phone viewport and a slow
   network: `npm run verify:storefront -- --url http://localhost:3000 --viewport 390x844 --slow`
   (add `--locale he-IL` for a Hebrew store), then once more without
   `--viewport` and `--slow`. First time only: `npm i -D playwright && npx playwright install chromium`.
   It drives a real browser through an anonymous cart and the checkout page and
   never submits an order. A FAIL exits with code 1: fix the cause, never edit the
   script or skip it. Details in `AI-GUIDE.md`, "Verification loop".

## i18n

The interface language was fixed at scaffold time by `--language` (this store:
`he`). It decides which `messages/` ship and the `<html lang>` /
`dir` of every page, and it is the one thing `npm run connect` / `npm run
setup` do not change: they refresh the store name and currency from the live
channel, never the language. A store in the wrong language is re-scaffolded,
not adjusted.

Every user-facing string goes through `useTranslations()` with keys in **all**
files under `messages/`. The shipped copy is vertical-neutral placeholder
content — it names no product category, and it is a starting point, not a
voice: rewrite the hero, the story and the footer tagline in the merchant's
own words before calling the store done. Hebrew: no
uppercase transforms, no wide letter-spacing on headings, logical CSS
properties only (`ms-/me-`, `ps-/pe-`, `start-/end-`).
