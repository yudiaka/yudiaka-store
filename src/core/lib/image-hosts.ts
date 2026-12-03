/**
 * Single source of truth for which hostnames Brainerce serves optimized
 * (CDN-hosted, WebP) images from. Shared between `next.config.ts`
 * (`images.remotePatterns`) and `CdnImage` (per-instance `unoptimized`
 * fallback) so the two lists can't drift apart.
 */
export const OPTIMIZED_IMAGE_HOSTS = ['cdn.brainerce.com'];
