/**
 * Which backend paths the same-origin BFF proxy (`app/api/store/[...path]/route.ts`) will forward.
 *
 * The proxy attaches the shopper's token (httpOnly cookie) to whatever it forwards, so it must never be
 * a general passthrough to the Brainerce API: a path outside this list used to reach the backend as is
 * (`/health` answered with infrastructure status, `/super-admin/me` reached the platform admin guard,
 * any other storefront's `vc_*` channel was reachable with this shopper's session).
 *
 * Exactly what the SDK in `proxyMode` calls (`baseUrl: '/api/store'`):
 *   - `api/vc/<THIS storefront's channel id>/...`   every storefront read and write;
 *   - `api/storefront-bot/<THIS channel id>/...`    the shopper assistant (session, chat, approvals);
 *   - `api/oauth/customer/exchange`                 the social-login code exchange;
 *   - `api/loyalty/embed/...`                       the loyalty widget iframe.
 * Anything else answers 404 from the proxy itself, without a backend call.
 *
 * ⛔ A check on the SEGMENTS is not a check on the URL that gets fetched. The proxy joins the segments
 * into a URL string and `new URL` then resolves it: a segment that is a dot segment (`..`, `%2e%2e`,
 * `.%2e`) or carries a delimiter (`?`, `#`, `;`, `\`, an encoded slash) makes the URL resolve to a
 * DIFFERENT path than the one that was allowlisted (`vc/<channel>/../../super-admin/me`). So this file
 * does three things: (a) decodes each segment once and refuses any that is not a plain path segment,
 * (b) percent-encodes every segment when it builds the URL, and (c) re-reads the built URL and requires
 * its origin and its path to be exactly what was allowlisted. `buildAllowedBackendUrl` is the only thing the proxy should call.
 */

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const DELIMITERS = /[%?#;\\/]/;
// A dot segment, however it is spelled: `.`, `..`, `%2e`, `.%2E` ... (any mix of dots and encoded dots).
const DOT_SEGMENT = /^(\.|%2e)+$/i;

/** A segment that can only ever mean itself in a URL path. */
export function isPlainPathSegment(segment: string): boolean {
  if (typeof segment !== 'string' || segment.length === 0 || segment.length > 200) return false;
  if (DOT_SEGMENT.test(segment)) return false;
  if (DELIMITERS.test(segment)) return false;
  if (CONTROL_CHARS.test(segment)) return false;
  return true;
}

export function isAllowedBackendPath(segments: readonly string[], salesChannelId: string): boolean {
  if (!segments.every(isPlainPathSegment)) return false;
  if (segments.length < 2 || segments[0] !== 'api') return false;
  const [, area, second, third] = segments;

  if (area === 'vc' || area === 'storefront-bot') {
    return !!salesChannelId && second === salesChannelId;
  }
  if (area === 'oauth') {
    return segments.length === 4 && second === 'customer' && third === 'exchange';
  }
  if (area === 'loyalty') {
    return second === 'embed' && segments.length >= 4;
  }
  return false;
}

/**
 * The backend URL for an allowlisted path, or `null` when the path is not allowed or the URL does not
 * resolve to exactly what was allowlisted. The query string is the caller's to add afterwards.
 */
export function buildAllowedBackendUrl(
  backendBase: string,
  rawSegments: readonly string[],
  salesChannelId: string
): URL | null {
  // Independent of whether the framework hands the segments over decoded or still percent-encoded
  // (a Hebrew slug arrives as `%D7%A9...` in some versions): decode each ONCE, and judge the decoded
  // value. A double-encoded payload (`%252e%252e`) decodes to `%2e%2e`, which still holds a `%` and
  // is refused; `%2e%2e` decodes to `..` and is refused.
  const segments: string[] = [];
  for (const raw of rawSegments) {
    try {
      segments.push(decodeURIComponent(raw));
    } catch {
      return null;
    }
  }
  if (!isAllowedBackendPath(segments, salesChannelId)) return null;

  let base: URL;
  let url: URL;
  try {
    base = new URL(backendBase);
    url = new URL(
      `${backendBase.replace(/\/+$/, '')}/${segments.map(encodeURIComponent).join('/')}`
    );
  } catch {
    return null;
  }
  if (url.origin !== base.origin || url.search !== '' || url.hash !== '') return null;

  // Re-read what `new URL` made of it: the same path, segment for segment, and the decoded segments
  // must pass the allowlist again.
  const basePath = base.pathname.replace(/\/+$/, '');
  if (!url.pathname.startsWith(`${basePath}/`)) return null;
  const resolved = url.pathname.slice(basePath.length + 1).split('/');
  if (resolved.length !== segments.length) return null;
  const encoded = segments.map(encodeURIComponent);
  if (!resolved.every((part, i) => part === encoded[i])) return null;
  let decoded: string[];
  try {
    decoded = resolved.map(decodeURIComponent);
  } catch {
    return null;
  }
  return isAllowedBackendPath(decoded, salesChannelId) ? url : null;
}
