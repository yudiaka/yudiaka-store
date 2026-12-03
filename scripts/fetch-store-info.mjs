/* eslint-disable no-console */
/**
 * Setup script: fetches store info from Brainerce using the sales channel id
 * and saves NEXT_PUBLIC_STORE_NAME and NEXT_PUBLIC_STORE_CURRENCY to .env.local.
 *
 * Run: node scripts/fetch-store-info.mjs   (npm run setup)
 *
 * `npm run connect` runs this automatically after writing the channel id, so
 * a store scaffolded with `--defer-connection` stops calling itself by its
 * directory name the moment it is connected. Run it again whenever the store
 * is renamed or changes currency in the dashboard.
 *
 * ⛔ NEXT_PUBLIC_* values are inlined into the bundle at BUILD time. Writing
 * them here changes nothing that is already built: rebuild (`npm run build`)
 * before deploying, and restart a running dev server. The storefront prefers
 * the live store name and currency from the API wherever it can (server
 * components, metadata, JSON-LD); these values are the fallback the client
 * bundle carries for the moments before that data arrives.
 *
 * Values are read and written through ./env-file.mjs, which mirrors the
 * scaffolder's own encoding — see that file before changing how a line looks.
 *
 * Exits through `process.exitCode`, never `process.exit()`: on Node 24 /
 * Windows an exit called right after a `fetch` response trips a libuv
 * assertion (`UV_HANDLE_CLOSING`, exit 127) instead of the intended code.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { getVar, setVar } from './env-file.mjs';

const envPath = join(process.cwd(), '.env.local');

/** Returns the process exit code. */
async function main() {
  if (!existsSync(envPath)) {
    console.error(
      '❌  .env.local not found. Create it first with NEXT_PUBLIC_BRAINERCE_SALES_CHANNEL_ID set.'
    );
    return 1;
  }

  const envContent = readFileSync(envPath, 'utf-8');

  // Read either env var name. The new one is preferred; the old one is a soft
  // alias kept for backwards compatibility — the SDK accepts both.
  const connectionId =
    getVar(envContent, 'NEXT_PUBLIC_BRAINERCE_SALES_CHANNEL_ID') ||
    getVar(envContent, 'NEXT_PUBLIC_BRAINERCE_CONNECTION_ID');
  const apiUrl = (
    process.env.BRAINERCE_API_URL ||
    getVar(envContent, 'BRAINERCE_API_URL') ||
    'https://api.brainerce.com'
  ).replace(/\/$/, '');

  if (!connectionId) {
    console.error('❌  NEXT_PUBLIC_BRAINERCE_SALES_CHANNEL_ID is not set in .env.local');
    return 1;
  }
  if (connectionId.startsWith('vc_REPLACE_ME')) {
    console.error(
      '❌  .env.local still holds the placeholder id from --defer-connection. Run `npm run connect` first.'
    );
    return 1;
  }

  console.log(`Fetching store info for sales channel: ${connectionId} ...`);

  let storeInfo;
  try {
    // /api/vc/* enforces an Origin check: TEST channels accept local/tunnel
    // hosts, LIVE channels require the configured domain. Prefer an explicitly
    // configured site URL (the real domain for a LIVE store); localhost is only
    // a last resort, and it is correct here in a way it is NOT correct at
    // runtime — this script runs on the developer's own machine, not on the
    // host the storefront is deployed to.
    const siteUrl =
      process.env.SITE_URL ||
      getVar(envContent, 'SITE_URL') ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      getVar(envContent, 'NEXT_PUBLIC_SITE_URL') ||
      'http://localhost:3000';
    // Bounded: `npm run connect` runs this in agent shells with no TTY, where a
    // hung request never gets a Ctrl-C.
    const res = await fetch(`${apiUrl}/api/vc/${encodeURIComponent(connectionId)}/info`, {
      headers: { Origin: siteUrl },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      console.error(`❌  API returned ${res.status}: ${await res.text()}`);
      return 1;
    }
    storeInfo = await res.json();
  } catch (err) {
    console.error(`❌  Failed to reach ${apiUrl}: ${err.message}`);
    return 1;
  }

  const name = storeInfo.name;
  const currency = storeInfo.currency;

  if (!name) {
    console.error('❌  Store info response has no `name` field:', storeInfo);
    return 1;
  }
  // Currency is NOT NULL in the backend schema — a response without it
  // is a real backend bug, not a "use the default" signal. Fail loud rather
  // than silently leaving the env stale (which would bake the previous
  // value into the next client bundle build).
  if (!currency) {
    console.error('❌  Store info response has no `currency` field:', storeInfo);
    return 1;
  }

  let updated = envContent;
  updated = setVar(updated, 'NEXT_PUBLIC_STORE_NAME', name);
  updated = setVar(updated, 'NEXT_PUBLIC_STORE_CURRENCY', currency);

  writeFileSync(envPath, updated, 'utf-8');

  console.log(`✓ NEXT_PUBLIC_STORE_NAME=${name}`);
  console.log(`✓ NEXT_PUBLIC_STORE_CURRENCY=${currency}`);
  console.log('');
  console.log('Done. These are NEXT_PUBLIC_* values, inlined at build time:');
  console.log('  - restart the dev server (`npm run dev`) to see them locally;');
  console.log('  - run `npm run build` before deploying, or the deployed bundle keeps the old ones.');
  return 0;
}

process.exitCode = await main();
