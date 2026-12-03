import localFont from 'next/font/local';

// Frank Ruhl Libre (Hebrew serif, the atelier display face): hebrew + latin subsets merged
// into one variable file (wght 400-700), exposed as --font-serif. Self-hosted so `next build`
// never has to reach Google Fonts. SIL Open Font License: see OFL.txt.
// The exported name is the font-family name next/font/local writes into the CSS, so it must be unique per
// font: two fonts both exported as `font` would be one family and the later @font-face would win.
export const frankRuhlLibre = localFont({
  src: './frank-ruhl-libre-latin-hebrew-wght.woff2',
  weight: '400 700',
  display: 'swap',
  variable: '--font-serif',
  adjustFontFallback: 'Times New Roman',
});
