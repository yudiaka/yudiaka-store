// Re-export the platform-maintained payment URL allowlist from the SDK.
//
// Why a re-export and not a direct import everywhere: keeping a stable
// `@/core/lib/safe-redirect` import path means future SDK API changes (e.g. an
// `extraHosts` rename) only need editing here, and merchants don't have to
// touch every component that does payment redirects. It also leaves a clear
// place to plug in store-specific extras (custom self-hosted PSP) without
// scattering option objects across components.
//
// The allowlist itself now lives in the `brainerce` package — running
// `npm update brainerce` picks up new payment providers and platform
// embed domains automatically.

import {
  isAllowedPaymentUrl as sdkIsAllowedPaymentUrl,
  safePaymentRedirect as sdkSafePaymentRedirect,
} from 'brainerce';

// Dev-only: allow http://localhost|127.0.0.1 so the local storefront can
// iframe the local backend's embed proxy. Inlined to a literal at build time
// by Next.js, so the allow path is stripped from production bundles.
const allowLocalhost = process.env.NODE_ENV !== 'production';

export function isAllowedPaymentUrl(url: string): boolean {
  return sdkIsAllowedPaymentUrl(url, { allowLocalhost });
}

export function safePaymentRedirect(url: string): void {
  sdkSafePaymentRedirect(url, { allowLocalhost });
}

// CUID format used by Prisma for Checkout.id — c + 24 lowercase alphanumeric chars.
// Allow a small range to tolerate cuid2 (slightly different length).
const CHECKOUT_ID_RE = /^c[a-z0-9]{20,30}$/;

export function isValidCheckoutId(id: unknown): id is string {
  return typeof id === 'string' && CHECKOUT_ID_RE.test(id);
}
