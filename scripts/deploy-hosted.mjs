/* eslint-disable no-console */
/**
 * Builds (unless told not to), uploads and publishes this storefront to Brainerce hosting, then checks the live address.
 *
 * Run: npm run deploy:hosted                                   (no key: signs in through your browser, see below)
 *      BRAINERCE_API_KEY=brainerce_... npm run deploy:hosted   (CI, or a key you made yourself)
 *      npm run deploy:hosted -- --subdomain my-shop            (the FIRST deploy of a sales channel: picks the address)
 *      npm run deploy:hosted -- --skip-build                   (upload the archive `npm run build:hosted` made earlier)
 *      npm run deploy:hosted -- --no-verify                    (do not request the live address at the end)
 *      npm run deploy:hosted -- --strict                       (exit 1 when the live check fails, for pipelines)
 *      npm run deploy:hosted -- --no-remember                  (do not use or keep a saved sign-in on this computer)
 *      npm run hosted:logout                                   (forget the saved sign-in: `--logout`)
 *      npm run deploy:hosted -- --github                       (one browser approval, then GitHub Actions publishes by itself)
 *      npm run deploy:hosted -- --github                       (one browser approval, then GitHub Actions publishes by itself: see runGithubSetup)
 *      npm run deploy:hosted -- --allow-custom-api             (an API host that is not Brainerce's own: see below)
 *
 * ⛔ Where the key goes: the API address (BRAINERCE_API_URL, `--api-url`) must be https (plain http only for localhost,
 * 127.0.0.1 or [::1]) and, unless `--allow-custom-api` is given, one of api.brainerce.com, api-staging.brainerce.com or a
 * loopback host. Anything else is refused before the first request. Redirects are never followed by a request that
 * carries the key, the archive is uploaded only to an https address and only with a short list of headers.
 *
 * Order: checks on this computer → sign in → pre-flight with the server → build → reserve, upload, complete, wait for
 * LIVE → ask the server for the addresses → request the primary address once to see it answer.
 *
 * Without BRAINERCE_API_KEY the script signs in. A saved sign-in of this computer (see hosted-auth.mjs) is used first;
 * otherwise `deviceLogin` below prints a link and a short code, you approve in the dashboard, and the script receives a
 * deploy key that lives one hour and is tied to this sales channel. The key is kept in memory only (never written to
 * disk, never printed, never put in a URL or in a child process). When the approval also returns a long-lived refresh
 * token, that token (and only that) is saved in `~/.brainerce/hosting-credentials.json` so the next deploy does not ask
 * again. With BRAINERCE_API_KEY, or with `--no-remember`, that file is neither read nor written.
 *
 * ⛔ An API key you make yourself (a key with the `hosting:deploy` scope, created in the dashboard under Settings > API
 * keys) is read from the environment only, never from a flag (flags land in shell history) and never from `.env.local`
 * (that file belongs to the storefront, which runs on public credentials only). It is sent as the Authorization header
 * and is never printed.
 *
 * Which sales channel it deploys to: the one this build is FOR (NEXT_PUBLIC_BRAINERCE_SALES_CHANNEL_ID, the same value
 * the build bakes into the archive). After the build the channel written inside the archive is compared with it, and a
 * different one is refused, so a key can never publish a build to a different channel than the one it was made for.
 * With `--skip-build` the archive's own channel is the one used.
 *
 * Exits through `process.exitCode`, never `process.exit()` (see fetch-store-info.mjs for why).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { getVar } from './env-file.mjs';
import {
  ApiDestinationError,
  assertApiDestination,
  isLoopbackHost,
  isRefreshToken,
  machineLabel as thisMachineLabel,
  plain,
  postJson,
  saveLogin,
  signInWithStoredLogin,
  signOutStoredLogin,
} from './hosted-auth.mjs';
import { readChannelId, runLocalChecks } from './hosted-checks.mjs';
import {
  followBuild,
  lockedToolVersions,
  lockfileNote,
  packProjectSource,
  readBuildEnv,
} from './hosted-remote.mjs';
import { missingTools } from './build-hosted.mjs';

const { readArchiveManifest } = createRequire(import.meta.url)('./hosted-pack.cjs');

const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000;
const API_REQUEST_TIMEOUT_MS = 15_000;
const VERIFY_INTERVAL_MS = 2000;
const VERIFY_WINDOW_MS = 20_000;
const VERIFY_REQUEST_TIMEOUT_MS = 10_000;

const flagValue = (argv, name) => {
  const i = argv.indexOf(`--${name}`);
  return i > -1 ? argv[i + 1] : undefined;
};
const hasFlag = (argv, name) => argv.includes(`--${name}`);

// `plain` (hosted-auth.mjs) makes any text that came from a server safe for a terminal: no control or bidi characters,
// one line, at most 300 characters. ⛔ Every server-derived string that is printed goes through it.

const NO_SITE_GUIDANCE =
  'This sales channel has no hosted site yet. Choose its address with ' +
  '`npm run deploy:hosted -- --subdomain <name>` (you get https://<name>.brainerce.app).';

/** The address of the API as shown to a person: origin only (never a path, never credentials in the address). */
function shownOrigin(base) {
  try {
    return new URL(base).origin;
  } catch {
    return plain(base);
  }
}

function apiBase(cwd, env, argv) {
  const envPath = join(cwd, '.env.local');
  const content = existsSync(envPath) ? readFileSync(envPath, 'utf-8') : '';
  return (
    flagValue(argv, 'api-url') ||
    env.BRAINERCE_API_URL ||
    getVar(content, 'BRAINERCE_API_URL') ||
    'https://api.brainerce.com'
  ).replace(/\/$/, '');
}

/**
 * Calls the hosting API. Throws a readable message; the key never appears in it.
 * ⛔ The address is checked first (https, and a Brainerce or loopback host unless `--allow-custom-api`), and a redirect
 * is never followed: the key (and a 307's body) must only ever reach the address that was checked.
 */
function makeApi(fetchFn, allowCustomApi = false) {
  return async function api(base, key, method, path, body) {
    assertApiDestination(base, { allowCustomApi });
    let res;
    try {
      res = await fetchFn(`${base}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${key}`,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
      });
    } catch (error) {
      throw new Error(
        `Could not reach ${shownOrigin(base)}: ${plain(error instanceof Error ? error.message : String(error))}`
      );
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    if (!res.ok) {
      // ⛔ Only the server's own `message` field is ever shown (cleaned and with anything shaped like a key or a token
      // replaced). The raw body is never printed: a proxy or a firewall can echo the Authorization header back in it.
      const detail = plain(Array.isArray(data?.message) ? data.message.join('; ') : data?.message);
      const hint =
        res.status === 401
          ? ' The API key was not accepted.'
          : res.status === 403
            ? ' (The key needs the hosting:deploy scope, and hosting must be available for this store.)'
            : '';
      const error = new Error(
        `${method} ${path.split('?')[0]} answered ${res.status}${detail ? `: ${detail}` : '.'}${hint}`
      );
      error.status = res.status;
      throw error;
    }
    return data;
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------------------------------------------------
// Device sign-in. Importable on its own: the gate test drives it with a fake fetch, clock and browser opener.
// ⛔ The device code (a secret) goes to the poll endpoint only: never logged, never in a URL, never in an error text.
//    The key it returns is handed back to the caller and nowhere else: never logged, never written to disk.
//    The refresh token (only when `remember` is on) is handed back the same way; the caller saves it (hosted-auth.mjs).
// ---------------------------------------------------------------------------------------------------------------------

export class DeviceLoginError extends Error {}

const NOT_AVAILABLE =
  'Sign-in is not available for this sales channel. Check that the hosted site exists and use an API key instead ' +
  '(set BRAINERCE_API_KEY).';
/** Consecutive failed polls (network error or a server error) before giving up. */
const MAX_POLL_FAILURES = 3;
const SLOW_DOWN_STEP_MS = 5000;

/** The dashboard address that belongs to an API address. Unknown hosts are never guessed. */
export function deriveDashboardUrl(apiUrl, env = process.env) {
  const override = (env.BRAINERCE_DASHBOARD_URL || '').trim();
  if (override) {
    let url;
    try {
      url = new URL(override);
    } catch {
      throw new DeviceLoginError('BRAINERCE_DASHBOARD_URL is not a valid URL.');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new DeviceLoginError('BRAINERCE_DASHBOARD_URL must start with https:// or http://.');
    }
    return url.origin;
  }
  let api;
  try {
    api = new URL(apiUrl);
  } catch {
    throw new DeviceLoginError(`The API address "${apiUrl}" is not a valid URL.`);
  }
  if (api.hostname === 'api.brainerce.com') return 'https://brainerce.com';
  if (api.hostname === 'api-staging.brainerce.com') return 'https://staging.brainerce.com';
  if (isLoopbackHost(api.hostname)) {
    return `${api.protocol}//${api.hostname}:3000`;
  }
  throw new DeviceLoginError(
    `Cannot tell which dashboard belongs to ${api.origin}. Set BRAINERCE_DASHBOARD_URL, or use an API key.`
  );
}

/**
 * Opens a link in the default browser, best effort. Returns whether a browser was asked to open it.
 * No shell string is ever built: the program and its arguments stay separate, and `shell` stays off.
 */
export function openInBrowser(
  url,
  { spawn = nodeSpawn, platform = process.platform, env = process.env } = {}
) {
  if (env.CI || env.BRAINERCE_NO_BROWSER) return false;
  // Only plain http(s) links, and nothing cmd.exe or a shell would treat as syntax.
  if (!/^https?:\/\//i.test(url) || /[\s&|<>^"'`$;]/.test(url)) return false;
  const [program, args] =
    platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  try {
    const childEnv = scrubSecrets({ ...env });
    const child = spawn(program, args, {
      stdio: 'ignore',
      detached: true,
      windowsHide: true,
      shell: false,
      env: childEnv,
    });
    child.on?.('error', () => {}); // a missing opener (no xdg-open) must not crash the deploy
    child.unref?.();
    return true;
  } catch {
    return false;
  }
}

/**
 * Signs in through the browser. Resolves with `{ apiKey, expiresAt }` (plus `refreshToken` when `remember` was on and the
 * server created a saved login); throws a DeviceLoginError with a final, readable message for every other outcome.
 * Every collaborator is injectable so it can run without a network.
 */
export async function deviceLogin({
  apiUrl,
  connectionId,
  dashboardUrl,
  fetch: fetchFn = globalThis.fetch,
  sleep: sleepFn = sleep,
  now = Date.now,
  openBrowser = openInBrowser,
  log = console.log,
  remember = false,
  machineLabel,
  githubRepository,
  address,
  allowCustomApi = false,
}) {
  const base = String(apiUrl).replace(/\/$/, '');
  // The same destination rule as every call that carries a key: https (or loopback http), and a Brainerce or loopback
  // host unless `--allow-custom-api`. Checked before the first request.
  try {
    assertApiDestination(base, { allowCustomApi });
  } catch (error) {
    if (error instanceof ApiDestinationError) throw new DeviceLoginError(error.message);
    throw error;
  }
  const apiOrigin = new URL(base);
  const unreachable = `Could not reach ${apiOrigin.origin}. Check your connection and run this again.`;

  // 1. ask for a code
  // A persistent login is asked for HERE, so the person approving in the dashboard sees it (and the label of this
  // computer) before they approve. `--no-remember` and CI never send either field.
  const started = await postJson(fetchFn, `${base}/api/v1/hosting/device-auth/start`, {
    connectionId,
    ...(remember ? { remember: true, ...(machineLabel ? { machineLabel } : {}) } : {}),
    // A key for the Actions of one repository is asked for HERE too, so the approver is told which repository and for how long.
    ...(githubRepository ? { githubRepository } : {}),
  });
  if (started.networkError) throw new DeviceLoginError(unreachable);
  if (started.status === 404) throw new DeviceLoginError(NOT_AVAILABLE);
  if (started.status === 400) {
    throw new DeviceLoginError(
      'The sales channel id of this build is not valid. Run `npm run build:hosted` again.'
    );
  }
  if (started.status === 429) {
    throw new DeviceLoginError('Too many sign-in attempts. Wait a minute and run this again.');
  }
  const grant = started.data;
  if (
    started.status < 200 ||
    started.status >= 300 ||
    typeof grant?.deviceCode !== 'string' ||
    !grant.deviceCode ||
    typeof grant.userCode !== 'string' ||
    !/^[A-Za-z0-9-]{4,32}$/.test(grant.userCode) || // printed to the terminal: no control characters
    typeof grant.verificationPath !== 'string' ||
    !/^\/[A-Za-z0-9/_-]*$/.test(grant.verificationPath)
  ) {
    throw new DeviceLoginError(
      `The sign-in could not be started (the server answered ${started.status}). Run this again, or use an API key.`
    );
  }
  const expiresInSeconds =
    Number.isFinite(grant.expiresInSeconds) && grant.expiresInSeconds > 0
      ? Math.min(grant.expiresInSeconds, 3600)
      : 600;
  let intervalMs =
    (Number.isFinite(grant.intervalSeconds) && grant.intervalSeconds > 0
      ? grant.intervalSeconds
      : 5) * 1000;
  const deadline = now() + expiresInSeconds * 1000;

  // 2. tell the person what to do. The device code is not part of any of this.
  // A first publish has no site yet: the person approving chooses the address on that page. `--subdomain` only pre-fills it.
  const addressHint =
    typeof address === 'string' && /^[A-Za-z0-9][A-Za-z0-9-]{1,38}[A-Za-z0-9]$/.test(address)
      ? `&address=${encodeURIComponent(address.toLowerCase())}`
      : '';
  const verifyUrl = `${dashboardUrl.replace(/\/$/, '')}${grant.verificationPath}?code=${encodeURIComponent(grant.userCode)}${addressHint}`;
  log(
    githubRepository
      ? `Approve a deploy key for GitHub Actions (${githubRepository}). Open this link in your browser:`
      : 'Sign in to deploy. Open this link in your browser:'
  );
  log(`  ${verifyUrl}`);
  log(`Your code is: ${grant.userCode}`);
  log('Check that the page shows the same code, and approve only if you started this command.');
  log(
    `Waiting for your approval (this request expires in ${Math.max(1, Math.round(expiresInSeconds / 60))} min)...`
  );
  try {
    openBrowser(verifyUrl);
  } catch {
    /* best effort */
  }

  // 3. poll, never faster than the server asks
  let failures = 0;
  for (;;) {
    await sleepFn(intervalMs);
    if (now() >= deadline) {
      throw new DeviceLoginError(
        'Timed out waiting for approval. Run this again to get a new code.'
      );
    }
    // ⛔ The poll carries the device code and NOTHING else (the server rejects any other field): whether this sign-in
    // is remembered, and under which label, was said at the start, so the approver saw it before approving.
    const polled = await postJson(fetchFn, `${base}/api/v1/hosting/device-auth/poll`, {
      deviceCode: grant.deviceCode,
    });
    if (polled.networkError || polled.status >= 500) {
      failures += 1;
      if (failures >= MAX_POLL_FAILURES) {
        throw new DeviceLoginError(
          polled.networkError
            ? unreachable
            : 'Brainerce could not complete the sign-in. Run this again, or use an API key.'
        );
      }
      continue;
    }
    if (polled.status === 429) {
      intervalMs += SLOW_DOWN_STEP_MS; // asked to wait: do, and keep going until the code expires
      continue;
    }
    failures = 0;
    const status = polled.data?.status;
    if (status === 'approved') {
      const apiKey = polled.data.apiKey;
      if (typeof apiKey !== 'string' || !apiKey) {
        throw new DeviceLoginError(
          'The sign-in was approved but no key came back. Run this again.'
        );
      }
      // A refresh token is only ever taken from a well-formed answer, and only handed back, never shown.
      const refreshToken =
        remember && isRefreshToken(polled.data.refreshToken) ? polled.data.refreshToken : undefined;
      if (!refreshToken && !githubRepository) {
        log('Signed in. The access is temporary and is kept in memory only.');
      }
      return {
        apiKey,
        expiresAt: polled.data.expiresAt,
        ...(refreshToken ? { refreshToken } : {}),
      };
    }
    if (status === 'authorization_pending') continue;
    if (status === 'slow_down') {
      const asked = Number.isFinite(polled.data.intervalSeconds)
        ? polled.data.intervalSeconds * 1000
        : 0;
      intervalMs = Math.max(asked, intervalMs + SLOW_DOWN_STEP_MS);
      continue;
    }
    if (status === 'access_denied') {
      throw new DeviceLoginError('The sign-in was denied in the dashboard. Nothing was deployed.');
    }
    if (status === 'expired_token') {
      throw new DeviceLoginError(
        'The sign-in code expired before it was approved. Run this again to get a new code.'
      );
    }
    throw new DeviceLoginError(
      `The sign-in answered something this script does not understand (HTTP ${polled.status}). Update the storefront scripts, or use an API key.`
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Pre-flight: the server's own opinion of this deploy, asked BEFORE a long build.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Asks the server whether a deploy of this channel can work. Resolves with `{ blocking, notes, siteStatus }` (plain
 * sentences, and the site's status as the server names it, `'none'` before the first deploy), or `null` when there is
 * nothing to act on: an older server without the route (404), a refusal or a network problem. The later steps report
 * those with their own, standard messages, so this one stays silent.
 * A problem blocks ONLY when the server says `blocking: true` (a note is never promoted to a stop, and the other way).
 * ⛔ Throws before any request when the API address may not receive the key (see `assertApiDestination`).
 */
export async function runPreflight({
  base,
  key,
  connectionId,
  sizeBytes,
  fetchFn,
  allowCustomApi = false,
}) {
  assertApiDestination(base, { allowCustomApi });
  const query = new URLSearchParams({ connectionId });
  if (sizeBytes) query.set('sizeBytes', String(sizeBytes));
  let res;
  try {
    res = await fetchFn(`${base}/api/v1/hosting/preflight?${query}`, {
      headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(API_REQUEST_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (res.status !== 200) return null;
  let data = null;
  try {
    data = JSON.parse(await res.text());
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const problems = Array.isArray(data.problems) ? data.problems : [];
  const blocking = [];
  const notes = [];
  for (const problem of problems) {
    const message = plain(problem?.message);
    if (!message) continue;
    (problem?.blocking === true ? blocking : notes).push(message);
  }
  if (data.ok === false && blocking.length === 0) {
    blocking.push('Brainerce says this deploy cannot go ahead right now.');
  }
  return {
    blocking,
    notes,
    siteStatus: typeof data.siteStatus === 'string' ? data.siteStatus : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The addresses, and the check that the primary one answers.
// ---------------------------------------------------------------------------------------------------------------------

const HOSTNAME_PATTERN =
  /^(?=.{1,253}$)([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;

/**
 * `https://host` for a hostname or an address the server gave. Anything that is not clearly one gives `null`.
 * ⛔ A server-supplied `http:` address is dropped unless it is a loopback host: nothing is requested in the clear.
 */
function toOrigin(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) return null;
      return /[\s\p{C}]/u.test(url.hostname) ? null : url.origin;
    } catch {
      return null;
    }
  }
  return HOSTNAME_PATTERN.test(text) ? `https://${text.toLowerCase()}` : null;
}

/**
 * Every live address of a site summary, and the primary one: the first CUSTOM hostname that is ACTIVE, else the
 * platform address.
 */
export function liveAddresses(site) {
  const all = [];
  const add = (origin) => {
    if (origin && !all.includes(origin)) all.push(origin);
  };
  const hostnames = Array.isArray(site?.hostnames) ? site.hostnames : [];
  const active = hostnames.filter((h) => h && h.status === 'ACTIVE');
  const primaryCustom = active.find((h) => h.kind === 'CUSTOM');
  const platform = toOrigin(site?.address);
  const primary = (primaryCustom && toOrigin(primaryCustom.hostname)) || platform || null;
  add(primary);
  add(platform);
  for (const h of active) add(toOrigin(h.hostname));
  return { primary, all };
}

const REDIRECT_STATUSES = new Set([301, 302, 307, 308]);
const MAX_REDIRECT_HOPS = 3;
const withoutWww = (hostname) => hostname.replace(/^www\./, '');

/**
 * Where a redirect may lead, or `null`. Only a redirect that stays on the host that was checked is followed: https, the
 * same hostname (or that hostname with or without a leading `www.`), no credentials in the address, and no other port.
 * A loopback `http:` address may stay on `http:` (a local test double); nothing else ever leaves https.
 */
function sameSiteRedirect(from, location, original) {
  let next;
  try {
    next = new URL(location, from);
  } catch {
    return null;
  }
  if (next.username || next.password) return null;
  const localHttp = original.protocol === 'http:' && isLoopbackHost(original.hostname);
  if (next.protocol !== 'https:' && !(localHttp && next.protocol === 'http:')) return null;
  if (withoutWww(next.hostname) !== withoutWww(original.hostname)) return null;
  if (next.port !== '' && next.port !== original.port) return null;
  return next;
}

/**
 * Requests `<origin>/` until it answers 200 with an HTML page, retrying every 2 s for up to 20 s.
 * Only https (or a loopback address) is ever requested, and no credential is sent. Redirects are NOT followed
 * blindly: one is followed by hand only when it stays on the same hostname over https (a `www.` prefix may be added or
 * removed), at most 3 times in a row. Any other redirect is never requested and counts as "could not reach".
 */
export async function verifyAddress({
  origin,
  fetchFn,
  sleep: sleepFn = sleep,
  now = Date.now,
  intervalMs = VERIFY_INTERVAL_MS,
  windowMs = VERIFY_WINDOW_MS,
}) {
  let url;
  try {
    url = new URL('/', origin);
  } catch {
    return { ok: false, status: 0 };
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHost(url.hostname))) {
    return { ok: false, status: 0 };
  }
  const started = now();
  let status = 0;
  for (;;) {
    try {
      let current = url;
      let hops = 0;
      for (;;) {
        const res = await fetchFn(current.href, {
          redirect: 'manual',
          headers: { accept: 'text/html' },
          signal: AbortSignal.timeout(VERIFY_REQUEST_TIMEOUT_MS),
        });
        status = res.status;
        const type = res.headers?.get?.('content-type') || '';
        try {
          await res.body?.cancel?.();
        } catch {
          /* the body is not needed */
        }
        if (!REDIRECT_STATUSES.has(status)) {
          if (status === 200 && /html/i.test(type)) return { ok: true, status };
          break;
        }
        const location = res.headers?.get?.('location');
        const next =
          location && hops < MAX_REDIRECT_HOPS ? sameSiteRedirect(current, location, url) : null;
        if (!next) break; // never followed: it counts as "could not reach"
        current = next;
        hops += 1;
      }
    } catch {
      status = 0;
    }
    if (now() - started >= windowMs) return { ok: false, status };
    await sleepFn(intervalMs);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The deploy
// ---------------------------------------------------------------------------------------------------------------------

/** The only headers of the server's `uploadHeaders` that are sent with the archive: a signed upload needs no others. */
const UPLOAD_HEADER_PATTERN = /^(content-type|content-md5|x-amz-.+)$/i;

/**
 * Checks where the archive is sent and which headers go with it, BEFORE anything is sent. The address must be https
 * (plain http only for a loopback host, and only while the API itself is on a loopback host: a local test double);
 * the headers are cut down to content-type, content-md5 and x-amz-* (a `host`, `authorization` or `cookie` the server
 * names is dropped). Throws a plain sentence.
 */
function prepareUpload(uploadUrl, uploadHeaders, apiBaseUrl) {
  let url;
  try {
    url = new URL(String(uploadUrl));
  } catch {
    throw new Error(
      'The server gave an upload address that is not valid, so nothing was uploaded. Run the deploy again.'
    );
  }
  let apiIsLoopback = false;
  try {
    apiIsLoopback = isLoopbackHost(new URL(apiBaseUrl).hostname);
  } catch {
    /* an unusable API address never reaches this point */
  }
  const localHttp = url.protocol === 'http:' && isLoopbackHost(url.hostname) && apiIsLoopback;
  if (url.protocol !== 'https:' && !localHttp) {
    throw new Error(
      `The upload address (${plain(url.hostname)}) is not https, so nothing was uploaded. Run the deploy again.`
    );
  }
  const headers = {};
  if (uploadHeaders && typeof uploadHeaders === 'object') {
    for (const [name, value] of Object.entries(uploadHeaders)) {
      if (
        UPLOAD_HEADER_PATTERN.test(name) &&
        (typeof value === 'string' || typeof value === 'number')
      ) {
        headers[name] = String(value);
      }
    }
  }
  return { url: url.href, headers };
}

/** Runs `node scripts/build-hosted.mjs`. The deploy key is never handed to it: the build needs none. */
function spawnBuildScript({ cwd, env }) {
  const childEnv = scrubSecrets({ ...env });
  const result = spawnSync(process.execPath, [join('scripts', 'build-hosted.mjs')], {
    cwd,
    stdio: 'inherit',
    shell: false,
    env: childEnv,
  });
  return result.status ?? 1;
}

async function runLogout({ cwd, env, argv, fetchFn, log }) {
  if (env.BRAINERCE_API_KEY) {
    log('BRAINERCE_API_KEY is set, so no sign-in is saved on this computer for this deploy.');
    return 0;
  }
  const base = apiBase(cwd, env, argv);
  const allowCustomApi = hasFlag(argv, 'allow-custom-api');
  assertApiDestination(base, { allowCustomApi }); // the refresh token only goes to an address that is allowed
  let connectionId;
  try {
    connectionId = readChannelId(cwd, env);
  } catch {
    const artifact = join(cwd, '.hosted', 'artifact.tar.gz');
    try {
      connectionId = readArchiveManifest(readFileSync(artifact)).builtForConnectionId;
    } catch {
      throw new Error(
        'Could not tell which sales channel to sign out of. Run this inside the storefront folder.'
      );
    }
  }
  const { wasSignedIn, serverEnded } = await signOutStoredLogin({
    apiBase: base,
    connectionId,
    fetchFn,
    options: { env, log },
    allowCustomApi,
  });
  log(
    wasSignedIn
      ? 'Signed out on this computer.'
      : 'This computer is not signed in for this sales channel.'
  );
  if (wasSignedIn && !serverEnded) {
    // Never claim more than happened: the saved login is gone from this computer, and that is all that is certain.
    log(
      'Brainerce did not confirm the sign-out, so the login was only removed from this computer. It ends by itself, or you can revoke it from the dashboard.'
    );
  }
  return 0;
}

/** True inside a GitHub Actions job that was given `permissions: id-token: write`. */
export function githubOidcAvailable(env) {
  return Boolean(env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN);
}

/** What a run must NOT hand to a child process (a build runs third-party code): the deploy key and the right to ask GitHub for an identity. */
function scrubSecrets(childEnv) {
  delete childEnv.BRAINERCE_API_KEY;
  delete childEnv.ACTIONS_ID_TOKEN_REQUEST_URL;
  delete childEnv.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  return childEnv;
}

/**
 * GitHub Actions without a stored key: the run asks GitHub for an identity token whose audience is this API's own origin, and
 * Brainerce swaps it for a one-hour deploy key (the repository, branch and workflow file must be the ones connected to the
 * site in the dashboard). Resolves with `{ apiKey, expiresAt }`; throws a DeviceLoginError with a readable message otherwise.
 *
 * ⛔ Neither the request token nor the identity token nor the key is ever printed or put in an error.
 */
export async function githubOidcLogin({
  apiUrl,
  connectionId,
  env,
  fetch: fetchFn = globalThis.fetch,
  log = console.log,
  allowCustomApi = false,
}) {
  const base = String(apiUrl).replace(/\/$/, '');
  try {
    assertApiDestination(base, { allowCustomApi });
  } catch (error) {
    if (error instanceof ApiDestinationError) throw new DeviceLoginError(error.message);
    throw error;
  }
  const audience = new URL(base).origin;

  // 1. GitHub: an identity token for this run, made for this API and nobody else.
  let requestUrl;
  try {
    requestUrl = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  } catch {
    throw new DeviceLoginError('GitHub gave this run an identity address that is not a valid URL.');
  }
  if (requestUrl.protocol !== 'https:' || !requestUrl.hostname.endsWith('.githubusercontent.com')) {
    throw new DeviceLoginError(
      'The identity address GitHub gave this run is not one this script trusts, so no token was requested.'
    );
  }
  requestUrl.searchParams.set('audience', audience);
  let identity;
  try {
    const answer = await fetchFn(requestUrl.toString(), {
      headers: {
        Authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!answer.ok) {
      throw new DeviceLoginError(
        `GitHub did not give this run an identity token (HTTP ${answer.status}). The deploy job needs "permissions: id-token: write".`
      );
    }
    identity = (await answer.json())?.value;
  } catch (error) {
    if (error instanceof DeviceLoginError) throw error;
    throw new DeviceLoginError(
      'Could not reach GitHub for an identity token. Run the workflow again.'
    );
  }
  if (
    typeof identity !== 'string' ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(identity)
  ) {
    throw new DeviceLoginError('GitHub answered with something that is not an identity token.');
  }

  // 2. Brainerce: the swap.
  const swapped = await postJson(fetchFn, `${base}/api/v1/hosting/github-oidc/exchange`, {
    connectionId,
    token: identity,
  });
  if (swapped.networkError) {
    throw new DeviceLoginError(
      `Could not reach ${new URL(base).origin}. Check the address and run the workflow again.`
    );
  }
  if (swapped.status === 401) {
    throw new DeviceLoginError(
      'Brainerce did not accept this GitHub run. Connect this repository to the site (Hosting tab, GitHub), ' +
        'and run the workflow from the connected branch (main) and the file .github/workflows/brainerce-hosted.yml.'
    );
  }
  if (swapped.status === 429) {
    throw new DeviceLoginError(
      'Too many deploys from GitHub in the last hour. Wait and run the workflow again.'
    );
  }
  if (swapped.status === 503 || swapped.status >= 500) {
    throw new DeviceLoginError(
      'Brainerce could not complete the GitHub sign-in just now. Run the workflow again.'
    );
  }
  const apiKey = swapped.data?.apiKey;
  if (swapped.status < 200 || swapped.status >= 300 || typeof apiKey !== 'string' || !apiKey) {
    throw new DeviceLoginError(
      `The GitHub sign-in could not be completed (the server answered ${swapped.status}). Update the storefront scripts.`
    );
  }
  log('Signed in with GitHub. No key is stored anywhere; the access lasts one hour.');
  return { apiKey, expiresAt: swapped.data.expiresAt };
}

const GITHUB_REPOSITORY_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const GITHUB_WORKFLOW_PATH = '.github/workflows/brainerce-hosted.yml';

/** Runs the GitHub CLI. `input` goes to its standard input, never into an argument (arguments show in a process list). */
function spawnGh(args, { input, cwd } = {}) {
  const result = spawnSync('gh', args, {
    cwd,
    input,
    encoding: 'utf8',
    shell: false,
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 60_000,
  });
  return {
    status: result.error ? 127 : (result.status ?? 1),
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

/**
 * `npm run deploy:hosted -- --github`: one browser approval, then GitHub Actions can publish this site by itself.
 *
 * The deploy key is minted by that approval (the page names the repository and the days it lasts), goes straight from this
 * process into the repository's secrets through `gh secret set` on standard input, and is never printed, never written to a
 * file and never put in a command line. Running it again replaces the key.
 */
async function runGithubSetup({
  cwd,
  env,
  argv,
  fetchFn,
  sleepFn,
  now,
  log,
  warn,
  runGh,
  openBrowser,
}) {
  const allowCustomApi = hasFlag(argv, 'allow-custom-api');
  const base = apiBase(cwd, env, argv);
  assertApiDestination(base, { allowCustomApi });

  // Everything that can fail BEFORE anyone is asked to approve is checked first: nobody approves a key that has nowhere to go.
  if (runGh(['--version'], { cwd }).status !== 0) {
    warn(
      '❌  The GitHub CLI (gh) is not installed. Install it from https://cli.github.com, run `gh auth login`, then run this again.'
    );
    return 1;
  }
  if (runGh(['auth', 'status'], { cwd }).status !== 0) {
    warn('❌  The GitHub CLI is not signed in. Run `gh auth login`, then run this again.');
    return 1;
  }
  let repository = flagValue(argv, 'repo');
  if (!repository) {
    const found = runGh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'], {
      cwd,
    });
    repository = found.status === 0 ? found.stdout.trim() : '';
  }
  if (!GITHUB_REPOSITORY_RE.test(repository ?? '')) {
    warn(
      '❌  Could not tell which GitHub repository this store belongs to. Push it to GitHub first, or name it: npm run deploy:hosted -- --github --repo owner/name'
    );
    return 1;
  }
  let connectionId;
  try {
    connectionId = readChannelId(cwd, env);
  } catch (error) {
    warn(`❌  ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  if (!/^vc_[A-Za-z0-9]+$/.test(connectionId)) {
    warn('❌  The sales channel id of this store is not valid. Run `npm run setup` and try again.');
    return 1;
  }

  log(`Setting up GitHub Actions for ${repository} (sales channel ${plain(connectionId)}).`);
  const result = await deviceLogin({
    apiUrl: base,
    connectionId,
    dashboardUrl: deriveDashboardUrl(base, env),
    fetch: fetchFn,
    sleep: sleepFn,
    now,
    log,
    githubRepository: repository,
    allowCustomApi,
    ...(openBrowser ? { openBrowser } : {}),
  });

  const secret = runGh(['secret', 'set', 'BRAINERCE_API_KEY', '--repo', repository], {
    input: result.apiKey,
    cwd,
  });
  if (secret.status !== 0) {
    // ⛔ The key is dropped here: it was never shown, and nothing below can print it. Running this again issues a new one.
    warn(
      `❌  Could not save the key in ${repository}'s secrets (${plain(secret.stderr.trim()) || 'gh failed'}). You need permission to manage that repository's secrets. Run this again once that is fixed.`
    );
    return 1;
  }
  const variable = runGh(
    ['variable', 'set', 'BRAINERCE_SALES_CHANNEL_ID', '--repo', repository, '--body', connectionId],
    { cwd }
  );
  if (variable.status !== 0) {
    warn(
      `❌  The key was saved, but the repository variable BRAINERCE_SALES_CHANNEL_ID could not be (${plain(variable.stderr.trim()) || 'gh failed'}). Set it to ${connectionId} in the repository settings (Secrets and variables > Actions > Variables).`
    );
    return 1;
  }

  const until = Date.parse(result.expiresAt);
  log(
    `✅  GitHub Actions can now publish this site. The key is saved in ${repository}'s secrets; nobody has seen it.`
  );
  if (Number.isFinite(until)) {
    log(
      `    It works until ${new Date(until).toISOString().slice(0, 10)}. Run this command again before then to renew it.`
    );
  }
  if (existsSync(join(cwd, GITHUB_WORKFLOW_PATH))) {
    log(
      `    Commit and push ${GITHUB_WORKFLOW_PATH} (and package-lock.json) to main, and every push publishes the site.`
    );
  } else {
    log(
      `    The workflow file is missing: run npx create-brainerce-store add-hosting --github-actions, then commit ${GITHUB_WORKFLOW_PATH}.`
    );
  }
  return 0;
}

/**
 * The whole deploy. Resolves with the exit code (0, or 1 for any failure); every collaborator can be injected so the
 * gate test runs it against a local fake of the API with no real clock, browser or build.
 */
export async function runDeploy({
  argv = process.argv.slice(2),
  env = process.env,
  cwd = process.cwd(),
  fetch: fetchFn = globalThis.fetch,
  sleep: sleepFn = sleep,
  now = Date.now,
  log = console.log,
  warn = console.error,
  spawnBuild = spawnBuildScript,
  openBrowser,
  platform,
  runGh = spawnGh,
} = {}) {
  const allowCustomApi = hasFlag(argv, 'allow-custom-api');
  const api = makeApi(fetchFn, allowCustomApi);
  const artifactPath = join(cwd, '.hosted', 'artifact.tar.gz');
  try {
    if (hasFlag(argv, 'logout')) return await runLogout({ cwd, env, argv, fetchFn, log });
    if (hasFlag(argv, 'github')) {
      return await runGithubSetup({
        cwd,
        env,
        argv,
        fetchFn,
        sleepFn,
        now,
        log,
        warn,
        runGh,
        openBrowser,
      });
    }

    const skipBuild = hasFlag(argv, 'skip-build');
    // `--remote`: the build runs on Brainerce's builder instead of this computer (no Docker, any operating system).
    const remote = hasFlag(argv, 'remote');
    if (remote && skipBuild) {
      warn('❌  --remote builds for you, so it cannot be combined with --skip-build.');
      return 1;
    }
    const noVerify = hasFlag(argv, 'no-verify');
    const strict = hasFlag(argv, 'strict');
    // A key from the environment (CI, or one you made yourself) works exactly as before, and nothing is saved for it.
    let key = env.BRAINERCE_API_KEY;
    const useSavedLogin = !key && !hasFlag(argv, 'no-remember') && !env.CI;
    const base = apiBase(cwd, env, argv);
    // ⛔ Before anything else, and before any request: the deploy key (and a saved login) only go to an address that is
    // https (or loopback) and a Brainerce or loopback host, unless `--allow-custom-api` says otherwise.
    assertApiDestination(base, { allowCustomApi });

    // A GitHub Actions job with `id-token: write` needs no stored key: its identity is swapped for one (see githubOidcLogin).
    const viaGithub = !key && githubOidcAvailable(env);
    if (!key && env.CI && !viaGithub) {
      // A pipeline has nobody to approve a browser sign-in: fail at once instead of waiting ten minutes for a timeout.
      throw new Error(
        'No BRAINERCE_API_KEY in a CI run. Connect the GitHub repository in the dashboard (Hosting tab) and give the deploy job "permissions: id-token: write", or mint a deploy key and set BRAINERCE_API_KEY.'
      );
    }

    // (a) checks on this computer
    const problems = runLocalChecks({ root: cwd, env, skipBuild });
    if (skipBuild && !existsSync(artifactPath)) {
      problems.push(
        'There is no build to upload: .hosted/artifact.tar.gz is missing. Run `npm run build:hosted` first, or deploy without --skip-build.'
      );
    }
    if (problems.length > 0) {
      for (const problem of problems) warn(`❌  ${problem}`);
      return 1;
    }

    // Which channel: the one this build is for. With a ready archive it is the archive's own.
    let archive = null;
    let connectionId;
    if (skipBuild) {
      archive = readFileSync(artifactPath);
      connectionId = readArchiveManifest(archive).builtForConnectionId;
      // A pipeline can say which sales channel it is set up for (BRAINERCE_SALES_CHANNEL_ID, from the repository variable). The archive
      // was written by a job that runs third-party code, so it does not get to choose where the deploy goes.
      const expectedChannel = env.BRAINERCE_SALES_CHANNEL_ID;
      if (expectedChannel && expectedChannel !== connectionId) {
        throw new Error(
          `This build is for sales channel ${plain(connectionId)}, but this workflow is set up for ${plain(expectedChannel)}. Nothing was uploaded.`
        );
      }
    } else {
      connectionId = readChannelId(cwd, env);
    }
    log(`Deploying sales channel ${plain(connectionId)} to ${shownOrigin(base)}`);

    // (b) sign in: the saved login first, the browser otherwise
    let signedIn = null;
    if (key) {
      /* nothing to do */
    } else if (viaGithub) {
      signedIn = await githubOidcLogin({
        apiUrl: base,
        connectionId,
        env,
        fetch: fetchFn,
        log,
        allowCustomApi,
      });
      key = signedIn.apiKey;
    } else {
      if (useSavedLogin) {
        signedIn = await signInWithStoredLogin({
          apiBase: base,
          connectionId,
          fetchFn,
          options: { env, log, ...(platform ? { platform } : {}) },
          allowCustomApi,
        });
      }
      if (!signedIn) {
        const label = thisMachineLabel();
        const result = await deviceLogin({
          apiUrl: base,
          connectionId,
          dashboardUrl: deriveDashboardUrl(base, env),
          fetch: fetchFn,
          sleep: sleepFn,
          now,
          log,
          remember: useSavedLogin,
          machineLabel: label,
          address: flagValue(argv, 'subdomain'),
          allowCustomApi,
          ...(openBrowser ? { openBrowser } : {}),
        });
        signedIn = result;
        if (useSavedLogin && result.refreshToken) {
          const saved = saveLogin(
            base,
            connectionId,
            { refreshToken: result.refreshToken, machineLabel: label },
            { env, log, ...(platform ? { platform } : {}) }
          );
          if (saved) {
            log(
              `Signed in on this computer as ${label}. Next deploys will not ask again. Log out with npm run hosted:logout.`
            );
          }
        }
      }
      key = signedIn.apiKey;
    }

    // (c) pre-flight
    const preflight = await runPreflight({
      base,
      key,
      connectionId,
      sizeBytes: archive ? archive.length : undefined,
      fetchFn,
      allowCustomApi,
    });
    if (preflight) {
      // A first deploy that cannot finish: the site does not exist yet (the server says so as a NOTE when this key may
      // create it) and no --subdomain was given. Say so now, before a long build that would end in the same sentence.
      const firstDeployNeedsAddress =
        preflight.siteStatus === 'none' &&
        preflight.blocking.length === 0 &&
        !flagValue(argv, 'subdomain');
      if (!firstDeployNeedsAddress) {
        for (const note of preflight.notes) log(`Note: ${note}`);
      }
      if (preflight.blocking.length > 0) {
        for (const problem of preflight.blocking) warn(`❌  ${problem}`);
        return 1;
      }
      if (firstDeployNeedsAddress) {
        warn(`❌  ${NO_SITE_GUIDANCE}`);
        return 1;
      }
    }

    // The site of this channel (created once, on the first deploy). A remote build needs it before the build; a local one
    // after, so a build that fails does not leave a site behind.
    const ensureSite = async () => {
      let site;
      try {
        site = await api(
          base,
          key,
          'GET',
          `/api/v1/hosting/site?connectionId=${encodeURIComponent(connectionId)}`
        );
      } catch (error) {
        // Only the server's own "no site for this channel" answer means a first deploy. Any other 404 (a wrong API
        // address, a server without hosting) must be shown as the error it is, not read as "create the site".
        if (error.status !== 404 || !/no hosted storefront/i.test(error.message)) throw error;
        const subdomain = flagValue(argv, 'subdomain');
        if (!subdomain) {
          throw new Error(NO_SITE_GUIDANCE);
        }
        site = await api(base, key, 'POST', '/api/v1/hosting/site', { connectionId, subdomain });
        log(`Created the site ${plain(site?.address)}`);
      }
      return site;
    };

    // The version this deploy publishes: reserved by us (local build) or by the server after its own build (remote).
    let publishVersionId;
    let upToDate = false;

    if (remote) {
      // (d, remote) pack the source on this computer, let Brainerce build it, follow it until it is a version
      await ensureSite();
      const needsTools = missingTools(lockedToolVersions(cwd));
      const packedForLock = packProjectSource(cwd);
      const lockNote = lockfileNote(packedForLock.lockfile);
      if (lockNote) warn(lockNote);
      if (needsTools.length > 0 && packedForLock.lockfile === 'npm') {
        warn(
          `The lockfile does not pin ${needsTools.join(', ')}. The build will install them first, which adds minutes. Run "npm install --save-dev --save-exact ${needsTools.join(' ')}" once, commit package.json and package-lock.json, and every later build skips it.`
        );
      }
      const packed = packedForLock;
      const buildEnv = readBuildEnv(cwd, env);
      if (buildEnv.skipped.length > 0) {
        warn(
          `Left out of the build (not plain one-line text, or too many): ${buildEnv.skipped.map((n) => plain(n)).join(', ')}`
        );
      }
      if (packed.method === 'folder') {
        log(
          'This folder is not a git repository, so the files were chosen by the folder and its .gitignore.'
        );
      }
      log(
        `Packed ${packed.count} files (${(packed.archive.length / (1024 * 1024)).toFixed(2)} MiB). No .env file, .git or node_modules leaves this computer.`
      );
      const created = await api(base, key, 'POST', '/api/v1/hosting/builds', {
        connectionId,
        sourceBytes: packed.archive.length,
        sourceHash: packed.hash,
        env: buildEnv.env,
      });
      if (created?.upToDate === true && typeof created.versionId === 'string') {
        log('Nothing changed since the live version: no build needed.');
        publishVersionId = created.versionId;
        upToDate = true;
      } else {
        const upload = prepareUpload(created?.uploadUrl, created?.uploadHeaders, base);
        log('Uploading the source...');
        let sent;
        try {
          sent = await fetchFn(upload.url, {
            method: 'PUT',
            headers: upload.headers,
            body: packed.archive,
            redirect: 'error',
          });
        } catch {
          throw new Error(
            'The upload could not be completed: the storage address did not answer, or sent the upload somewhere else. Run the deploy again.'
          );
        }
        if (!sent.ok)
          throw new Error(`The upload was refused (${sent.status}). Run the deploy again.`);
        await api(
          base,
          key,
          'POST',
          `/api/v1/hosting/builds/${encodeURIComponent(created.buildId)}/start`
        );
        // Ctrl-C while waiting: stop waiting, say the build carries on, and leave through the normal error path.
        let interrupted = false;
        const onInterrupt = () => {
          interrupted = true;
        };
        process.once('SIGINT', onInterrupt);
        try {
          publishVersionId = await followBuild({
            api: (method, path) => api(base, key, method, path),
            buildId: created.buildId,
            sleep: sleepFn,
            now,
            log,
            plain,
            shouldStop: () => interrupted,
          });
        } finally {
          process.removeListener('SIGINT', onInterrupt);
        }
      }
    }

    // (d) build
    if (!skipBuild && !remote) {
      // The build needs no key: whatever is in BRAINERCE_API_KEY stays out of its environment.
      const buildEnv = scrubSecrets({ ...env });
      const status = await spawnBuild({ cwd, env: buildEnv });
      if (status !== 0) throw new Error('The build failed, so nothing was uploaded.');
      if (!existsSync(artifactPath)) {
        throw new Error(
          'The build finished but .hosted/artifact.tar.gz is missing. Run `npm run build:hosted` and read its output.'
        );
      }
      archive = readFileSync(artifactPath);
      const built = readArchiveManifest(archive).builtForConnectionId;
      if (built !== connectionId) {
        throw new Error(
          `The build is for sales channel ${built}, not ${connectionId}. Nothing was uploaded.`
        );
      }
    }

    if (!remote) {
      // (e) the site of this channel (created once, on the first deploy)
      await ensureSite();

      // reserve a version and upload the archive straight to storage
      const reserved = await api(base, key, 'POST', '/api/v1/hosting/versions', {
        connectionId,
        sizeBytes: archive.length,
      });
      // Checked BEFORE the first byte is sent: where the archive goes, and which headers go with it.
      const upload = prepareUpload(reserved?.uploadUrl, reserved?.uploadHeaders, base);
      log(
        `Uploading version ${plain(reserved.number)} (${(archive.length / (1024 * 1024)).toFixed(2)} MiB)...`
      );
      let put;
      try {
        put = await fetchFn(upload.url, {
          method: 'PUT',
          headers: upload.headers,
          body: archive,
          redirect: 'error', // the storage address is the one that was checked; a redirect would send the archive elsewhere
        });
      } catch {
        throw new Error(
          'The upload could not be completed: the storage address did not answer, or sent the upload somewhere else. Run the deploy again.'
        );
      }
      if (!put.ok) throw new Error(`The upload was refused (${put.status}). Run the deploy again.`);

      // tell Brainerce the file is there, then wait for the publish
      await api(
        base,
        key,
        'POST',
        `/api/v1/hosting/versions/${encodeURIComponent(reserved.versionId)}/complete`
      );
      publishVersionId = reserved.versionId;
    }
    log(upToDate ? 'Checking the live version...' : 'Publishing...');
    const deadline = now() + POLL_TIMEOUT_MS;
    let version = null;
    while (now() < deadline) {
      await sleepFn(POLL_INTERVAL_MS);
      const current = await api(
        base,
        key,
        'GET',
        `/api/v1/hosting/versions/${encodeURIComponent(publishVersionId)}`
      );
      if (current.status === 'LIVE') {
        version = current;
        break;
      }
      if (current.status === 'FAILED') {
        throw new Error(
          `The publish failed: ${plain(current.error) || 'no reason given'}. The previous version keeps serving.`
        );
      }
    }
    if (!version) {
      throw new Error(
        `Still publishing after ${POLL_TIMEOUT_MS / 60000} minutes. It may finish on its own: run \`npm run deploy:hosted\` ` +
          'again to check, or look at the hosting page in the dashboard.'
      );
    }

    // (f) the ending: every live address, and one look at the primary one
    let addresses = { primary: null, all: [] };
    try {
      addresses = liveAddresses(
        await api(
          base,
          key,
          'GET',
          `/api/v1/hosting/site?connectionId=${encodeURIComponent(connectionId)}`
        )
      );
    } catch {
      /* the publish worked; the addresses are on the hosting page */
    }
    log(`\n✅  Version ${plain(version.number)} is live`);
    if (addresses.all.length === 0) {
      log('   Its address is on the hosting page in the dashboard.');
      return 0;
    }
    for (const address of addresses.all) log(`   ${plain(address)}`);
    if (noVerify || !addresses.primary) return 0;

    const checked = await verifyAddress({
      origin: addresses.primary,
      fetchFn,
      sleep: sleepFn,
      now,
    });
    if (checked.ok) {
      log(`Check passed: ${plain(addresses.primary)} answers.`);
      return 0;
    }
    warn(
      `⚠  Published, but the check could not reach ${plain(addresses.primary)}. ` +
        'A new address can take a minute to start answering: open it in your browser to be sure.'
    );
    if (strict) {
      warn('Exiting with an error because --strict is set.');
      return 1;
    }
    return 0;
  } catch (error) {
    warn(`❌  ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

// Only when run as a script: the gate test imports this file for `deviceLogin` and `runDeploy` and must not start a deploy.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runDeploy().then((code) => {
    process.exitCode = code;
  });
}
