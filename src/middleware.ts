
import { NextRequest, NextResponse } from 'next/server';
import { tokenCookieName } from '@/core/lib/auth-cookie';
import { classifyPath } from '@/core/lib/middleware-paths';

const TOKEN_COOKIE = tokenCookieName();

/** Routes that require customer authentication */
const PROTECTED_PATHS = ['/account'];

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

// The Brainerce AI chat widget streams chat directly from the browser, so the
// API origin must be allowed in connect-src (derived from env so local/staging
// setups work without editing this file).
function brainerceApiOrigin(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_BRAINERCE_API_URL || 'https://api.brainerce.com').origin;
  } catch {
    return 'https://api.brainerce.com';
  }
}

// Beacon/XHR endpoints for the merchant's marketing tags (GA4, GTM, Meta,
// TikTok). Only `connect-src` needs them: `script-src` runs with
// 'strict-dynamic', under which host allowlists are IGNORED and trust
// propagates from the nonce'd bundle to the tag scripts it injects — so
// adding hosts there would be dead config. Without these entries the tags
// load fine and then every hit is blocked, which fails silently: the
// dashboard shows a connected pixel and the ad platform records nothing.
//
// Fixed list, not read from store config: middleware cannot see which apps a
// merchant connected without a fetch on every request, and these are the same
// well-known vendor origins for every store.
const MARKETING_TAG_ORIGINS = [
  // Google (gtag.js, GTM, GA4 collect, Ads conversion pings)
  'https://www.googletagmanager.com',
  'https://www.google-analytics.com',
  'https://*.google-analytics.com',
  'https://*.analytics.google.com',
  'https://stats.g.doubleclick.net',
  'https://www.google.com',
  // Google Customer Reviews survey opt-in module (gapi's own bootstrap
  // requests, loaded from apis.google.com/js/platform.js). Only relevant if
  // the merchant enabled it in Apps → Google.
  'https://apis.google.com',
  // Meta pixel
  'https://connect.facebook.net',
  'https://www.facebook.com',
  // TikTok pixel
  'https://analytics.tiktok.com',
].join(' ');

function buildCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV === 'development';
  // Next dev uses webpack's eval-source-map devtool, which requires 'unsafe-eval'
  // to execute module code. Prod builds never eval, so this only loosens dev.
  const scriptSrc = isDev
    ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`
    : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`;
  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://cdn.meshulam.co.il",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    // ⛔ TODO if you enabled Google Customer Reviews: the survey dialog opens
    // in an iframe from a Google domain that has NOT been verified against a
    // live embed here (see the WP4 growth-plan writeup). Open your real
    // order-confirmation page with the widget enabled, watch DevTools →
    // Network for the frame request Google makes, and add that exact host
    // here. Do not guess a broad wildcard; a wrong or missing entry either
    // silently breaks the survey dialog or over-widens this policy.
    "frame-src 'self' https://meshulam.co.il https://*.meshulam.co.il https://grow.link https://*.grow.link https://grow.security https://*.grow.security https://creditguard.co.il https://*.creditguard.co.il https://js.stripe.com https://hooks.stripe.com https://pay.google.com https://secure.cardcom.solutions https://checkout.stripe.com https://www.paypal.com https://www.sandbox.paypal.com https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://*.brainerce.com",
    `connect-src 'self' ${brainerceApiOrigin()} https://api.brainerce.com https://*.meshulam.co.il https://grow.link https://*.grow.link https://*.grow.security https://pay.google.com https://*.stripe.com https://*.creditguard.co.il ${MARKETING_TAG_ORIGINS}`,
    "worker-src 'self' blob:",
    // 'self' (not 'none') so payment providers that render in an iframe
    // can redirect the iframe back to /payment-complete on the storefront
    // itself after a successful charge.
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    'upgrade-insecure-requests',
  ].join('; ');
}

function applyCspHeaders(response: NextResponse, nonce: string): NextResponse {
  response.headers.set('Content-Security-Policy', buildCsp(nonce));
  response.headers.set('x-nonce', nonce);
  return response;
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // CF-027: a dot does NOT mean "static file". Only API routes, Next internals, /.well-known/ and a
  // root-level dotted file (llms.txt, indexnow-key.txt, agents.md, robots.txt, favicon.ico) skip the
  // middleware. `/products/a.b` is a page and gets the CSP; a nested file such as `/images/a.jpg` or
  // `/blog/rss.xml` ('static') keeps its URL but still gets the CSP and the /account gate.
  // The rules live in core/lib/middleware-paths.ts and are pinned by scripts/check-middleware-paths.mjs.
  const kind = classifyPath(pathname);
  if (kind === 'skip') {
    return NextResponse.next();
  }

  const nonce = generateNonce();

  // Languages: Hebrew is unprefixed, English lives under /en. `/he/...` is the redundant
  // spelling of the default language and redirects to the clean URL.
  if (pathname === '/he' || pathname.startsWith('/he/')) {
    const clean = request.nextUrl.clone();
    clean.pathname = pathname.slice(3) || '/';
    return applyCspHeaders(NextResponse.redirect(clean, 308), nonce);
  }
  const isEnglish = pathname === '/en' || pathname.startsWith('/en/');
  const locale = isEnglish ? 'en' : 'he';
  const routePath = isEnglish ? pathname.slice(3) || '/' : pathname;

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('x-locale', locale);

  const isProtected = PROTECTED_PATHS.some((p) => routePath.startsWith(p));
  if (isProtected) {
    const token = request.cookies.get(TOKEN_COOKIE);
    if (!token?.value) {
      const loginUrl = new URL(isEnglish ? '/en/login' : '/login', request.url);
      return applyCspHeaders(NextResponse.redirect(loginUrl), nonce);
    }
  }

  if (isEnglish) {
    const target = request.nextUrl.clone();
    target.pathname = routePath;
    const rewritten = NextResponse.rewrite(target, { request: { headers: requestHeaders } });
    rewritten.headers.set('Content-Language', 'en');
    return applyCspHeaders(rewritten, nonce);
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  return applyCspHeaders(response, nonce);
}

export const config = {
  // Must stay a string literal (Next reads it statically), so it cannot import classifyPath. It excludes
  // exactly the 'skip' kinds that can be named by a pattern: /_next/, /api/, /.well-known/ and a ROOT-level
  // dotted file. A nested dotted path DOES run the middleware (CF-027); classifyPath decides what it does.
  // scripts/check-middleware-paths.mjs compiles this with Next's own compiler and fails on any drift.
  matcher: ['/((?!_next/|api/|\\.well-known/|[^/]+\\.[^/]+$).*)'],
};

