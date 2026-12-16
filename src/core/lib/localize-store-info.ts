/**
 * The store's English name and description.
 *
 * Brainerce holds one store name and one meta description, both in Hebrew, so
 * the English site (/en) replaces them here. Hebrew pages are never touched.
 * Safe on the server and in client components.
 */
export const STORE_NAME_EN = 'Yehudale Judaica';

const META_DESCRIPTION_EN =
  'Yehudale Judaica – Mizmor LeToda and handmade Judaica on parchment, drawings and ritual items. A special Jewish gift. Home delivery or pickup in Ramat Shlomo, Jerusalem.';

/**
 * Share image for English pages that have no image of their own. Spread into `openGraph`:
 * an explicit `images` there wins over app/opengraph-image.tsx, which Hebrew pages keep.
 */
export function shareImage(locale: string | undefined) {
  if (locale !== 'en') return {};
  return {
    images: [{ url: '/media/share-en.jpg', width: 1200, height: 630, alt: STORE_NAME_EN }],
  };
}

export function localizeStoreInfo<T extends { name?: string; metaDescription?: string | null }>(
  info: T,
  locale: string | undefined
): T {
  if (locale !== 'en') return info;
  return { ...info, name: STORE_NAME_EN, metaDescription: META_DESCRIPTION_EN };
}
