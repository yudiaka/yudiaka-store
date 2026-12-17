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
 * Default share image, for pages that have no image of their own. Spread into `openGraph`.
 * English: a static card with the English name. Hebrew: the card drawn by app/share-card.
 */
export function shareImage(locale: string | undefined) {
  const image =
    locale === 'en'
      ? { url: '/media/share-en.jpg', alt: STORE_NAME_EN }
      : { url: '/share-card', alt: "יהודל'ה יודיאקה" };
  return { images: [{ ...image, width: 1200, height: 630 }] };
}

export function localizeStoreInfo<T extends { name?: string; metaDescription?: string | null }>(
  info: T,
  locale: string | undefined
): T {
  if (locale !== 'en') return info;
  return { ...info, name: STORE_NAME_EN, metaDescription: META_DESCRIPTION_EN };
}
