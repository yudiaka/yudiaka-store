import { sanitizeProduct } from './sanitizer';

/**
 * Sanitizer for product descriptions (the tighter allow-list, no inline style). Same name and signature as before; the
 * implementation lives in `./sanitizer` (no DOM, so it also runs on Cloudflare Workers).
 */
export function sanitizeProductHtml(html: string): string {
  return sanitizeProduct(html);
}
