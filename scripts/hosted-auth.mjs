/**
 * The saved sign-in of `npm run deploy:hosted`, shared by the deploy script and its checks.
 *
 * After a browser approval the server can hand back a long-lived REFRESH TOKEN (`hrt_...`). It is kept in
 * `~/.brainerce/hosting-credentials.json` (the folder can be moved with BRAINERCE_HOME), one entry per API address and
 * sales channel, so the next deploy from this computer signs in again without opening the browser. Each refresh
 * ROTATES the token: the new one is written to disk BEFORE the fresh deploy key is used, so a crash never loses the
 * only valid secret.
 *
 * ⛔ The file holds the refresh token, a label for this computer and a timestamp, nothing else. It is read and written
 *    only here. Nothing in this file ever prints, logs or passes to a child process a token or a key, and no server
 *    answer body is ever shown (a body can carry a secret): only a status number is.
 * ⛔ A missing, unreadable or malformed file means "not signed in", never a crash. A failed write prints one calm line
 *    and the deploy goes on exactly as it did before saved sign-ins existed.
 *
 * Node built-ins only: no dependency lands in a store for this.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, hostname as osHostname } from 'node:os';
import { isAbsolute, join, resolve, win32 } from 'node:path';

export const REQUEST_TIMEOUT_MS = 15_000;
const FILE_NAME = 'hosting-credentials.json';
/** A refresh token from the server: `hrt_` and a URL-safe body. Anything else is ignored, never stored. */
const REFRESH_TOKEN_PATTERN = /^hrt_[A-Za-z0-9_-]{4,512}$/;
const MACHINE_LABEL_MAX = 80;

export const isRefreshToken = (value) =>
  typeof value === 'string' && REFRESH_TOKEN_PATTERN.test(value);

/**
 * Text from a server, made safe for a terminal: no control or bidi characters, one line, at most 300 characters, and
 * anything shaped like a deploy key (`brainerce_...`) or a refresh token (`hrt_...`) replaced by `[redacted]` (a proxy
 * or a firewall can echo a credential back in an error text).
 */
export const plain = (value) =>
  [
    ...String(value ?? '')
      .replace(/\p{C}/gu, ' ')
      .replace(/\s+/g, ' ')
      .replace(/(?:brainerce|hrt)_[A-Za-z0-9_-]+/g, '[redacted]')
      .trim(),
  ]
    .slice(0, 300)
    .join('');

// ---------------------------------------------------------------------------------------------------------------------
// Where the deploy key and the refresh token may be sent
// ---------------------------------------------------------------------------------------------------------------------

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
/** The API hosts of Brainerce itself. Any other host needs `--allow-custom-api`. */
const BRAINERCE_API_HOSTS = new Set(['api.brainerce.com', 'api-staging.brainerce.com']);

export const isLoopbackHost = (hostname) => LOOPBACK_HOSTS.has(String(hostname).toLowerCase());

/** Raised when an API address may not receive a credential. The message is one plain sentence a person can act on. */
export class ApiDestinationError extends Error {}

/**
 * Why a credential (deploy key, refresh token) must NOT be sent to this API address, as one plain sentence, or `null`
 * when it may. https is required (plain http only for a loopback host), and the host must be one of Brainerce's own, a
 * loopback host, or allowed on purpose with `--allow-custom-api`. A repo's `.env.local` can set BRAINERCE_API_URL, so
 * the address is never trusted just because it is configured.
 */
export function apiDestinationProblem(apiBase, { allowCustomApi = false } = {}) {
  let url;
  try {
    url = new URL(String(apiBase));
  } catch {
    return 'The API address is not a valid URL, so nothing was sent.';
  }
  const host = plain(url.hostname) || 'that host';
  const loopback = isLoopbackHost(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    return `Nothing was sent to ${host}: the API address must start with https:// (plain http is only accepted for localhost), even with --allow-custom-api.`;
  }
  if (!loopback && !BRAINERCE_API_HOSTS.has(url.hostname) && !allowCustomApi) {
    return `Nothing was sent to ${host}: it is not a Brainerce API host. If you run this API yourself and trust it, add --allow-custom-api.`;
  }
  return null;
}

/** Throws an ApiDestinationError when the address may not receive a credential. Call it BEFORE any request. */
export function assertApiDestination(apiBase, options) {
  const problem = apiDestinationProblem(apiBase, options);
  if (problem) throw new ApiDestinationError(problem);
}

/** Raised when the server could not be asked (network error, 5xx, 429, an older server). The stored login is kept. */
export class AuthUnavailableError extends Error {}

/** POST a JSON body and read the answer. Never throws; never exposes the body to a caller that would print it. */
export async function postJson(fetchFn, url, body) {
  let res;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      // ⛔ A 307/308 would re-send this body (it can carry a refresh token) to wherever the server points. Never follow.
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    return { networkError: true, status: 0, data: null };
  }
  let data = null;
  try {
    data = JSON.parse(await res.text());
  } catch {
    /* not JSON */
  }
  return { networkError: false, status: res.status, data };
}

// ---------------------------------------------------------------------------------------------------------------------
// The label of this computer
// ---------------------------------------------------------------------------------------------------------------------

/** Printable text only, at most 80 characters counted as code points (never splitting a surrogate pair). */
const cleanText = (value) =>
  String(value ?? '')
    .replace(/[\p{C}\p{Z}]+/gu, ' ')
    .trim();

const clipLabel = (value) => [...cleanText(value)].slice(0, MACHINE_LABEL_MAX).join('');

export function machineLabel({ hostname = osHostname(), platform = process.platform } = {}) {
  const clean = cleanText;
  const suffix = ` (${clean(platform) || 'unknown'})`;
  const room = Math.max(1, MACHINE_LABEL_MAX - [...suffix].length);
  const name = [...(clean(hostname) || 'computer')].slice(0, room).join('').trim() || 'computer';
  return `${name}${suffix}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The credentials file
// ---------------------------------------------------------------------------------------------------------------------

/** BRAINERCE_HOME moves the folder. A relative one is resolved against the user's home folder, never the project folder. */
export function credentialsDir(env = process.env) {
  const override = String(env.BRAINERCE_HOME || '').trim();
  if (!override) return join(homedir(), '.brainerce');
  return isAbsolute(override) ? override : resolve(homedir(), override);
}

export const credentialsPath = (env = process.env) => join(credentialsDir(env), FILE_NAME);

const entryKey = (apiBase, connectionId) =>
  `${String(apiBase).replace(/\/+$/, '')}|${connectionId}`;

function validEntry(value) {
  return (
    value &&
    typeof value === 'object' &&
    isRefreshToken(value.refreshToken) &&
    typeof value.machineLabel === 'string' &&
    typeof value.savedAt === 'string'
  );
}

/** The whole file as `{ version: 1, logins }`. Anything unexpected reads as an empty store. */
function readStore(env) {
  // A prototype-less map: an entry named `__proto__` in a hand-edited file stays a plain key.
  const logins = Object.create(null);
  try {
    const raw = JSON.parse(readFileSync(credentialsPath(env), 'utf-8'));
    if (
      raw &&
      raw.version === 1 &&
      raw.logins &&
      typeof raw.logins === 'object' &&
      !Array.isArray(raw.logins)
    ) {
      for (const [key, value] of Object.entries(raw.logins)) {
        if (validEntry(value)) {
          logins[key] = {
            refreshToken: value.refreshToken,
            machineLabel: clipLabel(value.machineLabel) || 'this computer',
            savedAt: value.savedAt,
          };
        }
      }
    }
  } catch {
    /* no file, unreadable, or not JSON: not signed in */
  }
  return { version: 1, logins };
}

/**
 * Restricts the file to the current user on Windows (best effort, never fatal). No shell, array arguments, and icacls
 * is run by its absolute path under %SystemRoot%\System32, never found through the current directory or the PATH. The
 * account is `DOMAIN\USER` when both are known. When icacls cannot be found the file is left as it is and one calm line
 * says so.
 */
function restrictOnWindows(file, { spawn, env, exists, log }) {
  const name = String(env.USERNAME || '').trim();
  const domain = String(env.USERDOMAIN || '').trim();
  const user = name && domain ? `${domain}\\${name}` : name;
  if (!user || /[\r\n\0"]/.test(user)) return;
  const root = String(env.SystemRoot || env.SYSTEMROOT || env.windir || '').trim();
  const icacls = root ? win32.join(root, 'System32', 'icacls.exe') : '';
  if (!icacls || !win32.isAbsolute(icacls) || !exists(icacls)) {
    log(
      'Could not restrict the saved sign-in to your account on this computer (icacls was not found). The deploy goes on.'
    );
    return;
  }
  try {
    spawn(icacls, [file, '/inheritance:r', '/grant:r', `${user}:(F)`], {
      shell: false,
      windowsHide: true,
      stdio: 'ignore',
    });
  } catch {
    /* best effort */
  }
}

const STALE_TMP_PATTERN = /^\.hosting-credentials\.json\..*\.tmp$/;
const STALE_TMP_MS = 60 * 60 * 1000;

/** Removes temp files of a write that was cut short (a crash between the write and the rename). Best effort, never fatal. */
function sweepStaleTempFiles(dir) {
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !STALE_TMP_PATTERN.test(entry.name)) continue;
      try {
        const path = join(dir, entry.name);
        if (Date.now() - statSync(path).mtimeMs > STALE_TMP_MS) rmSync(path, { force: true });
      } catch {
        /* one file that cannot be removed does not matter */
      }
    }
  } catch {
    /* best effort */
  }
}

/** Atomic: a temp file in the same folder (never loose, even for a moment), then a rename. */
function writeStore(store, { env, platform, spawn, exists, log }) {
  const dir = credentialsDir(env);
  const file = credentialsPath(env);
  const posix = platform !== 'win32';
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  sweepStaleTempFiles(dir);
  if (posix) {
    try {
      chmodSync(dir, 0o700); // also tightens a folder that already existed with a looser mode
    } catch {
      /* the file mode below still protects the token */
    }
  }
  const tmp = join(dir, `.${FILE_NAME}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    writeFileSync(tmp, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    if (posix)
      chmodSync(tmp, 0o600); // the umask can have narrowed the mode we asked for, never widened it
    else restrictOnWindows(tmp, { spawn, env, exists, log });
    renameSync(tmp, file);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw error;
  }
}

const defaults = (options = {}) => ({
  env: options.env ?? process.env,
  platform: options.platform ?? process.platform,
  spawn: options.spawn ?? spawnSync,
  exists: options.exists ?? existsSync,
  log: options.log ?? console.log,
});

/** The stored login for this API address and sales channel, or `null`. */
export function loadLogin(apiBase, connectionId, options = {}) {
  const { env } = defaults(options);
  const entry = readStore(env).logins[entryKey(apiBase, connectionId)];
  return entry ? { ...entry } : null;
}

/** Saves a login. Returns whether it was written; on a failure prints one calm line (no secret) and returns false. */
export function saveLogin(
  apiBase,
  connectionId,
  { refreshToken, machineLabel: label },
  options = {}
) {
  const d = defaults(options);
  if (!isRefreshToken(refreshToken)) return false;
  try {
    const store = readStore(d.env);
    store.logins[entryKey(apiBase, connectionId)] = {
      refreshToken,
      machineLabel: clipLabel(label || machineLabel()) || 'this computer',
      savedAt: new Date().toISOString(),
    };
    writeStore(store, d);
    return true;
  } catch (error) {
    const code = error && typeof error.code === 'string' ? ` (${error.code})` : '';
    d.log(
      `Could not save the sign-in on this computer${code}. The deploy goes on, and the next one will ask you to sign in again.`
    );
    return false;
  }
}

/**
 * Removes a stored login. With `ifToken` only an entry that STILL holds that token is removed: a deploy that was
 * refused a stale token must not wipe the rotated one a concurrent deploy has just saved.
 * Returns whether an entry was removed.
 */
export function deleteLogin(apiBase, connectionId, options = {}, { ifToken } = {}) {
  const d = defaults(options);
  const key = entryKey(apiBase, connectionId);
  try {
    const store = readStore(d.env);
    const entry = store.logins[key];
    if (!entry || (ifToken !== undefined && entry.refreshToken !== ifToken)) return false;
    delete store.logins[key];
    if (Object.keys(store.logins).length === 0) {
      rmSync(credentialsPath(d.env), { force: true });
    } else {
      writeStore(store, d);
    }
    return true;
  } catch {
    d.log('Could not update the saved sign-in on this computer.');
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Refresh
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Trades a refresh token for a fresh deploy key. Resolves with `{ apiKey, expiresAt, refreshToken }` (the refresh token
 * is the NEW one, or `null` if the server sent none), or `null` when the server refuses the credential (expired,
 * revoked, copied, no longer allowed). Throws AuthUnavailableError when the server could not be asked.
 */
export async function refreshAccess({
  apiBase,
  refreshToken,
  fetchFn = globalThis.fetch,
  allowCustomApi = false,
}) {
  const base = String(apiBase).replace(/\/+$/, '');
  assertApiDestination(base, { allowCustomApi }); // the refresh token never goes to an address that is not allowed
  const answer = await postJson(fetchFn, `${base}/api/v1/hosting/device-auth/refresh`, {
    refreshToken,
  });
  if (answer.networkError) throw new AuthUnavailableError(`Could not reach ${plain(base)}.`);
  if (answer.status === 400 || answer.status === 401 || answer.status === 403) return null;
  if (answer.status !== 200 || typeof answer.data?.apiKey !== 'string' || !answer.data.apiKey) {
    throw new AuthUnavailableError(`The server answered ${answer.status}.`);
  }
  return {
    apiKey: answer.data.apiKey,
    expiresAt: answer.data.expiresAt,
    refreshToken: isRefreshToken(answer.data.refreshToken) ? answer.data.refreshToken : null,
  };
}

/**
 * Signs in from the stored login of this API address and sales channel. Resolves with `{ apiKey, expiresAt }`, or
 * `null` when the caller must run the browser sign-in (nothing stored, the server refused it, or it could not be asked).
 * A refused login is deleted; one that could not be checked is kept. The rotated token is saved BEFORE this returns,
 * i.e. before the key is used.
 */
export async function signInWithStoredLogin({
  apiBase,
  connectionId,
  fetchFn = globalThis.fetch,
  options = {},
  allowCustomApi = false,
}) {
  const d = defaults(options);
  assertApiDestination(apiBase, { allowCustomApi }); // thrown, not swallowed: not "sign in again", but "fix the address"
  const stored = loadLogin(apiBase, connectionId, options);
  if (!stored) return null;
  let refreshed;
  try {
    refreshed = await refreshAccess({
      apiBase,
      refreshToken: stored.refreshToken,
      fetchFn,
      allowCustomApi,
    });
  } catch (error) {
    d.log(
      `Could not check the sign-in saved on this computer. ${error instanceof Error ? error.message : ''} ` +
        'Signing in again in the browser.'
    );
    return null;
  }
  if (!refreshed) {
    deleteLogin(apiBase, connectionId, options, { ifToken: stored.refreshToken });
    d.log(
      'The sign-in saved on this computer is no longer valid. Signing in again in the browser.'
    );
    return null;
  }
  if (refreshed.refreshToken) {
    saveLogin(
      apiBase,
      connectionId,
      { refreshToken: refreshed.refreshToken, machineLabel: stored.machineLabel },
      options
    );
  }
  d.log(`Signed in with the login saved on this computer (${stored.machineLabel}).`);
  return { apiKey: refreshed.apiKey, expiresAt: refreshed.expiresAt };
}

/**
 * Ends the saved sign-in: tells the server, then forgets it here whatever the server answered. Resolves with
 * `{ wasSignedIn, serverEnded }`: whether a login was stored, and whether the server confirmed it ended (a 200).
 */
export async function signOutStoredLogin({
  apiBase,
  connectionId,
  fetchFn = globalThis.fetch,
  options = {},
  allowCustomApi = false,
}) {
  const stored = loadLogin(apiBase, connectionId, options);
  if (!stored) return { wasSignedIn: false, serverEnded: false };
  const base = String(apiBase).replace(/\/+$/, '');
  assertApiDestination(base, { allowCustomApi });
  const answer = await postJson(fetchFn, `${base}/api/v1/hosting/device-auth/logout`, {
    refreshToken: stored.refreshToken,
  });
  deleteLogin(apiBase, connectionId, options, { ifToken: stored.refreshToken });
  return { wasSignedIn: true, serverEnded: !answer.networkError && answer.status === 200 };
}
