/**
 * The store's category map, keyed to the category slugs that exist in the
 * Brainerce dashboard (Catalog → Categories). Labels are message keys in the
 * `judaica` namespace of messages/. Used by the header menu and the homepage
 * "shop by category" grid; when the merchant configures a header menu in the
 * dashboard, the header uses that instead.
 */
export type CatIcon =
  | 'scroll'
  | 'box'
  | 'wine'
  | 'package'
  | 'book'
  | 'sparkles'
  | 'circle'
  | 'shirt'
  | 'spline'
  | 'flame'
  | 'apple'
  | 'tent'
  | 'gift'
  | 'layers'
  | 'palette';

export interface CatLink {
  slug: string;
  labelKey: string;
  icon: CatIcon;
}

export interface CatGroup {
  slug: string;
  titleKey: string;
  navKey: string;
  items: CatLink[];
}

export const categoryHref = (slug: string) => `/category/${slug}`;

export const CATEGORY_GROUPS: CatGroup[] = [
  {
    slug: 'creations',
    titleKey: 'groupCreations',
    navKey: 'groupCreations',
    items: [
      { slug: 'parchment', labelKey: 'catParchment', icon: 'scroll' },
      { slug: 'paintings', labelKey: 'catPaintings', icon: 'palette' },
      { slug: 'concrete', labelKey: 'catConcrete', icon: 'box' },
      { slug: 'judaica', labelKey: 'catJudaica', icon: 'wine' },
    ],
  },
  {
    slug: 'stam',
    titleKey: 'groupStam',
    navKey: 'navStam',
    items: [
      { slug: 'tefillin', labelKey: 'catTefillin', icon: 'package' },
      { slug: 'mezuzot', labelKey: 'catMezuzot', icon: 'layers' },
      { slug: 'megillot', labelKey: 'catMegillot', icon: 'book' },
      { slug: 'ketoret', labelKey: 'catKetoret', icon: 'sparkles' },
    ],
  },
  {
    slug: 'tashmishei-kedusha',
    titleKey: 'groupHoly',
    navKey: 'navHoly',
    items: [
      { slug: 'kippot', labelKey: 'catKippot', icon: 'circle' },
      { slug: 'tallitot', labelKey: 'catTallitot', icon: 'shirt' },
      { slug: 'tzitzit', labelKey: 'catTzitzit', icon: 'spline' },
      { slug: 'ptilot', labelKey: 'catPtilot', icon: 'flame' },
      { slug: 'batim', labelKey: 'catBatim', icon: 'box' },
    ],
  },
  {
    slug: 'chagim',
    titleKey: 'groupHolidays',
    navKey: 'navHolidays',
    items: [
      { slug: 'rosh-hashana', labelKey: 'catRoshHashana', icon: 'apple' },
      { slug: 'sukkot', labelKey: 'catSukkot', icon: 'tent' },
      { slug: 'hanukkah', labelKey: 'catHanukkah', icon: 'flame' },
      { slug: 'purim', labelKey: 'catPurim', icon: 'gift' },
      { slug: 'pesach', labelKey: 'catPesach', icon: 'wine' },
    ],
  },
];

/** Top-level links shown flat in the header, before the dropdown groups. */
export const FLAT_NAV: { href: string; labelKey: string }[] = [
  { href: '/', labelKey: 'navHome' },
  { href: '/products', labelKey: 'navShop' },
  { href: categoryHref('parchment'), labelKey: 'navParchment' },
  { href: categoryHref('paintings'), labelKey: 'navPaintings' },
  { href: categoryHref('concrete'), labelKey: 'navConcrete' },
  { href: categoryHref('judaica'), labelKey: 'navJudaica' },
];
