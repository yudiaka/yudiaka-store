import type { CategoryDetail } from 'brainerce';
import { buildCollectionPageJsonLd, buildBreadcrumbJsonLd } from 'brainerce';
import { getNonce } from '@/core/lib/nonce';
import { getCanonicalSiteUrl } from '@/core/lib/site-url';

interface CategoryJsonLdProps {
  category: CategoryDetail;
  url: string;
  /**
   * The BreadcrumbList trail, absolute URLs, last item = this category. Pass the
   * SAME items the page renders as its visible breadcrumb. Names come from the
   * message files, never hardcoded here.
   */
  breadcrumbs: Array<{ name: string; url: string }>;
}

/**
 * CollectionPage + BreadcrumbList structured data for a category (collection)
 * landing page. NEVER emit Product markup on a listing page — Google's Product
 * rich results are single-product only (see ProductJsonLd for PDPs).
 *
 * Uses the SDK builders for the schema shape, but renders the <script> here so
 * we can attach the CSP nonce (the SDK's jsonLdScriptProps can't).
 */
export async function CategoryJsonLd({ category, url, breadcrumbs }: CategoryJsonLdProps) {
  const nonce = await getNonce();
  const baseUrl = await getCanonicalSiteUrl();

  const collectionJsonLd = buildCollectionPageJsonLd(category, { siteUrl: baseUrl, path: url });

  // Breadcrumb: Home → ancestor categories → this category, as the page shows it.
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(breadcrumbs);

  return (
    <>
      <script
        type="application/ld+json"
        nonce={nonce}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(collectionJsonLd) }}
      />
      <script
        type="application/ld+json"
        nonce={nonce}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
    </>
  );
}

// Escape `<`, `>`, `&` so merchant-authored category copy can't break out of
// the <script> element or inject HTML.
function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}
