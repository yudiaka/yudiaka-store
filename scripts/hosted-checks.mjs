/**
 * The checks that run on this computer before a hosted build or deploy starts, shared by `build-hosted.mjs` and
 * `deploy-hosted.mjs`. Everything here is pure or reads only the project folder, so it can be tested without a build.
 *
 * Each problem is ONE plain sentence a person can act on. A problem here is something the build or the server would
 * refuse anyway: finding it first saves a long build.
 *
 * The same file runs for a store made from the Brainerce template and for any other Next.js project (the project is
 * classified by `detectProject`): the checks that only make sense for the template (the store currency) are skipped for
 * the others, and the source scan (`findWorkerBlockers`) names only things that cannot run on Cloudflare Workers.
 * Self-contained on purpose (node built-ins and the two files next to it): the platform builder runs a copy of it.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, sep } from 'node:path';
import { getVar } from './env-file.mjs';
import { isShrinkableImage } from './hosted-images.mjs';

const { LIMITS } = createRequire(import.meta.url)('./hosted-pack.cjs');

/** Same shape the server accepts (see `readChannelId` history in build-hosted.mjs). */
export const CHANNEL_ID_PATTERN = /^vc_[A-Za-z0-9_-]{10,40}$/;

/** The files Next.js reads variables from, most specific first (an environment variable always wins). */
const ENV_FILES = ['.env.production.local', '.env.local', '.env.production', '.env'];

const mib = (n) => `${(n / (1024 * 1024)).toFixed(2)} MiB`;

/** A variable from the environment, else from the first env file that sets it. `null` when it is set nowhere. */
export function readProjectVar(root, key, env = process.env) {
  if (env[key]) return env[key];
  for (const name of ENV_FILES) {
    const path = join(root, name);
    if (!existsSync(path)) continue;
    let content = '';
    try {
      content = readFileSync(path, 'utf-8');
    } catch {
      continue;
    }
    const value = getVar(content, key);
    if (value) return value;
  }
  return null;
}

/**
 * The sales channel id this build is FOR. NEXT_PUBLIC_* values are inlined into the bundle at build time, so one build
 * belongs to exactly one sales channel. Throws a readable message when it is missing or malformed.
 */
export function readChannelId(root, env = process.env) {
  const id =
    readProjectVar(root, 'NEXT_PUBLIC_BRAINERCE_SALES_CHANNEL_ID', env) ||
    readProjectVar(root, 'NEXT_PUBLIC_BRAINERCE_CONNECTION_ID', env);
  if (!id || id.startsWith('vc_REPLACE_ME')) {
    // `npm run connect` exists only in a store made from the template.
    throw new Error(
      existsSync(join(root, 'scripts', 'connect.mjs'))
        ? 'No sales channel id. Run `npm run connect` first (or set NEXT_PUBLIC_BRAINERCE_SALES_CHANNEL_ID).'
        : 'No sales channel id. Set NEXT_PUBLIC_BRAINERCE_SALES_CHANNEL_ID=vc_... in .env.local (or in the environment): it is the id of the sales channel this site is for, and it starts with vc_.'
    );
  }
  if (!CHANNEL_ID_PATTERN.test(id)) {
    throw new Error(`The sales channel id "${id}" is not a valid connection id (vc_...).`);
  }
  return id;
}

/** Files in `public/` bigger than one hosted static file may be. Symlinks are not followed. */
export function findLargePublicFiles(root, limitBytes = LIMITS.MAX_ASSET_FILE_BYTES) {
  const dir = join(root, 'public');
  const found = [];
  const walk = (current) => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile()) {
        let size = 0;
        try {
          size = statSync(path).size;
        } catch {
          continue;
        }
        if (size > limitBytes) {
          found.push({ path: relative(root, path).split(sep).join('/'), bytes: size });
        }
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return found.sort((a, b) => a.path.localeCompare(b.path));
}

// ---------------------------------------------------------------------------------------------------------------------
// What kind of project this is, and what in its source cannot run on Cloudflare Workers.
// ---------------------------------------------------------------------------------------------------------------------

/** Files only a store made from the template has (`brainerce.ts` is rendered from `brainerce.ts.ejs`); `src/lib` is the older layout. */
const TEMPLATE_MARKER_FILES = [
  'src/core/lib/brainerce.ts',
  'src/core/lib/brainerce.server.ts',
  'src/lib/brainerce.ts',
];

function readPackageJson(root) {
  try {
    const value = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * What this folder is. `brainerce-template`: made from create-brainerce-store (the `brainerceTemplateVersion` label, or the
 * `brainerce` SDK plus a template file). `generic-next`: any other project with `next` in package.json. `not-next`: a
 * package.json without `next`. `unknown`: no readable package.json (treated like the template, as before this existed).
 */
export function detectProject(root) {
  const pkg = readPackageJson(root);
  if (!pkg) return { kind: 'unknown', templateVersion: null, hasBuildScript: false };
  const deps = { ...(pkg.devDependencies ?? {}), ...(pkg.dependencies ?? {}) };
  const hasBuildScript = typeof pkg.scripts?.build === 'string' && pkg.scripts.build.trim() !== '';
  const templateVersion =
    typeof pkg.brainerceTemplateVersion === 'string' ? pkg.brainerceTemplateVersion : null;
  if (typeof deps.next !== 'string') {
    return { kind: 'not-next', templateVersion, hasBuildScript };
  }
  let isTemplate = templateVersion !== null;
  if (!isTemplate && deps.brainerce !== undefined) {
    isTemplate = TEMPLATE_MARKER_FILES.some((file) => existsSync(join(root, file)));
  }
  return {
    kind: isTemplate ? 'brainerce-template' : 'generic-next',
    templateVersion,
    hasBuildScript,
  };
}

const SOURCE_SKIP_DIRS = new Set([
  'node_modules',
  '.next',
  '.open-next',
  '.hosted',
  '.git',
  '.brainerce-backup',
  '.storybook',
  'dist',
  'build',
  'out',
  'coverage',
  'public',
  '.turbo',
  '.vercel',
  '__tests__',
  '__mocks__',
  'tests',
  'e2e',
  'cypress',
]);
const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
/** Tests, stories and tool configuration never end up in the Worker. */
const NOT_WORKER_CODE = /(?:\.(?:test|spec|stories)\.[cm]?[jt]sx?|\.config\.[cm]?[jt]s)$/;
const MAX_SCANNED_FILES = 20000;
const MAX_SCANNED_BYTES = 2 * 1024 * 1024;
/** How many findings are printed one by one before the rest is counted. */
const MAX_FINDINGS_LISTED = 10;

const FS_MODULES = '(?:node:)?fs(?:\\/promises)?';
const FS_WRITE_FUNCTIONS = [
  'writeFile',
  'writeFileSync',
  'appendFile',
  'appendFileSync',
  'createWriteStream',
  'mkdir',
  'mkdirSync',
  'rm',
  'rmSync',
  'rmdir',
  'rmdirSync',
  'unlink',
  'unlinkSync',
  'rename',
  'renameSync',
  'copyFile',
  'copyFileSync',
  'truncate',
  'truncateSync',
];
const FS_WRITE_SET = new Set(FS_WRITE_FUNCTIONS);

/** Source files below `root` (sorted, so the result is the same on every machine), without folders that are not Worker code. */
function listSourceFiles(root) {
  const found = [];
  const walk = (dir, top) => {
    if (found.length >= MAX_SCANNED_FILES) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        // `scripts/` at the top is the project's own tooling (and these hosting scripts); deeper it can be real code.
        if (SOURCE_SKIP_DIRS.has(entry.name) || (top && entry.name === 'scripts')) continue;
        walk(path, false);
      } else if (
        entry.isFile() &&
        SOURCE_FILE.test(entry.name) &&
        !NOT_WORKER_CODE.test(entry.name)
      ) {
        found.push(path);
      }
    }
  };
  walk(root, true);
  return found;
}

/** The code of a file without whole-line comments (a comment that only names a package must not count as an import). */
function codeOnly(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trimStart();
      return !(t.startsWith('//') || t.startsWith('*') || t.startsWith('/*'));
    })
    .join('\n');
}

const importOf = (name) =>
  new RegExp(
    `(?:\\bfrom\\s*|\\bimport\\s*\\(\\s*|\\brequire\\s*\\(\\s*|\\bimport\\s+)(['"])${name}(?:\\/[^'"]*)?\\1`
  );
const JSDOM_IMPORT = importOf('(isomorphic-dompurify|jsdom)');
const CHILD_PROCESS_IMPORT = importOf('(?:node:)?child_process');
const SHARP_IMPORT = importOf('sharp');

/** The names an `fs` import is bound to in this code (`fs`, `fsp`, ...) and the write functions it imports by name. */
function fsBindings(code) {
  const namespaces = new Set();
  const named = new Set();
  const addNamed = (list) => {
    for (const part of list.split(',')) {
      const [imported, local] = part.trim().split(/\s+as\s+|\s*:\s*/);
      if (!imported) continue;
      if (imported === 'promises' && local) namespaces.add(local);
      else if (FS_WRITE_SET.has(imported)) named.add(local ?? imported);
    }
  };
  const all = (source) => code.matchAll(new RegExp(source, 'g'));
  for (const m of all(
    `import\\s+(?:\\*\\s+as\\s+(\\w+)|(\\w+))\\s*(?:,\\s*\\{([^}]*)\\})?\\s*from\\s*['"]${FS_MODULES}['"]`
  )) {
    namespaces.add(m[1] ?? m[2]);
    if (m[3]) addNamed(m[3]);
  }
  for (const m of all(`import\\s*\\{([^}]*)\\}\\s*from\\s*['"]${FS_MODULES}['"]`)) addNamed(m[1]);
  for (const m of all(
    `(?:const|let|var)\\s+(\\w+)\\s*=\\s*require\\(\\s*['"]${FS_MODULES}['"]\\s*\\)`
  )) {
    namespaces.add(m[1]);
  }
  for (const m of all(
    `(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*require\\(\\s*['"]${FS_MODULES}['"]\\s*\\)`
  )) {
    addNamed(m[1]);
  }
  return { namespaces, named };
}

/** `true` when this code calls a file-writing function of `fs`. */
function writesFiles(code) {
  const { namespaces, named } = fsBindings(code);
  const fns = FS_WRITE_FUNCTIONS.join('|');
  for (const ns of namespaces) {
    if (new RegExp(`\\b${ns}\\s*\\.\\s*(?:promises\\s*\\.\\s*)?(?:${fns})\\s*\\(`).test(code)) {
      return true;
    }
  }
  for (const name of named) {
    if (new RegExp(`(?<![.\\w])${name}\\s*\\(`).test(code)) return true;
  }
  return false;
}

/**
 * Things in the project's source that cannot run on Cloudflare Workers, as plain sentences (one sentence, one fix each):
 * `isomorphic-dompurify` / `jsdom`, `child_process`, a direct `sharp` import, and writes to the file system. Only imports
 * count (a comment or a package.json entry alone does not), and tests, tool configuration, `scripts/` at the top and
 * build output are not scanned. Deterministic: sorted walk, same text for the same files.
 *
 * The first three STOP the build. A file write stops it only in a store made from the template (which has none); in any other
 * Next.js project it is a WARNING (`findWorkerWarnings`), because it usually runs at build time (a seed, a sitemap generator) and
 * only fails if it runs while the site is serving.
 */
export function findWorkerBlockers(root, { kind = 'generic-next' } = {}) {
  return scanWorkerSource(root, kind).blockers;
}

/** The file-write findings of a generic Next.js project, which are printed in the log and do not stop the build. */
export function findWorkerWarnings(root, { kind = 'generic-next' } = {}) {
  return scanWorkerSource(root, kind).warnings;
}

function capped(found) {
  if (found.length > MAX_FINDINGS_LISTED) {
    const more = found.length - MAX_FINDINGS_LISTED;
    return [...found.slice(0, MAX_FINDINGS_LISTED), `... and ${more} more of the same kind.`];
  }
  return found;
}

function scanWorkerSource(root, kind) {
  const found = [];
  const warnings = [];
  for (const file of listSourceFiles(root)) {
    let text;
    try {
      if (statSync(file).size > MAX_SCANNED_BYTES) continue;
      text = readFileSync(file, 'utf-8');
    } catch {
      continue;
    }
    const code = codeOnly(text);
    const rel = relative(root, file).split(sep).join('/');
    const jsdom = JSDOM_IMPORT.exec(code);
    if (jsdom) {
      found.push(
        `${rel} imports ${jsdom[2]}, which cannot run on Cloudflare Workers (jsdom reads a stylesheet from the file system when it loads), so every page that uses it answers 500. ` +
          (kind === 'brainerce-template'
            ? 'Fix: run `npx create-brainerce-store add-hosting`, which swaps it for the sanitizer that runs on Workers.'
            : 'Fix: use a sanitizer without a DOM there, such as sanitize-html (npm install sanitize-html).')
      );
    }
    if (CHILD_PROCESS_IMPORT.test(code)) {
      found.push(
        `${rel} imports child_process, which does not exist on Cloudflare Workers, so that code fails when it runs. ` +
          'Fix: remove it from the server code (run commands from a build script outside src/ instead).'
      );
    }
    if (SHARP_IMPORT.test(code)) {
      found.push(
        `${rel} imports sharp, a native module that cannot be bundled for Cloudflare Workers. ` +
          'Fix: remove the import and use next/image for resizing.'
      );
    }
    if (writesFiles(code)) {
      if (kind === 'generic-next') {
        warnings.push(
          `${rel} writes files to disk. That is fine if it only runs while the site is being built (a seed or a sitemap script), but a Cloudflare Worker has no disk that is kept between requests, so it fails if it runs while the site is serving.`
        );
      } else {
        found.push(
          `${rel} writes files to disk, and a Cloudflare Worker has no disk that is kept between requests. ` +
            'Fix: keep that data in a database or an online service instead of a file.'
        );
      }
    }
  }
  return { blockers: capped(found), warnings: capped(warnings) };
}

/** `output: 'export'` in the Next config: a static export has no server for the Worker to run. */
export function findStaticExport(root) {
  for (const name of [
    'next.config.ts',
    'next.config.mjs',
    'next.config.js',
    'next.config.cjs',
    'next.config.mts',
  ]) {
    const file = join(root, name);
    if (!existsSync(file)) continue;
    let text = '';
    try {
      text = readFileSync(file, 'utf-8');
    } catch {
      continue;
    }
    if (/\boutput\s*:\s*['"]export['"]/.test(codeOnly(text))) {
      return (
        `${name} sets output: 'export' (a static export), and hosting runs a server build. Static-site hosting is not available yet. ` +
        "Fix: remove the output: 'export' line if the site can run as a normal Next.js app."
      );
    }
  }
  return null;
}

/**
 * Every problem found on this computer, as plain sentences (an empty array means go ahead).
 * `skipBuild` is for a deploy that reuses an existing archive: nothing is built, so only Node matters here.
 */
export function runLocalChecks({
  root,
  env = process.env,
  nodeVersion = process.versions.node,
  skipBuild = false,
} = {}) {
  const problems = [];
  const major = Number(String(nodeVersion).split('.')[0]);
  if (!Number.isFinite(major) || major < 20) {
    problems.push(`Node 20 or newer is needed (this is ${nodeVersion}).`);
  }
  if (skipBuild) return problems;

  const project = detectProject(root);
  if (project.kind === 'not-next') {
    problems.push(
      'package.json has no "next" dependency, so this is not a Next.js project. Brainerce hosting runs Next.js projects; ' +
        'hosting for static sites and single-page apps is not available yet.'
    );
    return problems;
  }
  try {
    readChannelId(root, env);
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }
  // The store currency is set by the template's `npm run connect`; another project has no such variable.
  if (project.kind !== 'generic-next' && !readProjectVar(root, 'NEXT_PUBLIC_STORE_CURRENCY', env)) {
    problems.push(
      'NEXT_PUBLIC_STORE_CURRENCY is not set, so the build would fall back to USD prices. ' +
        'Run `npm run connect` (or `npm run setup`), or add it to .env.local.'
    );
  }
  if (project.kind !== 'unknown') {
    if (!project.hasBuildScript) {
      problems.push(
        'package.json has no "build" script, so the hosted build does not know how to build this project. Fix: add "build": "next build" to its scripts.'
      );
    }
    const staticExport = findStaticExport(root);
    if (staticExport) problems.push(staticExport);
    problems.push(...findWorkerBlockers(root, { kind: project.kind }));
  }
  // A photo over the limit is not a problem: the build re-encodes it to fit (hosted-images.mjs). A video, a font or anything else is.
  for (const file of findLargePublicFiles(root).filter((f) => !isShrinkableImage(f.path))) {
    problems.push(
      `${file.path} is ${mib(file.bytes)}, and one static file may be at most ` +
        `${mib(LIMITS.MAX_ASSET_FILE_BYTES)}. Do not shrink or delete it: upload it to the store's media library ` +
        '(dashboard Assets, or client.uploadMedia for a file up to 10 MB), use the address it returns in the code, ' +
        'and remove the file from public/.'
    );
  }
  return problems;
}
