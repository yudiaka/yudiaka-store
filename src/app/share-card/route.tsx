import { ImageResponse } from 'next/og';
import { fetchStoreInfo } from '@/core/lib/brainerce.server';
import { resolveStoreName } from '@/core/lib/store-name';
import { brandLogo } from '@/core/lib/store-info';

/**
 * A plain route and not Next's `opengraph-image` file convention on purpose: the convention
 * overrides the per-language image set in the root layout (see `shareImage()`).
 *
 * Default Open Graph card for every Hebrew page that doesn't set its own og:image
 * (home, /products, /faq, /contact, content pages without an OG image).
 * Product / category / blog pages override this with their real images.
 *
 * Without this file, any page lacking an image gets NO social card at all —
 * a bare-domain link in WhatsApp/Facebook/X renders as plain text.
 */
const size = { width: 1200, height: 630 };

/**
 * Satori (the OG renderer) ships a Latin-only default font, so a Hebrew store name would render as
 * tofu. Noto Sans Bold (Latin) and Noto Sans Hebrew Bold ship WITH the store (src/fonts/og/, SIL OFL,
 * static woff because Satori cannot read woff2 or variable fonts) and are read from disk at
 * request time: no request to Google Fonts, so a build container without outbound network renders
 * the same card. Both are registered under one name and Satori falls back glyph by glyph. Any other
 * script (Arabic, Cyrillic) is still filled in by Next's own dynamic font loader, at request time.
 */
async function loadFonts(): Promise<{ latin: ArrayBuffer; hebrew: ArrayBuffer } | null> {
  try {
    const [latin, hebrew] = await Promise.all([
      fetch(new URL('../../fonts/og/noto-sans-latin-700.woff', import.meta.url)).then((r) =>
        r.arrayBuffer()
      ),
      fetch(new URL('../../fonts/og/noto-sans-hebrew-700.woff', import.meta.url)).then((r) =>
        r.arrayBuffer()
      ),
    ]);
    return { latin, hebrew };
  } catch {
    return null;
  }
}

// Basic Latin through Latin Extended-B (U+0020–U+024F) plus whitespace, punctuation, and digits —
// the coverage of Satori's bundled default font.
const LATIN_ONLY = /^[ -ɏ\s\p{P}\p{N}]*$/u;

/**
 * Satori decodes PNG and JPEG only, and it throws (so the route answers 500) on anything else. Merchants upload WebP
 * logos, sometimes under a .png name, so the extension proves nothing: read the magic bytes and hand Satori a data URI,
 * or no logo at all (the card is still drawn, just without it).
 */
async function loadLogo(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { cache: 'force-cache' });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if (!isPng && !isJpeg) return null;
    return `data:${isPng ? 'image/png' : 'image/jpeg'};base64,${Buffer.from(bytes).toString('base64')}`;
  } catch {
    return null;
  }
}

export async function GET() {
  const info = await fetchStoreInfo();
  // Live name first, then the build-time NEXT_PUBLIC_STORE_NAME, then the
  // scaffold literal — the card must never read a stale baked name while the
  // <title> next to it reads the live one.
  const name = resolveStoreName(info);
  const description = info?.metaDescription?.trim() || '';
  const logo = await loadLogo(brandLogo(info));

  const text = `${name} ${description}`.trim();
  const fonts = text ? await loadFonts() : null;
  // Default font covers Latin only — if the font files could not be read and the text
  // needs more coverage, drop the text instead of rendering tofu.
  const canRenderText = Boolean(text) && (fonts !== null || LATIN_ONLY.test(text));

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 32,
        background: 'linear-gradient(135deg, #111113 0%, #1c1c22 55%, #26262e 100%)',
        color: '#fafafa',
      }}
    >
      {logo ? (
        <img src={logo} alt="" style={{ maxHeight: 220, maxWidth: 520, objectFit: 'contain' }} />
      ) : null}
      {canRenderText && name ? (
        <div
          style={{
            display: 'flex',
            fontSize: logo ? 56 : 84,
            fontWeight: 700,
            textAlign: 'center',
            maxWidth: 1000,
          }}
        >
          {name}
        </div>
      ) : null}
      {canRenderText && description ? (
        <div
          style={{
            display: 'flex',
            fontSize: 32,
            color: '#a1a1aa',
            textAlign: 'center',
            maxWidth: 960,
          }}
        >
          {description.length > 120 ? `${description.slice(0, 119)}…` : description}
        </div>
      ) : null}
    </div>,
    {
      ...size,
      ...(fonts
        ? {
            fonts: [
              {
                name: 'Noto Sans',
                data: fonts.latin,
                weight: 700 as const,
                style: 'normal' as const,
              },
              {
                name: 'Noto Sans',
                data: fonts.hebrew,
                weight: 700 as const,
                style: 'normal' as const,
              },
            ],
          }
        : {}),
    }
  );
}
