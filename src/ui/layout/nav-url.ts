/**
 * Dashboard nav items default to CMS-page URLs (`/pages/<slug>`), but this
 * storefront ships dedicated routes for some of those destinations. Remap the
 * known slugs so merchant nav always lands on the richer page instead of a
 * thin (or missing) CMS page. Unknown URLs pass through untouched.
 */
const ROUTE_ALIASES: Record<string, string> = {
  '/pages/contact': '/contact',
  '/pages/faq': '/faq',
};

export function resolveNavUrl(url: string): string {
  return ROUTE_ALIASES[url] ?? url;
}
