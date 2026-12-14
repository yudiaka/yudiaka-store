import type { StoreInfo } from 'brainerce';
import { locales as APP_LOCALES } from '@/i18n';

/**
 * The subset of {@link StoreInfo} that is safe to serialize into the
 * server-rendered HTML / RSC payload. Sales-channel-only operational fields
 * (channel name, connection status, allowed API scopes, sandbox flags,
 * internal cuids) are intentionally omitted — they leak operational state to
 * crawlers and have no role in storefront rendering. The one deliberate
 * exception is `channelLogo`: the merchant uploads it to be shown, it is a
 * public image URL, and it renders nothing about the channel's internals.
 *
 * Uses indexed access on `StoreInfo` for nested types (`upsell`, `i18n`) so
 * this stays automatically in sync with the SDK without depending on those
 * sub-types being exported individually.
 */
export interface PublicStoreInfo {
  name: string;
  currency: string;
  language: string;
  metaDescription?: string | null;
  logo?: string | null;
  /**
   * The sales channel's own picture, when the merchant set one under the channel's settings.
   * Distinct from `logo` (the STORE logo): show `channelLogo ?? logo`, or call
   * {@link brandLogo}, rather than reading either alone.
   */
  channelLogo?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  socialLinks?: Record<string, string> | null;
  requireEmailVerification?: boolean;
  /**
   * Whether the merchant made the birthday mandatory at registration on this
   * sales channel. Render the signup form's month and day fields as required
   * when true and block the submit while either is empty, because the backend
   * rejects a register call without both with HTTP 400. Absent means optional.
   * Nothing else in the storefront enforces it, so treat it purely as a
   * rendering hint.
   */
  requireBirthday?: boolean;
  upsell?: StoreInfo['upsell'];
  i18n?: StoreInfo['i18n'];
  /** Real flat-rate/free shipping zones — feeds Product JSON-LD `shippingDetails`. Public by design (merchants display shipping rates openly). */
  shipping?: StoreInfo['shipping'];
  /**
   * Marketing tag ids (GA4 / GTM / Meta / TikTok) resolved from the apps the
   * merchant connected in the Brainerce dashboard. Public by design — these
   * ids appear in the page source of every storefront that runs a tag, and the
   * backend format-validates them before serving. Consumed by
   * `<TrackingBootstrap>`; nothing else should read them.
   */
  tracking?: StoreInfo['tracking'];
  /**
   * SEO surface: IndexNow key (served at /indexnow-key.txt) and the Google
   * site-verification token (rendered as a meta tag in the root layout so the
   * merchant can verify the domain in Search Console / claim it in Merchant
   * Center). Both public by protocol design.
   */
  seo?: StoreInfo['seo'];
  /**
   * Whether this sales channel offers a back-in-stock alert on a sold-out
   * product. Read by `/products/[slug]` and passed into
   * `<ProductClientSection stockAlertsEnabled={...}>`.
   *
   * ⛔ It was READ before it was PICKED, so it arrived as `undefined` on every
   * storefront and the page also failed `tsc --noEmit` out of the box. If you
   * add a consumer of a StoreInfo field, add it to the projection below in the
   * same change or it silently resolves to undefined.
   */
  stockAlertsEnabled?: boolean;
  /**
   * Whether the merchant has product reviews switched on. `false` means render
   * no reviews UI at all: not the section, not the star rating on a product
   * card, and no `aggregateRating` in the structured data. Absent means ON (an
   * older backend sends no flag) — read it through {@link reviewsAreOn}, never
   * with a bare truthiness check, or an old backend silently hides every review.
   */
  reviewsEnabled?: boolean;
  /**
   * IANA timezone the store operates in (e.g. "Asia/Jerusalem"). The checkout
   * date/time custom fields evaluate availability against THIS, never the
   * shopper's browser timezone. Same story as above: read but not picked.
   */
  timezone?: string;
}

/**
 * Project a raw {@link StoreInfo} response from the backend onto the
 * {@link PublicStoreInfo} shape. Anything not listed here never reaches the
 * browser. Add a field here only after confirming it is non-sensitive and
 * required by a storefront-side consumer.
 */
export function pickPublicStoreInfo(raw: StoreInfo): PublicStoreInfo {
  return {
    name: raw.name,
    currency: raw.currency,
    language: raw.language,
    metaDescription: raw.metaDescription ?? null,
    logo: raw.logo ?? null,
    // `brainerce` 3.11.0 declares `channelLogo` on StoreInfo; an older pin does not, so widen the
    // type here. The platform already sends the field, and this cast goes away when the pin passes 3.11.0.
    channelLogo: (raw as StoreInfo & { channelLogo?: string | null }).channelLogo ?? null,
    contactEmail: raw.contactEmail ?? null,
    contactPhone: raw.contactPhone ?? null,
    socialLinks: raw.socialLinks ?? null,
    requireEmailVerification: raw.requireEmailVerification,
    requireBirthday: raw.requireBirthday,
    upsell: raw.upsell,
    // Only the languages this storefront actually serves (he + en). The store may list more, but
    // /es, /fr ... have no pages, so hreflang tags and the sitemap must never name them.
    i18n: raw.i18n
      ? {
          ...raw.i18n,
          supportedLocales: (raw.i18n.supportedLocales ?? []).filter((l: string) =>
            (APP_LOCALES as readonly string[]).includes(l)
          ),
        }
      : raw.i18n,
    shipping: raw.shipping,
    tracking: raw.tracking,
    seo: raw.seo,
    stockAlertsEnabled: raw.stockAlertsEnabled,
    // `brainerce` 3.9.0 declares `reviewsEnabled` on StoreInfo; the pinned SDK is
    // older, so widen the type here. The platform already sends the field, and
    // this cast goes away when the pin passes 3.9.0.
    reviewsEnabled: (raw as StoreInfo & { reviewsEnabled?: boolean }).reviewsEnabled,
    timezone: raw.timezone,
  };
}

/**
 * Whether to render reviews UI. Absent counts as ON: an older backend sends no
 * flag, and reviews are on by default. Only an explicit `false` hides them.
 */
export function reviewsAreOn(info: Pick<PublicStoreInfo, 'reviewsEnabled'> | null | undefined) {
  return info?.reviewsEnabled !== false;
}

/**
 * The picture to show as the brand: the channel's own logo when the merchant set one, otherwise
 * the store logo, otherwise null. A blank string counts as unset.
 */
export function brandLogo(
  info: Pick<PublicStoreInfo, 'channelLogo' | 'logo'> | null | undefined
): string | null {
  const pick = (v: string | null | undefined) => (typeof v === 'string' && v.trim() ? v : null);
  return pick(info?.channelLogo) ?? pick(info?.logo);
}
