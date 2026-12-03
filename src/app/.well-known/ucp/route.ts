/**
 * Google UCP profile: GET /.well-known/ucp
 *
 * Google's Universal Cart reads this document, on the merchant's own domain, to
 * learn where to send a shopper's cart (the Cart Transfer service endpoint) and
 * which UCP capabilities this store offers.
 *
 * The document comes from `getStoreInfo().ucp.profile` and is served VERBATIM. The
 * backend builds it, not this file, because a scaffolded store is a copy that
 * never updates: the endpoint host, the protocol version and the declared
 * capabilities must stay changeable on the server. Do not edit, merge or add to
 * it here. Google requires the declared capabilities to match, exactly, what the
 * merchant selected in Merchant Center.
 *
 * 404 while Google Cart Transfer is off for this sales channel (the field is
 * absent), which is the normal state of a store that never turned it on. A backend
 * that cannot be reached is a 503, not a 404: "UCP is off" and "could not ask" must
 * not look the same to Google.
 *
 * Google's requirements for this URL, which is why it is a route and not a static
 * file: public and unauthenticated, `application/json`, HTTPS, NO redirect (so
 * www and apex must both answer, not forward), and `Cache-Control: public` with
 * `max-age` of at least 60 seconds.
 *
 * It is deliberately NOT part of `pickPublicStoreInfo` / `PublicStoreInfo`: that
 * projection is serialized into the HTML of every page, and nothing but this route
 * needs the profile.
 */
import { getServerClient } from '@/core/lib/brainerce.server';

export const revalidate = 300;

export async function GET() {
  let info: unknown;
  try {
    const client = await getServerClient();
    info = await client.getStoreInfo();
  } catch {
    return new Response(null, { status: 503, headers: { 'Retry-After': '30' } });
  }

  // Read through a local shape on purpose: a store pinned to an SDK older than the
  // one that added `StoreInfo.ucp` must still compile, and just answer 404.
  const profile = (info as { ucp?: { profile?: unknown } } | null)?.ucp?.profile;
  if (!profile || typeof profile !== 'object') return new Response(null, { status: 404 });

  return new Response(JSON.stringify(profile), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
}
