/**
 * The helpers of `npm run deploy:hosted -- --remote`: what leaves this computer, and how the progress is followed.
 *
 * ⛔ What leaves the computer is decided HERE, not by the server:
 *   - the source is `git ls-files` (tracked and not ignored) when this is a git repository, otherwise a walk of the
 *     folder; either way `.env*`, `.git`, `node_modules`, build output and key or credential files are NEVER included
 *     (a local Docker build copies `.env` into a container on this computer, which is fine; a remote one would put the
 *     file into somebody else's storage). A `.npmrc` is sent ONLY as `sanitizeNpmrc` leaves it (a few install switches such
 *     as `legacy-peer-deps=true`; every token, password and private registry line is dropped);
 *   - the build environment is only `NEXT_PUBLIC_*` and `BRAINERCE_*` values (public by definition: Next inlines
 *     `NEXT_PUBLIC_*` into the page), read from the `.env` files the way `next build` reads them, then the shell; never
 *     `BRAINERCE_API_KEY`. The server and the builder check the same rule again.
 *
 * Pure functions with injected collaborators, so `check-hosted-deploy.mjs` can run every rule without a network.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { packSource, PackError } = require('./hosted-pack.cjs');

/** Mirrors MAX_SOURCE_BYTES in the backend (dto/hosting-builds.dto.ts) and the builder's download cap. */
export const MAX_SOURCE_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 20_000;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

const EXCLUDED_DIRS = new Set([
  '.git',
  'node_modules',
  '.next',
  '.open-next',
  '.hosted',
  '.wrangler',
  '.vercel',
  '.turbo',
  // Where a computer keeps its own credentials: never part of a storefront.
  '.aws',
  '.ssh',
  '.kube',
  '.gnupg',
  '.docker',
]);
const EXCLUDED_FILE = [
  /^\.env(\..*)?$/i,
  /^\.yarnrc(\.yml)?$/i,
  /^\.netrc$/i,
  /^\.htpasswd$/i,
  /^\.dev\.vars$/i,
  /^credentials(\..*)?\.json$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.(pem|key|p8|p12|pfx|keystore|jks|kdbx)$/i,
  // Data a person keeps next to a project by accident: databases, backups, service-account and secrets files.
  /\.(sqlite3?|db|bak)$/i,
  /(service[-_]?account|adminsdk)[^/]*\.json$/i,
  /(secret|credential)s?[^/]*\.(json|ya?ml|toml|ini|txt)$/i,
];

/** The only `.npmrc` settings that are sent (all of them install switches); every other line is dropped. */
const NPMRC_KEEP = new Set([
  'legacy-peer-deps',
  'strict-peer-deps',
  'auto-install-peers',
  'engine-strict',
  'install-strategy',
  'prefer-dedupe',
  'package-lock',
  'save-exact',
  'fund',
  'audit',
]);
const NPMRC_VALUE = /^(true|false|nested|hoisted|shallow|linked)$/i;

function npmjsRegistry(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      url.hostname === 'registry.npmjs.org' &&
      !url.username &&
      !url.password &&
      !url.port
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/**
 * What may leave this computer of a `.npmrc`. An ALLOWLIST, not a list of bad words: a `.npmrc` carries registry tokens
 * (`//registry.example.com/:_authToken=...`, `_auth`, `_password`) and private registry addresses, and it can also turn on
 * things that run code (`script-shell`, `node-options`, `ignore-scripts=false`). So only the install switches in `NPMRC_KEEP`
 * with a plain true/false-style value survive, plus `registry=` when it is the public npm registry. Comments, blank lines and
 * everything else are dropped; an empty result means the file is not sent at all.
 * ⛔ MIRRORED in the backend (hosting-github-source.ts, `sanitizeNpmrc`): change one, change both.
 */
export function sanitizeNpmrc(text) {
  const kept = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    const value = line
      .slice(eq + 1)
      .trim()
      .replace(/^(["'])(.*)\1$/, '$2');
    if (NPMRC_KEEP.has(key) && NPMRC_VALUE.test(value)) kept.push(`${key}=${value.toLowerCase()}`);
    else if (key === 'registry' && npmjsRegistry(value)) kept.push(`registry=${npmjsRegistry(value)}`);
  }
  return kept.length > 0 ? `${kept.join('\n')}\n` : '';
}

/** `true` for a `.npmrc` at any depth: it is sent sanitized (see `sanitizeNpmrc`), never as it is. */
export function isNpmrcPath(rel) {
  return /(^|\/)\.npmrc$/i.test(rel);
}

/** `true` for a path (relative, '/' separators) that must never be uploaded. */
export function isExcludedSourcePath(rel) {
  const parts = rel.split('/');
  if (parts.some((part) => EXCLUDED_DIRS.has(part))) return true;
  const name = parts[parts.length - 1];
  return EXCLUDED_FILE.some((re) => re.test(name));
}

function gitFileList(root) {
  try {
    const out = execFileSync(
      'git',
      ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }
    );
    return out.split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

function walk(root, rel = '') {
  const out = [];
  for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRS.has(entry.name)) out.push(...walk(root, child));
    } else {
      out.push(child);
    }
  }
  return out;
}

/**
 * A matcher for the project's `.gitignore`, used only when there is no git to ask (a folder that is not a repository).
 * Deliberately conservative: a `!` line (which would bring a file back) is ignored, so the worst a pattern we do not
 * understand can do is leave a file OUT. `*`, `**`, `?`, a leading `/` and a trailing `/` are understood.
 */
export function gitignoreMatcher(text) {
  const rules = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/\s+$/, '');
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    if (line.endsWith('/')) line = line.slice(0, -1);
    const anchored = line.includes('/');
    line = line.replace(/^\//, '');
    let source = '';
    for (let i = 0; i < line.length; i += 1) {
      const c = line[i];
      if (c === '*' && line[i + 1] === '*') {
        source += '.*';
        i += line[i + 2] === '/' ? 2 : 1;
      } else if (c === '*') source += '[^/]*';
      else if (c === '?') source += '[^/]';
      else source += c.replace(/[.+^$](){}|[\]\\]/g, '\\$&');
    }
    if (source) rules.push(new RegExp(`${anchored ? '^' : '(?:^|/)'}${source}(?:/|$)`));
  }
  return (rel) => rules.some((re) => re.test(rel));
}

/**
 * Every file of the store that may be uploaded, as `{ path, content }`. Symbolic links and anything that is not a
 * regular file are skipped. Throws a readable `PackError` when a limit is passed.
 *
 * Git is asked from `root` itself (`git -C root`), so a project that lives in a SUBFOLDER of a repository is listed by that
 * repository's own rules. Only when git cannot answer (not a repository, or not installed) the folder is walked, and then
 * `.gitignore` is honoured and `method` says so.
 */
export function collectSourceFiles(root, { list = gitFileList } = {}) {
  const fromGit = list(root);
  let listed = fromGit;
  if (!listed) {
    const ignored = existsSync(join(root, '.gitignore'))
      ? gitignoreMatcher(readFileSync(join(root, '.gitignore'), 'utf8'))
      : () => false;
    listed = walk(root).filter((rel) => !ignored(rel.replace(/\\/g, '/')));
  }
  const files = [];
  for (const raw of listed) {
    const rel = raw.replace(/\\/g, '/');
    if (isExcludedSourcePath(rel)) continue;
    let stat;
    try {
      stat = lstatSync(join(root, rel));
    } catch {
      continue; // tracked but deleted
    }
    if (!stat.isFile()) continue;
    if (stat.size > MAX_FILE_BYTES) {
      throw new PackError(
        `${rel} is ${(stat.size / (1024 * 1024)).toFixed(1)} MiB. Keep large files out of the project (or in .gitignore) to build remotely.`
      );
    }
    let content = readFileSync(join(root, rel));
    if (isNpmrcPath(rel)) {
      const clean = sanitizeNpmrc(content.toString('utf8'));
      if (!clean) continue;
      content = Buffer.from(clean, 'utf8');
    }
    files.push({ path: rel, content });
    if (files.length > MAX_FILES) {
      throw new PackError(
        `The project has more than ${MAX_FILES} files. Add the generated ones to .gitignore.`
      );
    }
  }
  return { files, method: fromGit ? 'git' : 'folder' };
}

/** The archive to upload and its sha256. Throws a readable error when the project cannot be built remotely. */
export function packProjectSource(root, options) {
  const { files, method } = collectSourceFiles(root, options);
  const paths = new Set(files.map((f) => f.path));
  if (!paths.has('package.json')) throw new PackError('There is no package.json in this folder.');
  // A missing npm lockfile is a warning, not a stop (the platform builder installs with `npm install` and says so in its log):
  // a project that uses pnpm, yarn or bun must still be publishable, as it is on any other host.
  const lockfile = paths.has('package-lock.json')
    ? 'npm'
    : paths.has('pnpm-lock.yaml')
      ? 'pnpm'
      : paths.has('yarn.lock')
        ? 'yarn'
        : paths.has('bun.lock') || paths.has('bun.lockb')
          ? 'bun'
          : 'none';
  if (!paths.has('scripts/build-hosted.mjs')) {
    throw new PackError(
      'This project has no hosting build script. Run `npx create-brainerce-store add-hosting` first.'
    );
  }
  const { archive, count } = packSource(files);
  if (archive.length > MAX_SOURCE_BYTES) {
    throw new PackError(
      `The source is ${(archive.length / (1024 * 1024)).toFixed(1)} MiB packed; the limit is ${MAX_SOURCE_BYTES / (1024 * 1024)} MiB. Add generated files to .gitignore.`
    );
  }
  return {
    archive,
    count,
    method,
    lockfile,
    hash: createHash('sha256').update(archive).digest('hex'),
  };
}

/** The sentence that goes with a lockfile that is not npm's (null = nothing to say). Hosting installs and builds with npm only. */
export function lockfileNote(lockfile) {
  if (lockfile === 'npm') return null;
  if (lockfile === 'none') {
    return 'There is no package-lock.json, so the build runs "npm install", which may pick newer versions than the ones you tested. Run `npm install` once and commit package-lock.json for the same versions every time.';
  }
  return `This project locks its packages with ${lockfile}, and hosting installs with npm only: the build runs "npm install", not the versions ${lockfile} locked, and a build script that calls ${lockfile} fails. Run \`npm install\` once and commit package-lock.json to build the versions you chose.`;
}

// -------------------------------------------------------------------------------------------------------------------
// The build environment
// -------------------------------------------------------------------------------------------------------------------

/**
 * ⛔ A CLOSED list, not "a prefix minus a blocklist": a prefix lets any future `BRAINERCE_*` secret or local path (the deploy key,
 * the home folder, a token a script adds) leave the computer unnoticed. `NEXT_PUBLIC_*` is public by definition (Next inlines it into
 * the page), and these are the only `BRAINERCE_*` settings the storefront reads while it builds.
 * ⛔ MIRRORED in the backend (hosting-build-env.ts) and the builder (infra/hosting-builder/src/logic.ts), each of which checks again.
 */
const BRAINERCE_BUILD_NAMES = [
  'BRAINERCE_API_URL',
  'BRAINERCE_READ_CACHE',
  'BRAINERCE_PUBLIC_CACHE',
  'BRAINERCE_CONNECTION_ID',
  'BRAINERCE_SALES_CHANNEL_ID',
  'BRAINERCE_CLIENT_NAME',
];
const ENV_NAME = new RegExp(`^(NEXT_PUBLIC_[A-Z0-9_]{1,80}|${BRAINERCE_BUILD_NAMES.join('|')})$`);
const MAX_VARS = 40;
const MAX_VALUE = 2000;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** `KEY=value` lines of an env file: optional `export`, single or double quotes, `#` comments. No interpolation. */
export function parseEnvText(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    let value = m[2];
    const quoted = /^(['"])(.*)\1$/.exec(value);
    if (quoted) value = quoted[2];
    else value = value.replace(/\s+#.*$/, '');
    out[m[1]] = value;
  }
  return out;
}

/**
 * The versions of the two build tools that the project's lockfile pins, read without installing anything (null = not pinned).
 * A remote build whose lockfile does not carry them installs them first, which takes minutes of a 5 minute limit: the deploy
 * tells the person once, before uploading, how to make every later build skip that.
 */
export function lockedToolVersions(root) {
  const out = { '@opennextjs/cloudflare': null, wrangler: null };
  let lock;
  try {
    lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf-8'));
  } catch {
    return out;
  }
  for (const name of Object.keys(out)) {
    const v2 = lock?.packages?.[`node_modules/${name}`]?.version;
    const v1 = lock?.dependencies?.[name]?.version;
    out[name] = typeof v2 === 'string' ? v2 : typeof v1 === 'string' ? v1 : null;
  }
  return out;
}

/**
 * The environment of the build: `.env`, `.env.production`, `.env.local`, `.env.production.local` (later wins, as in
 * `next build`), then the shell. Only the allowed names; values that are not plain one-line text are left out and named
 * in `skipped` so the person can see why.
 */
export function readBuildEnv(root, env = process.env) {
  const merged = {};
  for (const file of ['.env', '.env.production', '.env.local', '.env.production.local']) {
    const path = join(root, file);
    if (existsSync(path)) Object.assign(merged, parseEnvText(readFileSync(path, 'utf8')));
  }
  for (const [name, value] of Object.entries(env)) {
    if (typeof value === 'string' && ENV_NAME.test(name)) merged[name] = value;
  }
  const out = {};
  const skipped = [];
  for (const name of Object.keys(merged).sort()) {
    if (!ENV_NAME.test(name)) continue;
    const value = merged[name];
    if (typeof value !== 'string' || value.length > MAX_VALUE || CONTROL.test(value)) {
      skipped.push(name);
      continue;
    }
    if (Object.keys(out).length >= MAX_VARS) {
      skipped.push(name);
      continue;
    }
    out[name] = value;
  }
  return { env: out, skipped };
}

// -------------------------------------------------------------------------------------------------------------------
// Following a build
// -------------------------------------------------------------------------------------------------------------------

/** The server stops a build at about 12 minutes (RUN_LIMIT_MS in the backend: the builder's 10 minute script limit plus a margin); the CLI gives up a little later. */
export const BUILD_POLL_TIMEOUT_MS = 14 * 60 * 1000;
export const BUILD_POLL_INTERVAL_MS = 3000;

const STAGE_LABELS = {
  downloaded: 'Source received',
  installed: 'Packages installed',
  done: 'Built',
};

/**
 * Polls one build until it is a version (returns its id), or fails (throws with the reason and the last log lines).
 * `api(method, path)` and `plain(text)` are the deploy script's own helpers, so every server text is cleaned the same way.
 */
/** How many polls in a row may fail to reach the server (or get a 5xx) before the deploy gives up: about 18 seconds. */
export const BUILD_POLL_MAX_MISSES = 6;

/**
 * What to show of a failed build's log. The builder prints the lines that mention an error first, then the end of the log; the
 * end alone is often only a wrapper's stack trace, so those error lines (when present) come first, then the last few lines.
 */
export function failureExcerpt(logTail) {
  const lines = String(logTail ?? '')
    .split('\n')
    .filter((l) => l.trim());
  const marker = lines.findIndex((l) =>
    l.startsWith('--- the lines of the build log that mention an error')
  );
  if (marker < 0) return lines.slice(-15);
  const end = lines.findIndex((l, i) => i > marker && l.startsWith('--- the end of the build log'));
  const errors = lines.slice(marker + 1, end < 0 ? undefined : end).slice(0, 12);
  const tail = end < 0 ? [] : lines.slice(end + 1).slice(-6);
  return [...errors, ...(tail.length ? ['...', ...tail] : [])];
}

export async function followBuild({
  api,
  buildId,
  sleep,
  now,
  log,
  plain,
  timeoutMs = BUILD_POLL_TIMEOUT_MS,
  shouldStop = () => false,
}) {
  const deadline = now() + timeoutMs;
  const shown = new Set();
  let lastStatus = '';
  let misses = 0;
  while (now() < deadline) {
    if (shouldStop()) {
      throw new Error(
        'Stopped waiting. The build keeps going on Brainerce and publishes by itself: run this again in a couple of minutes (an unchanged source is recognised, so nothing is built twice).'
      );
    }
    let build;
    try {
      build = await api('GET', `/api/v1/hosting/builds/${encodeURIComponent(buildId)}`);
      misses = 0;
    } catch (error) {
      // A refusal the server meant (404, 401, 403...) ends it; a dropped connection or a 5xx is waited out, a few times.
      const status = typeof error?.status === 'number' ? error.status : null;
      const meant = status !== null && status < 500 && status !== 408 && status !== 429;
      misses += 1;
      if (meant) throw error;
      if (misses > BUILD_POLL_MAX_MISSES) {
        // Not a refusal: Brainerce was out of reach for the whole wait. The build is on our side and goes on without this terminal.
        throw new Error(
          `Brainerce did not answer for about ${Math.round((BUILD_POLL_MAX_MISSES * BUILD_POLL_INTERVAL_MS) / 1000)} seconds (${plain(String(error?.message ?? error))}). The build keeps going and publishes by itself: run this again in a couple of minutes (an unchanged source is recognised, so nothing is built twice).`
        );
      }
      if (misses === 1) log('   Lost the connection for a moment, still waiting...');
      await sleep(BUILD_POLL_INTERVAL_MS);
      continue;
    }
    for (const line of String(build.logTail ?? '').split('\n')) {
      const m = /^T \d+s (\w+)\s*$/.exec(line.trim());
      if (m && STAGE_LABELS[m[1]] && !shown.has(m[1])) {
        shown.add(m[1]);
        log(`   ${STAGE_LABELS[m[1]]}`);
      }
    }
    if (build.status !== lastStatus) {
      if (build.status === 'QUEUED') log('Waiting for a build slot...');
      if (build.status === 'RUNNING' && lastStatus !== 'RUNNING') log('Building on Brainerce...');
      lastStatus = build.status;
    }
    if (build.status === 'FAILED') {
      const tail = failureExcerpt(build.logTail)
        .map((l) => `   ${plain(l)}`)
        .join('\n');
      throw new Error(
        `The remote build failed: ${plain(build.error) || 'no reason given'}.${tail ? `\n${tail}` : ''}`
      );
    }
    if (
      (build.status === 'PUBLISHING' || build.status === 'DONE') &&
      typeof build.versionId === 'string'
    ) {
      return build.versionId;
    }
    await sleep(BUILD_POLL_INTERVAL_MS);
  }
  throw new Error(
    'The remote build is taking longer than expected. It may still finish: run `npm run deploy:hosted -- --remote` again to check.'
  );
}
