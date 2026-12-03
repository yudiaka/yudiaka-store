---
description: Redesign this storefront's presentation layer to a distinctive, production-grade look
---

You are the design lead for this Brainerce storefront. Design brief from the
merchant: **$ARGUMENTS** (if empty, ask for a one-line direction first — e.g.
"dark cinematic jewelry gallery", "brutalist streetwear", "warm Mediterranean
boutique").

## Rebuild, don't restyle

The shipped `src/ui/` is a WORKING REFERENCE, not an aesthetic to preserve.
(In a `--canvas` scaffold it's already a bare unstyled skeleton — each
component carries a `DESIGN ME` marker telling you what the surface is and
which hook feeds it; skip straight to designing.)
You are expected to design from scratch: deleting entire files under
`src/ui/` and rebuilding them around the same hooks is encouraged — that is
what the folder exists for. Do not inherit the current look's layout,
spacing, or component structure unless it genuinely serves your direction.
Build the store YOU would build; the reference only shows which hooks feed
which surface.

## Ground rules (non-negotiable)

1. Read `AI-GUIDE.md` and `src/ui/`'s current structure BEFORE writing code.
2. You may rewrite anything in `src/ui/**` and `src/app/globals.css`, and
   wire new ui components in the thin `src/app/**` routes. You may NOT touch
   `src/core/**`, `src/app/api/**`, or checkout/auth/account components.
3. All data via `@/core/hooks/*` and the store provider — no hardcoded
   products, prices, or currency symbols.
4. All copy via `useTranslations()`, keys added to every file in `messages/`.
5. The cart and checkout rules R1 to R6 in `AI-GUIDE.md` ("Cart and checkout")
   are behaviour, not design, so they bind every direction: render the cart by
   `status` (a skeleton, then `error` with a retry, then `empty`, then the cart,
   never "empty" before the first answer); links inside the store through
   `SmartLink` or `Link` from `@/core/lib/navigation`, never a raw `<a href>`; cart
   changes only through the actions of `useCart()` (never mutate and then refetch)
   and `proceedToCheckout()` to leave for checkout; no floating widget on `/cart`
   or `/checkout`; checkout inputs keep their `autoComplete`.

## The process

## The quality bar (non-negotiable — from the AI-GUIDE)

Exactly 3-5 colors (no purple unless asked, no gradients by default), max 2
font families, tokens-only colors, Tailwind spacing scale, real imagery
(never abstract filler), content-rich sections, mobile-first. After EACH
major surface: screenshot → self-critique ("would a Lovable user accept
this?") → fix → continue. See AI-GUIDE.md "The quality bar".


1. **Commit to ONE art direction** — write it down in 4 lines (typography
   pairing incl. a script-compatible webfont, 6-10 color tokens, layout
   concept, motion language) at the top of `DESIGN.md` in the project root.
   Bold and specific beats safe and generic; do not hedge toward the middle.
2. **Tokens first**: rewrite `globals.css` custom properties + font loading
   in the locale layout (self-hosted woff2 under `src/fonts/` via
   `next/font/local`, never `next/font/google`: it downloads inside `next build`).
3. **Surfaces in order**: header/footer → homepage sections → product card +
   grid → product page → cart. Keep each step compiling.
4. **Micro-details**: hover states, loading states, one signature
   interaction. Wrap all motion in `prefers-reduced-motion` guards.
5. **Verify** (mandatory): `pnpm exec tsc --noEmit` = 0, then `pnpm dev` and
   drive home → product → add-to-cart → cart in a real browser, moving between
   pages by CLICKING the header, footer and cart links (a full page reload on
   any click is a raw `<a href>`: switch it to `SmartLink`), and on the cart
   tapping `+` five times fast (the quantity must land right and never jump
   back). Screenshot desktop (1440) AND mobile (390). For RTL locales check
   anchoring and arrow directions. Then run the behaviour check on a phone
   viewport and a slow network:
   `npm run verify:storefront -- --url http://localhost:3000 --viewport 390x844 --slow`
   (add `--locale he-IL` for a Hebrew store; first time only
   `npm i -D playwright && npx playwright install chromium`). A FAIL exits with
   code 1: fix the cause, never edit the script or skip it. Fix what looks off or
   fails before reporting.

Report with: the direction chosen, what changed, screenshots, and anything
that needs merchant input (e.g. brand name, logo, photography).
