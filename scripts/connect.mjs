#!/usr/bin/env node
/**
 * Connect this storefront to a Brainerce sales channel, and optionally fill it
 * with a starter catalog.
 *
 * Run it when the build is finished, not before:
 *
 *   npm run connect
 *   npm run connect -- --seed-products '[{"name":"Burr Grinder","basePrice":389}]'
 *
 * WHY THIS IS A SEPARATE STEP. Nothing in a storefront's code depends on WHICH
 * store it points at — the pages, the routing, the cart, the checkout and every
 * SDK call are identical either way. Only one environment variable differs. So
 * a run scaffolded with `--defer-connection` builds the whole storefront
 * uninterrupted and comes here at the end, instead of stopping for an approval
 * before a single file exists.
 *
 * ⛔ WHY SEEDING LIVES HERE TOO. The approval leaves a short single-use grant on
 * /api/device-auth/seed keyed to the device code, and this script is the only
 * thing that holds that code. Seeding from here is also strictly better than
 * seeding at scaffold time: by now the storefront exists, so the products can
 * match what was actually built rather than what was guessed before any file
 * was written. Without this the deferred path could only ever produce an empty
 * store, and the merchant's first look at their own site is a blank grid.
 *
 * One click in a browser, and this writes the id into `.env.local`. A store and
 * a sales channel are created for you if you have neither.
 *
 * ⛔ NEVER PROMPTS. This is run by coding agents in shells with no TTY, where a
 * prompt does not fail — it hangs. Everything is printed and polled.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setVar } from './env-file.mjs';
import { markAgentDocsConnected } from './agent-docs.mjs';

const API_BASE = (process.env.BRAINERCE_API_URL || 'https://api.brainerce.com').replace(/\/$/, '');
const ENV_PATH = resolve(process.cwd(), '.env.local');
const KEYS = ['NEXT_PUBLIC_BRAINERCE_SALES_CHANNEL_ID', 'NEXT_PUBLIC_BRAINERCE_CONNECTION_ID'];
/** `setup`, resolved next to THIS file rather than from cwd, so it is found
 *  however the script was invoked. */
const FETCH_STORE_INFO = resolve(dirname(fileURLToPath(import.meta.url)), 'fetch-store-info.mjs');

// The seed route's own limits, mirrored here so a bad payload is refused before
// the grant is touched.
//
// ⛔ THIS IS A HAND-KEPT COPY of the limits the scaffolder (`create-brainerce-store`)
// itself uses; this file cannot import them, because it ships standalone into
// your project. When a limit moves, it moves in the scaffolder first and this
// follows. The Brainerce API's seed endpoint is what actually enforces them.
const SEED_MIN_PRODUCTS = 1;
const SEED_MAX_PRODUCTS = 20;
const SEED_MAX_NAME = 191;
const SEED_MAX_DESCRIPTION = 5000;
const SEED_FIELDS = ['name', 'basePrice', 'description'];

/**
 * Read `--seed-products <json>` from argv, or `BRAINERCE_SEED_PRODUCTS`.
 *
 * The environment variable is not a nicety: `npm run connect -- --seed-products '[...]'`
 * loses its quoting in PowerShell, which is the default shell for a large share
 * of the agents that run this, and a JSON array mangled into eight arguments
 * fails in a way nobody can read. The variable is the escape hatch for those.
 */
function readSeedArg(argv) {
  const flag = argv.indexOf('--seed-products');
  if (flag !== -1) return argv[flag + 1] ?? '';
  const inline = argv.find((a) => a.startsWith('--seed-products='));
  if (inline) return inline.slice('--seed-products='.length);
  return process.env.BRAINERCE_SEED_PRODUCTS ?? null;
}

/**
 * Parse and check the seed payload locally, before anything is sent.
 *
 * The seeding grant is single use and dies with the approval window, so a
 * payload the API would reject must never reach it: there is no second attempt
 * inside the run, and a second attempt would cost the user a second approval.
 * Every rule here is one the backend enforces anyway — this only moves the
 * refusal to a point where it is still free.
 *
 * The backend runs `forbidNonWhitelisted`, so ONE stray key (`sku`, `type`,
 * `images` are the ones agents reach for) rejects the entire request rather
 * than the row that carried it. That is why unknown keys are an error here and
 * not something quietly dropped.
 *
 * Returns `{ products }` or `{ error }`. Pure: no I/O, no process state.
 */
function parseSeedProducts(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return {
      error:
        '--seed-products was passed with no value. Give it a JSON array of products, quoted as one shell argument, or drop the flag entirely to connect without seeding.',
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      error: `--seed-products is not valid JSON (${error.message}). Pass the array as a single quoted argument, or put it in BRAINERCE_SEED_PRODUCTS if your shell keeps breaking the quoting.`,
    };
  }

  // A bare array is the documented shape. An object with a `products` key is
  // the body the seed route itself takes, and an agent copying from the route
  // reference will send that, so accept it rather than refusing a payload that
  // is right in every way that matters.
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray(parsed.products)
      ? parsed.products
      : null;

  if (!list) {
    return {
      error:
        '--seed-products must be a JSON array of products, or an object with a "products" array. A single product object on its own is not accepted; wrap it in an array.',
    };
  }
  if (list.length < SEED_MIN_PRODUCTS) {
    return {
      error:
        '--seed-products was an empty list. Seeding needs at least one product; if the user has not described what they sell, leave the flag off and build against the empty catalog.',
    };
  }
  if (list.length > SEED_MAX_PRODUCTS) {
    return {
      error: `--seed-products carries ${list.length} products and the limit is ${SEED_MAX_PRODUCTS}. This is a starter catalog, not an import: pick the ${SEED_MAX_PRODUCTS} that best show the store, and point the merchant at the dashboard or Apps > Browse > Migration Tool for the rest.`,
    };
  }

  const products = [];

  for (let i = 0; i < list.length; i += 1) {
    const entry = list[i];
    const at = `--seed-products product ${i + 1}`;

    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return {
        error: `${at} is not an object. Each entry looks like {"name":"...","basePrice":0}.`,
      };
    }

    const unknown = Object.keys(entry).filter((k) => !SEED_FIELDS.includes(k));
    if (unknown.length > 0) {
      return {
        error: `${at} carries ${unknown.map((k) => `"${k}"`).join(', ')}, which the seed route does not accept and will not ignore — one unknown key rejects the whole request. Only ${SEED_FIELDS.join(', ')} are allowed: no sku, no type, no options or variants, no categories, no images. Every seeded product lands as a simple, active product.`,
      };
    }

    if (typeof entry.name !== 'string' || entry.name.trim() === '') {
      return { error: `${at} has no usable "name". It must be a non-empty string.` };
    }
    if (entry.name.length > SEED_MAX_NAME) {
      return {
        error: `${at} ("${entry.name.slice(0, 40)}...") has a name of ${entry.name.length} characters and the limit is ${SEED_MAX_NAME}.`,
      };
    }

    if (!('basePrice' in entry)) {
      return {
        error: `${at} ("${entry.name}") has no "basePrice". Every seeded product needs one, as a number: {"name":"${entry.name}","basePrice":0} is the minimum shape.`,
      };
    }
    if (typeof entry.basePrice === 'string') {
      // The failure that actually happens: a price quoted as a string. The API
      // validates with @IsNumber(), which does not coerce, so "149" is refused.
      return {
        error: `${at} ("${entry.name}") has a "basePrice" quoted as text. Send ${entry.basePrice.trim() === '' ? '149' : entry.basePrice} without the quotes — the API does not coerce a quoted price, it rejects it.`,
      };
    }
    if (typeof entry.basePrice !== 'number' || !Number.isFinite(entry.basePrice)) {
      return {
        error: `${at} ("${entry.name}") has a "basePrice" that is not a number. It must be a plain finite number, not null, not a string and not an expression.`,
      };
    }
    if (entry.basePrice < 0) {
      return { error: `${at} ("${entry.name}") has a negative "basePrice".` };
    }

    if ('description' in entry) {
      if (typeof entry.description !== 'string') {
        return {
          error: `${at} ("${entry.name}") has a "description" that is not a string. Omit the key entirely rather than sending null.`,
        };
      }
      if (entry.description.length > SEED_MAX_DESCRIPTION) {
        return {
          error: `${at} ("${entry.name}") has a description of ${entry.description.length} characters and the limit is ${SEED_MAX_DESCRIPTION}.`,
        };
      }
    }

    const product = { name: entry.name, basePrice: entry.basePrice };
    if ('description' in entry) product.description = entry.description;
    products.push(product);
  }

  return { products };
}

/** Only ever hand the OS a URL on the host we asked. It arrives in a network
 *  response, so it is untrusted input on the way to a process launch. */
function openable(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    const base = new URL(API_BASE).hostname.replace(/^api(-staging)?\./, '');
    return url.hostname === base || url.hostname.endsWith(`.${base}`);
  } catch {
    return false;
  }
}

function openBrowser(url) {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  try {
    // No shell, argument array: the URL cannot become a command.
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Rewrite in place so hand-added variables survive. A blind overwrite here
 *  would silently drop a payment key someone pasted in an hour earlier.
 *
 *  Written through the same `setVar` as `setup`, so every line this project's
 *  scripts produce has one shape. A `vc_*` id is plain ASCII and would be safe
 *  bare, but two writers with two formats is how `setup` came to read the
 *  scaffolder's quotes as part of the URL. */
function writeEnv(connectionId) {
  let body = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, 'utf8') : '';
  for (const key of KEYS) body = setVar(body, key, connectionId);
  writeFileSync(ENV_PATH, body);
  // CLAUDE.md and AGENTS.md open with "Not connected yet" on a deferred scaffold.
  // Left alone they tell the next coding agent this store has no channel, and it
  // asks the user to connect it again.
  const docs = markAgentDocsConnected(dirname(ENV_PATH), connectionId);
  if (docs.length > 0) console.log(`Updated ${docs.join(' and ')}: the store is no longer "not connected".`);
}

/**
 * Pull the store's real name and currency into .env.local — the same thing
 * `npm run setup` does, run as a child so a failure there cannot take this
 * process (and the connection it just wrote) down with it. The script prints
 * its own diagnostics; only the outcome is needed here.
 *
 * Resolves to true when the values were written. Never throws, never hangs:
 * the child's one network call carries its own timeout.
 */
function refreshStoreInfo() {
  return new Promise((done) => {
    let child;
    try {
      child = spawn(process.execPath, [FETCH_STORE_INFO], { stdio: 'inherit' });
    } catch {
      done(false);
      return;
    }
    child.on('error', () => done(false));
    child.on('exit', (code) => done(code === 0));
  });
}

/**
 * The part people miss. NEXT_PUBLIC_* values are inlined into the bundle when
 * `next build` runs, so a build made before this connection carries the
 * placeholder name and USD for good, whatever .env.local says now. A store
 * scaffolded with `--defer-connection` shipped as "storefront" — the directory
 * name, in the title, the Open Graph card and Google's Organization entity —
 * for exactly this reason. Said unmissably, every time, on both outcomes.
 */
function printRebuildNotice(refreshed) {
  console.log('');
  if (refreshed) {
    console.log('  The store name and currency are now in .env.local.');
  } else {
    console.error('  ⛔ The store name and currency could NOT be fetched (see above). The connection');
    console.error('     id itself is written. Until this succeeds the storefront calls itself');
    console.error('     by its scaffold-time placeholder name. Run this once the API is reachable:');
    console.error('');
    console.error('       npm run setup');
  }
  console.log('');
  console.log('  ⛔ REBUILD REQUIRED. NEXT_PUBLIC_* values are baked into the bundle at build');
  console.log('     time, so anything built before this point still carries the placeholder');
  console.log('     name and currency. Before deploying run:');
  console.log('');
  console.log('       npm run build');
  console.log('');
  console.log('     and restart any running `npm run dev` so it re-reads .env.local.');
}

async function readError(res) {
  try {
    const body = await res.json();
    const message = body?.message;
    return Array.isArray(message) ? message.join('; ') : (message ?? `HTTP ${res.status}`);
  } catch {
    return `HTTP ${res.status}`;
  }
}

/**
 * Spend the seeding grant.
 *
 * ⛔ `deviceCode` is a 256-bit bearer credential and it stops here. It is the
 * poll credential as well as the seed credential, so anything that put it on
 * stdout or in a log would hand a reader inside the ten-minute window the
 * ability to seed this store. It is never printed and never interpolated into
 * an error string.
 *
 * Called once, with no retry. The route allows 5 requests a minute and the
 * grant is single use, so a retry after an ambiguous failure would report "that
 * window has closed" over a write that may well have landed.
 */
async function runSeed(deviceCode, products) {
  let res;
  try {
    res = await fetch(`${API_BASE}/api/device-auth/seed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceCode, products }),
    });
  } catch (error) {
    console.error('');
    console.error(`  Could not reach the seeding endpoint (${error.message}).`);
    console.error(
      '  The request may or may not have landed, so do not claim either way: check the catalog'
    );
    console.error(
      '  in the dashboard and add what is missing there. Do not run connect again to retry.'
    );
    return;
  }

  if (!res.ok) {
    const message = await readError(res);
    // A 400 from the route's own guard means the grant is gone. A 400 from the
    // validation pipe means the controller never ran and the grant is intact —
    // different facts, and telling the user the window closed when it has not
    // is its own kind of wrong.
    const windowClosed = message.startsWith('That seeding window has closed');
    console.error('');
    if (windowClosed) {
      console.error('  The seeding window is closed — the grant was already spent, or more than');
      console.error('  ten minutes passed since the approval. The connection itself is fine.');
      console.error('  Add products in the dashboard; do not run connect again just to seed.');
    } else {
      console.error(`  The seed request was refused before the grant was touched: ${message}`);
      console.error('  The store is connected and still empty. Report this message as written and');
      console.error('  add the products in the dashboard rather than retrying.');
    }
    return;
  }

  let body;
  try {
    body = await res.json();
  } catch {
    console.error('');
    console.error('  The seed endpoint answered with something that is not JSON. Products may');
    console.error('  have been created. Check the catalog in the dashboard rather than assuming');
    console.error('  either outcome.');
    return;
  }

  const created = Array.isArray(body.created) ? body.created : [];
  const failed = Array.isArray(body.failed) ? body.failed : [];

  // Three outcomes, not two. `created` is every product that EXISTS; since the
  // seed route started publishing to the channel it also says, per product,
  // whether that publish landed (`published: boolean`, with `publishError`
  // when it did not). A product that exists but is not on this channel is
  // invisible on the storefront and equally invisible in a "Seeded N" line,
  // which is the same false success the created/failed split already guards
  // against. Older backends omit `published`; then only the two halves exist.
  const reportsPublish = created.some((p) => typeof p.published === 'boolean');
  const live = reportsPublish ? created.filter((p) => p.published !== false) : created;
  const unpublished = reportsPublish ? created.filter((p) => p.published === false) : [];

  // Both halves, always. A per-product failure does not abort the rest, so a
  // partial write is a normal outcome — and reporting one as a clean win is how
  // a merchant finds three of five products missing a week later.
  console.log('');
  if (live.length > 0) {
    console.log(
      `  Seeded${reportsPublish ? ' and published' : ''} ${live.length} product(s): ${live
        .map((p) => p.name)
        .join(', ')}`
    );
  }
  for (const p of unpublished) {
    console.log(
      `  Created but NOT published to this sales channel: ${p.name} — ${
        p.publishError || 'the publish did not land'
      }`
    );
  }
  if (unpublished.length > 0) {
    console.log(
      `  ${unpublished.length} product(s) exist in the store but will not show on the storefront.`
    );
    console.log('  Do NOT re-add them. Publish them from the dashboard: Products > the product >');
    console.log('  sales channels > toggle this channel on.');
  }
  for (const f of failed) {
    console.log(`  Not created: ${f.name} — ${f.reason}`);
  }
  if (failed.length > 0) {
    console.log('');
    console.log(
      `  ${created.length} of ${products.length} product(s) went in; ${failed.length} refused.`
    );
    console.log(
      '  Report BOTH halves by name. The window is now spent, so the refused ones have to be'
    );
    console.log('  added in the dashboard.');
  } else if (created.length > 0) {
    console.log('  Anything more comes from the dashboard, or Apps > Browse > Migration Tool.');
  }
}

/** Returns the process exit code. */
async function main() {
  const seedRaw = readSeedArg(process.argv.slice(2));
  let seedProducts = null;
  if (seedRaw !== null) {
    const parsed = parseSeedProducts(seedRaw);
    if (parsed.error) {
      // Refuse before the approval, not after: a payload rejected on the other
      // side of a click has already cost the user the click.
      console.error(parsed.error);
      return 1;
    }
    seedProducts = parsed.products;
  }

  if (process.env.BRAINERCE_CONNECTION_ID) {
    // Already known (CI, or a channel someone created by hand). Nothing to approve.
    writeEnv(process.env.BRAINERCE_CONNECTION_ID.trim());
    console.log('Wrote BRAINERCE_CONNECTION_ID from the environment into .env.local.');
    if (seedProducts) {
      // ⛔ Seeding is authenticated by the device code from an approval. There is
      // no approval on this path, so there is nothing to seed with — say so
      // rather than connecting and silently dropping the catalog.
      console.error('');
      console.error('  Seeding needs a browser approval and this run already had a connection id,');
      console.error('  so no products were created. Add them in the dashboard, or in an agent');
      console.error('  session use the Brainerce MCP server to create products directly.');
    }
    printRebuildNotice(await refreshStoreInfo());
    return 0;
  }

  let start;
  try {
    const res = await fetch(`${API_BASE}/api/device-auth/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientName: process.env.BRAINERCE_CLIENT_NAME || 'this storefront' }),
    });
    if (!res.ok) {
      console.error(`Could not start the approval (HTTP ${res.status}).`);
      console.error('Create a sales channel in the dashboard, then set the id in .env.local.');
      return 1;
    }
    start = await res.json();
  } catch (error) {
    console.error(`Could not reach Brainerce: ${error?.message ?? error}`);
    return 1;
  }

  const opened =
    openable(start.verificationUriComplete) && openBrowser(start.verificationUriComplete);
  console.log('');
  console.log(
    opened ? 'Opened your browser to approve this connection.' : 'Open this link to approve:'
  );
  console.log(`  ${start.verificationUriComplete}`);
  // The code is the only thing a person can actually check: it proves the
  // request came from this run and not from someone else's.
  console.log(`  The page should show the code ${start.userCode}. Check that it matches.`);
  console.log('');
  console.log('Waiting for approval. A store and a sales channel are created if you have none.');

  const deadline = Date.now() + start.expiresIn * 1000;
  let interval = (start.interval || 5) * 1000;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, interval));
    let result;
    try {
      const res = await fetch(`${API_BASE}/api/device-auth/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceCode: start.deviceCode }),
      });
      result = await res.json();
    } catch {
      continue; // A blip mid-poll is not fatal; the deadline is the real bound.
    }
    if (result.status === 'approved' && result.connectionId) {
      // Write the id BEFORE seeding. Seeding is the part that can fail, and a
      // failed catalog must never cost the connection that already succeeded.
      writeEnv(result.connectionId);
      console.log('');
      console.log('Connected. The sales channel id is in .env.local.');
      if (seedProducts) await runSeed(start.deviceCode, seedProducts);
      // The scaffold guessed the name (the directory) and the currency (USD);
      // this is where the real ones arrive. Runs AFTER seeding so a slow or
      // failed fetch cannot eat the ten-minute seeding window.
      console.log('');
      printRebuildNotice(await refreshStoreInfo());
      console.log('');
      console.log('Start the storefront with: npm run dev');
      return 0;
    }
    if (result.status === 'denied') {
      console.error('The connection request was declined. Nothing was created.');
      return 1;
    }
    if (result.status === 'expired') {
      console.error('The code expired before it was approved. Run this again.');
      return 1;
    }
    // Polled inside the interval: back off rather than hammering.
    if (result.status === 'slow_down') interval += 1000;
  }

  console.error('Timed out waiting for approval. Run this again for a fresh code.');
  return 1;
}

// `process.exitCode`, never `process.exit()`: on Node 24 / Windows an exit
// called right after a `fetch` response trips a libuv assertion
// (`UV_HANDLE_CLOSING`, exit 127) in place of the intended code.
process.exitCode = await main();
