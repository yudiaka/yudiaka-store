import localFont from 'next/font/local';

// Assistant (clean Hebrew grotesque, the atelier body face): hebrew + latin subsets merged
// into one variable file (wght 400-700), exposed as --font-sans. Self-hosted so `next build`
// never has to reach Google Fonts. SIL Open Font License: see OFL.txt.
// The exported name is the font-family name next/font/local writes into the CSS, so it must be unique per
// font: two fonts both exported as `font` would be one family and the later @font-face would win.
export const assistant = localFont({
  src: './assistant-latin-hebrew-wght.woff2',
  weight: '400 700',
  display: 'swap',
  variable: '--font-sans',
  adjustFontFallback: 'Arial',
});
