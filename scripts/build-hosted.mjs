/* eslint-disable no-console */
/**
 * Builds this storefront for Brainerce hosting and packs it into one archive: `.hosted/artifact.tar.gz`.
 *
 * Run: npm run build:hosted        then:  npm run deploy:hosted -- --skip-build   (or just `npm run deploy:hosted`)
 *
 * What it does, in order:
 *   1. checks this computer (Node 20+, a valid sales channel id, the store currency of a template store, no static file over 24 MiB,
 *      and no source that cannot run on Cloudflare Workers: jsdom, child_process, sharp, writing files), then
 *      reads the sales channel id this build is FOR (NEXT_PUBLIC_BRAINERCE_SALES_CHANNEL_ID, from the environment or
 *      `.env.local`). ⛔ NEXT_PUBLIC_* values are inlined into the bundle at build time, so one build belongs to exactly
 *      one sales channel; the id is written into the archive and the server refuses an archive built for another channel.
 *   2. checks the two Cloudflare build tools are installed at the pinned versions. If one is missing it is installed ONCE
 *      as a devDependency (`npm install --save-dev --save-exact`), so a later `npm install` or `npm ci` keeps it and this
 *      step is a no-op from then on.
 *   3. writes its own `open-next.config.ts` and `wrangler.jsonc` into `.hosted/config/`, runs
 *      `opennextjs-cloudflare build` and bundles the Worker with `wrangler deploy --dry-run` (nothing is deployed,
 *      nothing needs a Cloudflare account), both pointed at those two files. A `wrangler.jsonc` or
 *      `open-next.config.ts` of your own in the project folder is never read, moved or deleted.
 *   4. packs the Worker and the static files into the archive and checks the hosting limits on your machine.
 *
 * Needs Node 20 or newer. The build runs on this computer, Windows included (OpenNext does not officially support Windows,
 * but a direct build has worked on real stores). `--docker` (or BRAINERCE_HOSTED_DOCKER=1) runs it inside a Linux container
 * instead; Docker Desktop must be running.
 *
 * Exits through `process.exitCode`, never `process.exit()` (see fetch-store-info.mjs for why).
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  detectProject,
  findWorkerWarnings,
  readChannelId,
  runLocalChecks,
} from './hosted-checks.mjs';
import { loadSharp, shrinkDeadlineMs, shrinkImages, shrinkSummaryLines } from './hosted-images.mjs';

const require = createRequire(import.meta.url);
const { packArtifact, PackError, LIMITS } = require('./hosted-pack.cjs');

/**
 * Pinned: the combination the hosting service was tested with. Bumping either one is a hosting change, not a chore.
 * ⛔ Mirrored in the scaffolder (HOSTING_TOOL_VERSIONS in src/scaffold.ts, which writes them into package.json): a gate
 *    check compares the two.
 */
export const OPENNEXT_VERSION = '1.20.16';
export const WRANGLER_VERSION = '4.158.0';

/** Mirrors HOSTING_RUNTIME in the backend (apps/backend/src/modules/hosting/hosting.constants.ts). */
const COMPATIBILITY_DATE = '2025-10-01';
const COMPATIBILITY_FLAGS = ['nodejs_compat', 'global_fetch_strictly_public'];

/** Written into the two config files of an OLD build that crashed half way, so they can be told from a project's own. */
const MARKER = 'brainerce-hosted-build';

const root = process.cwd();

/** Where everything lives for a project folder. Absolute paths: the tools are told exactly which files to read. */
export function hostedPaths(projectRoot) {
  const outDir = join(projectRoot, '.hosted');
  const configDir = join(outDir, 'config');
  return {
    outDir,
    configDir,
    bundleDir: join(outDir, 'bundle'),
    artifactPath: join(outDir, 'artifact.tar.gz'),
    openNextConfig: join(configDir, 'open-next.config.ts'),
    wranglerConfig: join(configDir, 'wrangler.jsonc'),
    openNextOutput: join(projectRoot, '.open-next'),
  };
}

/**
 * The Next.js versions `@opennextjs/cloudflare` accepts (its peer range: `>=15.5.29 <16 || >=16.4.5`, checked on npm for
 * 1.20.16). Anything else makes `npm install` stop with ERESOLVE, which the log shows as an unreadable dependency tree.
 * ⛔ Moves with OPENNEXT_VERSION: read the new version's `peerDependencies.next` when bumping it.
 */
export const NEXT_MIN_15 = [15, 5, 29];
export const NEXT_MIN_16 = [16, 4, 5];

/** `{ major, minor, patch }` of the first `x.y.z` in a string, or `null`. A pre-release suffix is ignored. */
export function parseVersion(text) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(text ?? ''));
  return m ? { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) } : null;
}

/** `true` when OpenNext accepts this Next.js version: 15.5.29 and newer 15.x, or 16.4.5 and newer. */
export function nextVersionSupported(version) {
  const v = typeof version === 'object' && version !== null ? version : parseVersion(version);
  if (!v) return true; // not a version we can read: not our call to refuse
  const atLeast = (min) =>
    v.minor > min[1] || (v.minor === min[1] && v.patch >= min[2]);
  if (v.major > 16) return true;
  if (v.major === 16) return atLeast(NEXT_MIN_16);
  if (v.major === 15) return atLeast(NEXT_MIN_15);
  return false;
}

/**
 * The version of Next.js this project builds with: the INSTALLED one (node_modules/next), else an EXACT pin in package.json.
 * A range (`^15.3.4`) is not a version: an install may resolve it higher, so a range alone never decides anything.
 * Returns `{ version, installed }` or `null`.
 */
export function readNextVersion(projectRoot = root) {
  try {
    const v = JSON.parse(
      readFileSync(join(projectRoot, 'node_modules', 'next', 'package.json'), 'utf-8')
    ).version;
    if (parseVersion(v)) return { version: String(v), installed: true };
  } catch {
    /* not installed: fall through to package.json */
  }
  try {
    const pkg = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf-8'));
    const range = pkg.dependencies?.next ?? pkg.devDependencies?.next;
    if (typeof range === 'string' && /^\s*=?\s*v?\d+\.\d+\.\d+\s*$/.test(range)) {
      return { version: range.replace(/^[\s=v]+|\s+$/g, ''), installed: false };
    }
  } catch {
    /* no readable package.json: the other checks say so */
  }
  return null;
}

/** The one plain sentence for an unsupported Next.js version, or `null`. The builder's `next-version` failure matches "hosting needs Next 15.5.29 or newer". */
export function nextVersionProblem(projectRoot = root) {
  const found = readNextVersion(projectRoot);
  if (!found || nextVersionSupported(found.version)) return null;
  return (
    `This project uses Next ${found.version}; hosting needs Next 15.5.29 or newer (or 16.4.5 or newer). ` +
    'Upgrade next and push.'
  );
}

/**
 * The command OpenNext runs to build the app, or `undefined` to keep OpenNext's own (`npm run build`).
 * It is `next build --no-lint` when the project's `build` script is plain `next build` (the template's) AND the installed Next
 * is 15 or older: ESLint only prints warnings that no deploy depends on, the type check still runs, and `npm run lint` is
 * untouched. Next 16 removed `next lint`, and the flag may be an unknown option there, so it is never added for 16 or newer
 * (nor when the major is not known). A project with its own `build` script (extra steps before or after `next build`) keeps
 * it as it is, and `BRAINERCE_HOSTED_LINT=1` brings the lint step back.
 */
export function buildCommandFor(buildScript, env = process.env, nextMajor = undefined) {
  if (env.BRAINERCE_HOSTED_LINT === '1') return undefined;
  if (!Number.isInteger(nextMajor) || nextMajor > 15) return undefined;
  return typeof buildScript === 'string' && buildScript.trim() === 'next build'
    ? 'npx next build --no-lint'
    : undefined;
}

export function openNextConfigText({ buildCommand } = {}) {
  if (!buildCommand) {
    return `// Written by \`npm run build:hosted\` into .hosted/config. Your own open-next.config.ts is not used by the hosted build.
import { defineCloudflareConfig } from '@opennextjs/cloudflare';

export default defineCloudflareConfig({});
`;
  }
  return `// Written by \`npm run build:hosted\` into .hosted/config. Your own open-next.config.ts is not used by the hosted build.
import { defineCloudflareConfig } from '@opennextjs/cloudflare';

// ESLint is skipped in this build (it only prints warnings); the type check still runs. BRAINERCE_HOSTED_LINT=1 turns it back on.
export default { ...defineCloudflareConfig({}), buildCommand: ${JSON.stringify(buildCommand)} };
`;
}

/** Paths in this file are relative to THIS file (\`.hosted/config/\`), hence the two levels up to the project folder. */
export function wranglerConfigText() {
  return `// Written by \`npm run build:hosted\` into .hosted/config. Your own wrangler.jsonc is not used by the hosted build.
{
  "name": "hosted-storefront",
  "main": "../../.open-next/worker.js",
  "compatibility_date": "${COMPATIBILITY_DATE}",
  "compatibility_flags": ${JSON.stringify(COMPATIBILITY_FLAGS)},
  "assets": { "directory": "../../.open-next/assets", "binding": "ASSETS" },
  "images": { "binding": "IMAGES" }
}
`;
}

/** `npx` arguments for the OpenNext build. */
export function openNextBuildArgs({ openNextConfig, wranglerConfig }) {
  return [
    '--no-install',
    'opennextjs-cloudflare',
    'build',
    '--openNextConfigPath',
    openNextConfig,
    '--config',
    wranglerConfig,
  ];
}

/** `npx` arguments for the Worker bundle (a dry run: nothing is deployed). */
export function wranglerBundleArgs({ wranglerConfig, bundleDir }) {
  return [
    '--no-install',
    'wrangler',
    'deploy',
    '--dry-run',
    '--outdir',
    bundleDir,
    '--config',
    wranglerConfig,
  ];
}

/** The tools that still need installing, given the versions found in node_modules (`null` = not installed). */
export function missingTools(installed) {
  const missing = [];
  if (installed['@opennextjs/cloudflare'] !== OPENNEXT_VERSION) {
    missing.push(`@opennextjs/cloudflare@${OPENNEXT_VERSION}`);
  }
  if (installed.wrangler !== WRANGLER_VERSION) missing.push(`wrangler@${WRANGLER_VERSION}`);
  return missing;
}

/**
 * Installed once as exact devDependencies, so a later plain `npm install` / `npm ci` keeps them.
 * `--ignore-scripts`: this install resolves the PROJECT's whole tree, so without the flag it would run the lifecycle scripts of
 * the project's own `package.json` (a `postinstall`, a `prepare`) and of every package it brings, as the rest of the hosted
 * build never does. The two tools do not need theirs: the `postinstall` of esbuild and workerd (what wrangler bundles with) only
 * validates the platform binary that came as an optional dependency, and both resolve that binary at run time.
 */
export function installArgs(missing) {
  return [
    'install',
    '--save-dev',
    '--save-exact',
    '--ignore-scripts',
    '--prefer-offline',
    '--no-audit',
    '--no-fund',
    ...missing,
  ];
}

/** `95` becomes `1m 35s`, `4` stays `4s`, under a second is `<1s`. */
export function formatDuration(ms) {
  const seconds = Math.round(ms / 1000);
  if (ms < 1000) return '<1s';
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** The lines that say where the time went, longest step first so the slow one is the first thing read. */
export function timingSummary(entries) {
  const total = entries.reduce((sum, e) => sum + e.ms, 0);
  const lines = [...entries]
    .sort((a, b) => b.ms - a.ms)
    .map((e) => `   ${formatDuration(e.ms).padStart(7)}  ${e.label}`);
  return [`   ${formatDuration(total).padStart(7)}  total`, ...lines];
}

/**
 * The build can run inside a Linux container instead (Docker Desktop), only when asked for with `--docker` or
 * BRAINERCE_HOSTED_DOCKER=1. The same script runs in the container with BRAINERCE_HOSTED_IN_DOCKER=1, which is how it knows
 * not to start another container. It is NOT the default on Windows: a direct Windows build worked on real stores, and the
 * Docker path has not been proven on a real Windows run.
 */
export const DOCKER_IMAGE = 'node:22-bookworm-slim';
export const DOCKER_NPM_CACHE_VOLUME = 'brainerce-hosted-npm-cache';

/**
 * Whether this run should hand the build to a container: only when asked for, with `--docker` or
 * `BRAINERCE_HOSTED_DOCKER=1`, on any system. `BRAINERCE_HOSTED_DOCKER=0` and `--no-docker` still win over both (they
 * were the switch while Windows defaulted to Docker, and existing scripts and notes use them). Never inside the container
 * itself.
 */
export function wantsDockerBuild({ env, argv }) {
  if (env.BRAINERCE_HOSTED_IN_DOCKER === '1') return false;
  if (env.BRAINERCE_HOSTED_DOCKER === '0' || argv.includes('--no-docker')) return false;
  return env.BRAINERCE_HOSTED_DOCKER === '1' || argv.includes('--docker');
}

/**
 * The shell script the container runs. It works on a COPY of the project (the Windows `node_modules` holds Windows
 * binaries and must not be touched or used), installs from the lockfile, runs this same build and copies back only the
 * archive. Nothing but `.hosted/artifact.tar.gz` is ever written to the project folder.
 */
export const DOCKER_BUILD_SCRIPT = [
  'set -e',
  'mkdir -p /work',
  'cd /src',
  'tar cf - --exclude=./node_modules --exclude=./.next --exclude=./.open-next --exclude=./.hosted --exclude=./.git . | tar xf - -C /work',
  'cd /work',
  'npm ci --no-audit --no-fund --prefer-offline || npm install --no-audit --no-fund --prefer-offline',
  'BRAINERCE_HOSTED_IN_DOCKER=1 node scripts/build-hosted.mjs',
  'mkdir -p /src/.hosted',
  'cp /work/.hosted/artifact.tar.gz /src/.hosted/artifact.tar.gz',
].join('\n');

/**
 * Names of the environment variables handed to the container (by name only: the value is read from this process, so it
 * never appears in the command line). The deploy key is never one of them: a build needs none.
 */
export function dockerForwardedEnv(env) {
  return Object.keys(env).filter(
    (name) =>
      /^(NEXT_PUBLIC_|BRAINERCE_)/.test(name) &&
      name !== 'BRAINERCE_API_KEY' &&
      name !== 'BRAINERCE_HOSTED_DOCKER' &&
      name !== 'BRAINERCE_HOSTED_IN_DOCKER'
  );
}

/** Arguments of `docker run`: the project mounted at /src, a named volume for the npm cache, a throwaway container. */
export function dockerRunArgs({ projectRoot, env }) {
  return [
    'run',
    '--rm',
    '--mount',
    `type=bind,source=${projectRoot},target=/src`,
    '--mount',
    `type=volume,source=${DOCKER_NPM_CACHE_VOLUME},target=/root/.npm`,
    ...dockerForwardedEnv(env).flatMap((name) => ['-e', name]),
    DOCKER_IMAGE,
    'sh',
    '-c',
    DOCKER_BUILD_SCRIPT,
  ];
}

/** `true` when a Docker engine that runs Linux containers answers (Docker Desktop installed AND started). */
function linuxDockerIsRunning() {
  const result = spawnSync('docker', ['info', '--format', '{{.OSType}}'], {
    encoding: 'utf-8',
    timeout: 20_000,
  });
  return result.status === 0 && String(result.stdout).trim() === 'linux';
}

/** Builds inside a container and leaves `.hosted/artifact.tar.gz` in the project folder, like a native build. */
function buildInDocker() {
  const artifact = hostedPaths(root).artifactPath;
  // a leftover archive from an earlier build must never be mistaken for this one
  rmSync(artifact, { force: true });
  console.log(
    '\n▶ Building in a Linux container (Docker). OpenNext does not run on Windows, so the build runs in Docker instead.\n' +
      '   The first time Docker downloads the Node image and installs the packages: a few minutes. Later builds reuse the npm cache.'
  );
  const started = Date.now();
  const result = spawnSync('docker', dockerRunArgs({ projectRoot: root, env: process.env }), {
    cwd: root,
    stdio: 'inherit',
    // the deploy key never reaches the container; the other build variables go by name (see dockerForwardedEnv)
    env: (() => {
      const env = { ...process.env };
      delete env.BRAINERCE_API_KEY;
      return env;
    })(),
  });
  if (result.status !== 0) {
    throw new Error(
      `The build in Docker failed (exit ${result.status ?? 'signal'}). Read the output above. ` +
        'To build directly instead: `npm run build:hosted` (no Docker), or publish from GitHub with `npx create-brainerce-store add-hosting --github-actions`.'
    );
  }
  if (!existsSync(artifact)) {
    throw new Error('The Docker build finished but .hosted/artifact.tar.gz is missing.');
  }
  console.log(
    `\n✅  Built for hosting in Docker (${formatDuration(Date.now() - started)})\n   Archive: ${(statSync(artifact).size / (1024 * 1024)).toFixed(2)} MiB  →  .hosted/artifact.tar.gz`
  );
  console.log(
    '\nNext: run `npm run deploy:hosted -- --skip-build` to upload it (it signs in through your browser), or ' +
      '`npm run deploy:hosted` to build and upload in one go.'
  );
}

/** Every step is timed here, and the summary is printed at the end of a build (the first step to read when it feels slow). */
const timings = [];

/** Quotes an argument for cmd.exe (only used where a shell is unavoidable: the npm and npx shims on Windows). */
function shellArg(value) {
  return /[\s"]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
}

function fail(message) {
  console.error(`❌  ${message}`);
  process.exitCode = 1;
}

function run(command, args, label) {
  console.log(`\n▶ ${label}`);
  // npm and npx are .cmd shims on Windows and cannot be spawned without a shell there.
  const shell = process.platform === 'win32';
  // A deploy key someone has in their environment is not needed by a build: it never reaches the tools.
  const env = { ...process.env };
  delete env.BRAINERCE_API_KEY;
  // Next's usage ping is one more network wait in a build that has no use for it.
  env.NEXT_TELEMETRY_DISABLED = '1';
  const started = Date.now();
  const result = spawnSync(command, shell ? args.map(shellArg) : args, {
    cwd: root,
    stdio: 'inherit',
    shell,
    env,
  });
  timings.push({ label: label.replace(/ \(.*$/, ''), ms: Date.now() - started });
  if (result.status !== 0) throw new Error(`${label} failed (exit ${result.status ?? 'signal'}).`);
}

/**
 * The template version this store was scaffolded from (`brainerceTemplateVersion` in package.json, written by
 * create-brainerce-store). It goes into the archive as a label so Brainerce can tell which stores still run an old
 * template. A store scaffolded before the field existed has none: that is fine, the build carries no label then.
 */
function readTemplateVersion() {
  try {
    const v = JSON.parse(
      readFileSync(join(root, 'package.json'), 'utf-8')
    ).brainerceTemplateVersion;
    return typeof v === 'string' ? v : undefined;
  } catch {
    return undefined;
  }
}

/** The project's own `build` script (what `npm run build` runs), or `undefined`. */
function readBuildScript() {
  try {
    const v = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8')).scripts?.build;
    return typeof v === 'string' ? v : undefined;
  } catch {
    return undefined;
  }
}

function installedVersion(pkg) {
  try {
    return JSON.parse(readFileSync(join(root, 'node_modules', pkg, 'package.json'), 'utf-8'))
      .version;
  } catch {
    return null;
  }
}

function installedTools() {
  return {
    '@opennextjs/cloudflare': installedVersion('@opennextjs/cloudflare'),
    wrangler: installedVersion('wrangler'),
  };
}

function ensureTools() {
  const installed = installedTools();
  const missing = missingTools(installed);
  if (missing.length === 0) return;
  console.log(
    `\n${missing.map((m) => `   ${m.replace(/@[^@]+$/, '')}: installed ${installed[m.replace(/@[^@]+$/, '')] ?? 'nothing'}, needs exactly ${m.split('@').pop()}`).join('\n')}\n` +
      '   Installing them takes a few minutes. Run `npm install` once and commit package.json and the lockfile (they are pinned to these versions), ' +
      'and the next builds skip this step.'
  );
  // Once, as devDependencies: package.json and the lockfile carry them from now on.
  run(
    'npm',
    installArgs(missing),
    `Installing ${missing.join(', ')} (one time, saved to devDependencies)`
  );
}

/**
 * An OLD build wrote its two config files into the project folder and removed them when it finished. If it crashed
 * before that, they are still there carrying the marker: remove those. A file WITHOUT the marker is the project's own
 * and is never touched (this build no longer reads or writes it at all).
 */
export function removeLeftoverConfigs(projectRoot = root) {
  const removed = [];
  for (const name of ['open-next.config.ts', 'wrangler.jsonc']) {
    const file = join(projectRoot, name);
    try {
      if (existsSync(file) && readFileSync(file, 'utf-8').includes(MARKER)) {
        rmSync(file, { force: true });
        removed.push(name);
        console.log(`Removed ${name}, left behind by an earlier build that stopped half way.`);
      }
    } catch {
      /* not readable: it is not ours to touch */
    }
  }
  return removed;
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

function collectWorker(bundleDir) {
  const files = readdirSync(bundleDir, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.(js|mjs|wasm|bin)$/i.test(e.name))
    .map((e) => ({ name: e.name, content: readFileSync(join(bundleDir, e.name)) }));
  if (!files.some((f) => f.name === 'worker.js')) {
    throw new Error('The Worker bundle has no worker.js. See the wrangler output above.');
  }
  return files;
}

function collectAssets() {
  const dir = join(root, '.open-next', 'assets');
  if (!existsSync(dir))
    throw new Error(
      '.open-next/assets is missing: the OpenNext build did not produce static files.'
    );
  return walk(dir).map((abs) => ({
    path: relative(dir, abs).split(sep).join('/'),
    content: readFileSync(abs),
  }));
}

/**
 * `--install-tools-only`: runs the checks and installs the two build tools, then stops. The platform builder runs this as its own
 * timed step BEFORE the build, so a slow install cannot eat the build's time limit (and fails with its own plain reason).
 */
const installToolsOnly = process.argv.includes('--install-tools-only');

/**
 * The built static files, with any image that is over a hosting limit re-encoded to fit (hosted-images.mjs). Never changes the
 * project's own files, only the copies that go into the archive. Nothing changes when no image is over a limit or when no image
 * library is available: the packer then reports an oversize file exactly as it did before this existed.
 */
async function collectAssetsWithinLimits() {
  const assets = collectAssets();
  const total = assets.reduce((sum, a) => sum + a.content.length, 0);
  const overFile = assets.some((a) => a.content.length > LIMITS.MAX_ASSET_FILE_BYTES);
  if (!overFile && total <= LIMITS.MAX_ASSET_BYTES) return assets;
  const sharp = await loadSharp(root);
  if (!sharp) return assets;
  const deadlineMs = shrinkDeadlineMs();
  if (deadlineMs === 0) {
    console.warn('⚠  No time is left in this build to compress the images that are over a hosting limit.');
    return assets;
  }
  const started = Date.now();
  console.log('\n▶ Compressing the images that are over a hosting limit');
  const result = await shrinkImages(assets, { limits: LIMITS, sharp, deadlineMs });
  timings.push({ label: 'Compressing images', ms: Date.now() - started });
  for (const line of shrinkSummaryLines(result)) console.log(line);
  return result.assets;
}

async function main() {
  const problems = runLocalChecks({ root });
  if (problems.length > 0) throw new Error(problems.join('\n❌  '));
  const kind = detectProject(root).kind;
  // A fs write in a generic Next.js project is only a warning: it often runs at build time (a seed, a sitemap), and a stop here
  // would refuse a project that builds and serves fine. The same write in a template store stays a stop (see runLocalChecks).
  for (const warning of findWorkerWarnings(root, { kind })) console.warn(`⚠  ${warning}`);
  const connectionId = readChannelId(root);
  console.log(`Building for sales channel ${connectionId}`);
  if (kind === 'generic-next') {
    console.log(
      '   This is a Next.js project that was not made from the Brainerce store template: it is built as it is, and only the checks that apply to any Next.js project run.'
    );
  }
  const nextFound = readNextVersion(root);
  if (nextFound) console.log(`   Next.js ${nextFound.version}`);
  if (wantsDockerBuild({ env: process.env, argv: process.argv })) {
    if (linuxDockerIsRunning()) {
      buildInDocker();
      return;
    }
    console.warn(
      '⚠  A Docker build was asked for, but Docker is not installed or not running, so this build runs directly on this computer instead.'
    );
  } else if (process.platform === 'win32' && process.env.BRAINERCE_HOSTED_IN_DOCKER !== '1') {
    console.log(
      'ℹ  Building directly on Windows. OpenNext does not officially support Windows, but this has worked on real stores: let it finish (a few minutes) and do not stop it.\n' +
        '   If it fails: use WSL, or `npm run build:hosted -- --docker` with Docker Desktop running, or publish from GitHub, which builds on its own computer.'
    );
  }
  removeLeftoverConfigs();
  // The OpenNext peer range is only a problem where the tools are INSTALLED now (npm refuses with ERESOLVE): a project that already
  // carries them in its lockfile builds as it did before, so an old Next there is a warning and the build goes on.
  const nextProblem = nextVersionProblem(root);
  if (nextProblem) {
    if (missingTools(installedTools()).length > 0) throw new Error(nextProblem);
    console.warn(
      `⚠  ${nextProblem} The build goes on because the tools are already in this project, but it may fail.`
    );
  }
  ensureTools();
  if (installToolsOnly) {
    console.log('\n✅  The build tools are installed');
    return;
  }

  const paths = hostedPaths(root);
  rmSync(paths.outDir, { recursive: true, force: true });
  rmSync(paths.openNextOutput, { recursive: true, force: true });
  mkdirSync(paths.bundleDir, { recursive: true });
  mkdirSync(paths.configDir, { recursive: true });
  const buildCommand = buildCommandFor(
    readBuildScript(),
    process.env,
    parseVersion(readNextVersion(root)?.version)?.major
  );
  writeFileSync(paths.openNextConfig, openNextConfigText({ buildCommand }));
  writeFileSync(paths.wranglerConfig, wranglerConfigText());
  if (buildCommand) {
    console.log(
      '   ESLint is skipped in this build (it only prints warnings; the type check still runs). BRAINERCE_HOSTED_LINT=1 turns it back on.'
    );
  }
  run('npx', openNextBuildArgs(paths), 'Building the storefront (opennextjs-cloudflare)');
  run(
    'npx',
    wranglerBundleArgs(paths),
    'Bundling the Worker (wrangler, dry run: nothing is deployed)'
  );

  const assets = await collectAssetsWithinLimits();
  const packStarted = Date.now();
  const { archive, scriptBytes, assetBytes, assetCount } = packArtifact({
    connectionId,
    templateVersion: readTemplateVersion(),
    worker: collectWorker(paths.bundleDir),
    assets,
  });
  writeFileSync(paths.artifactPath, archive);
  timings.push({ label: 'Packing the archive', ms: Date.now() - packStarted });

  const mib = (n) => `${(n / (1024 * 1024)).toFixed(2)} MiB`;
  console.log('\n✅  Built for hosting');
  console.log(`   Worker:  ${mib(scriptBytes)} of ${mib(LIMITS.MAX_SCRIPT_BYTES)}`);
  console.log(
    `   Static:  ${mib(assetBytes)} of ${mib(LIMITS.MAX_ASSET_BYTES)}, ${assetCount} files`
  );
  console.log(`   Archive: ${mib(statSync(paths.artifactPath).size)}  →  .hosted/artifact.tar.gz`);
  console.log('\n   Where the time went:');
  for (const line of timingSummary(timings)) console.log(line);
  console.log(
    '\nNext: run `npm run deploy:hosted -- --skip-build` to upload it (it signs in through your browser), or ' +
      '`npm run deploy:hosted` to build and upload in one go.'
  );
}

// Only when run as a script: the gate test imports this file for its pure functions and must not start a build.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    fail(error instanceof PackError || error instanceof Error ? error.message : String(error));
  });
}
