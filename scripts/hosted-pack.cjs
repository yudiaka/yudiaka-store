/* eslint-disable no-console */
/**
 * Packs a built storefront into the `.tar.gz` that Brainerce hosting publishes.
 *
 *   manifest.json   {"schemaVersion":1,"builtForConnectionId":"vc_...","mainModule":"worker.js","templateVersion":"1.96.0"}
 *   worker/<file>   the Worker bundle: `worker.js` plus any .wasm / .bin / .mjs module, flat (no sub-folders)
 *   assets/<path>   the static files, served from the site root
 *
 * Self-contained on purpose (Node built-ins only, no dependency lands in a store): a minimal ustar writer plus gzip.
 * It is a `.cjs` so the Brainerce backend's own test can `require` it and read the result back with the hostile-input
 * reader the server uses, which keeps the two sides from drifting apart.
 *
 * The limits below MIRROR `HOSTING_LIMITS` in the backend (`apps/backend/src/modules/hosting/hosting.constants.ts`).
 * They are checked here only so a too-large build fails on the merchant's machine with a clear message instead of after
 * an upload; the server enforces them again and is the one that counts.
 */
'use strict';

const zlib = require('node:zlib');

const LIMITS = {
  MAX_SCRIPT_BYTES: 20 * 1024 * 1024,
  MAX_ASSET_BYTES: 50 * 1024 * 1024,
  MAX_ASSET_FILES: 5000,
  MAX_ASSET_FILE_BYTES: 24 * 1024 * 1024,
  MAX_MODULES: 20,
  MAX_ARCHIVE_BYTES: 80 * 1024 * 1024,
};

const MODULE_EXTENSIONS = ['.js', '.mjs', '.wasm', '.bin'];

/** Mirrors the server's check of the label (hosting-artifact.ts): letters, digits, dots and dashes, at most 32. */
const TEMPLATE_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.-]{0,31}$/;

class PackError extends Error {}

function fmtMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function assertSafePath(p) {
  const parts = p.split('/');
  if (
    p.length === 0 ||
    p.length > 200 ||
    p.startsWith('/') ||
    p.includes('\\') ||
    p.includes('\0') ||
    /^[a-zA-Z]:/.test(p) ||
    parts.some((s) => s === '' || s === '.' || s === '..')
  ) {
    throw new PackError(`A file path is not allowed in the archive: ${p.slice(0, 80)}`);
  }
}

/** ustar header: 100-byte name field, or the name split at a "/" into prefix (155) and name (100). */
function splitName(name) {
  if (Buffer.byteLength(name) <= 100) return { prefix: '', name };
  for (let i = name.length - 1; i > 0; i -= 1) {
    if (name[i] !== '/') continue;
    const prefix = name.slice(0, i);
    const rest = name.slice(i + 1);
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(rest) <= 100)
      return { prefix, name: rest };
  }
  throw new PackError(`A file path is too long for the archive: ${name.slice(0, 80)}`);
}

function writeField(block, value, offset, length) {
  block.write(value, offset, length, 'utf8');
}

function octal(value, length) {
  return value.toString(8).padStart(length - 1, '0') + '\0';
}

function header(name, size) {
  const { prefix, name: shortName } = splitName(name);
  const block = Buffer.alloc(512, 0);
  writeField(block, shortName, 0, 100);
  writeField(block, octal(0o644, 8), 100, 8); // mode
  writeField(block, octal(0, 8), 108, 8); // uid
  writeField(block, octal(0, 8), 116, 8); // gid
  writeField(block, octal(size, 12), 124, 12); // size
  writeField(block, octal(0, 12), 136, 12); // mtime: fixed, so the same build always packs to the same bytes
  block.fill(0x20, 148, 156); // checksum field counts as spaces while summing
  block[156] = 0x30; // typeflag '0': regular file
  writeField(block, 'ustar\0', 257, 6);
  writeField(block, '00', 263, 2);
  writeField(block, prefix, 345, 155);
  let sum = 0;
  for (let i = 0; i < 512; i += 1) sum += block[i];
  writeField(block, sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return block;
}

function tarEntries(entries) {
  const parts = [];
  for (const { path, content } of entries) {
    parts.push(header(path, content.length), content);
    const pad = (512 - (content.length % 512)) % 512;
    if (pad) parts.push(Buffer.alloc(pad, 0));
  }
  parts.push(Buffer.alloc(1024, 0)); // end-of-archive marker
  return Buffer.concat(parts);
}

/**
 * @param {{ connectionId: string, mainModule?: string, templateVersion?: string,
 *           worker: Array<{ name: string, content: Buffer }>,
 *           assets: Array<{ path: string, content: Buffer }> }} input
 *        `assets[].path` is relative to the site root and uses "/" (e.g. `_next/static/a.js`).
 * @returns {{ archive: Buffer, scriptBytes: number, assetBytes: number, assetCount: number }}
 */
function packArtifact(input) {
  const mainModule = input.mainModule || 'worker.js';
  if (!/^vc_[A-Za-z0-9_-]{10,40}$/.test(input.connectionId || '')) {
    throw new PackError('The sales channel id is missing or malformed (expected vc_...).');
  }
  if (!input.worker.some((m) => m.name === mainModule)) {
    throw new PackError(`The Worker bundle has no ${mainModule}.`);
  }
  if (input.worker.length > LIMITS.MAX_MODULES) {
    throw new PackError(
      `The Worker has ${input.worker.length} files; at most ${LIMITS.MAX_MODULES} are allowed.`
    );
  }
  if (input.assets.length > LIMITS.MAX_ASSET_FILES) {
    throw new PackError(
      `The build has ${input.assets.length} static files; at most ${LIMITS.MAX_ASSET_FILES} are allowed.`
    );
  }

  let scriptBytes = 0;
  for (const m of input.worker) {
    if (m.name.includes('/') || !MODULE_EXTENSIONS.some((e) => m.name.toLowerCase().endsWith(e))) {
      throw new PackError(`A Worker file is not allowed: ${m.name}`);
    }
    scriptBytes += m.content.length;
  }
  if (scriptBytes > LIMITS.MAX_SCRIPT_BYTES) {
    throw new PackError(
      `The Worker is ${fmtMiB(scriptBytes)}; the limit is ${fmtMiB(LIMITS.MAX_SCRIPT_BYTES)}.`
    );
  }

  let assetBytes = 0;
  for (const a of input.assets) {
    if (a.content.length > LIMITS.MAX_ASSET_FILE_BYTES) {
      throw new PackError(
        `${a.path} is ${fmtMiB(a.content.length)}; one static file may be at most ${fmtMiB(LIMITS.MAX_ASSET_FILE_BYTES)}. ` +
          "Upload it to the store's media library (dashboard Assets) and use the address it returns instead of shipping it in the build."
      );
    }
    assetBytes += a.content.length;
  }
  if (assetBytes > LIMITS.MAX_ASSET_BYTES) {
    // Name the heaviest files: "you are over" with no names leaves a person hunting through the project. The builder reads
    // this one line back (the "Largest static files:" tail, see parseStatus in infra/hosting-builder/src/logic.ts), so keep
    // the shape `<path> <n.nn> MiB` separated by ", " and keep it the LAST thing on the line.
    const largest = [...input.assets]
      .sort((a, b) => b.content.length - a.content.length)
      .slice(0, 5)
      .map((a) => `${a.path} ${fmtMiB(a.content.length)}`)
      .join(', ');
    throw new PackError(
      `The static files are ${fmtMiB(assetBytes)}; the limit is ${fmtMiB(LIMITS.MAX_ASSET_BYTES)}. Largest static files: ${largest}`
    );
  }

  // Which template version the build came from. A LABEL only (the server reads it to tell old stores from new ones and
  // trusts it for nothing, a merchant can write any value), so a missing or odd value is left out, never an error.
  const templateVersion =
    typeof input.templateVersion === 'string' &&
    TEMPLATE_VERSION_PATTERN.test(input.templateVersion)
      ? { templateVersion: input.templateVersion }
      : {};
  const manifest = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      builtForConnectionId: input.connectionId,
      mainModule,
      ...templateVersion,
    }) + '\n'
  );
  const entries = [{ path: 'manifest.json', content: manifest }];
  for (const m of input.worker) entries.push({ path: `worker/${m.name}`, content: m.content });
  for (const a of input.assets) entries.push({ path: `assets/${a.path}`, content: a.content });
  const seen = new Set();
  for (const e of entries) {
    assertSafePath(e.path);
    if (seen.has(e.path)) throw new PackError(`The same file is in the archive twice: ${e.path}`);
    seen.add(e.path);
  }

  // mtime and the gzip header carry no clock, so the archive is reproducible.
  const archive = zlib.gzipSync(tarEntries(entries), { level: 9 });
  if (archive.length > LIMITS.MAX_ARCHIVE_BYTES) {
    throw new PackError(
      `The archive is ${fmtMiB(archive.length)}; the limit is ${fmtMiB(LIMITS.MAX_ARCHIVE_BYTES)}.`
    );
  }
  return { archive, scriptBytes, assetBytes, assetCount: input.assets.length };
}

/**
 * The manifest of a packed archive, read from its first entry (the packer writes manifest.json first). Only the first
 * 16 KiB of the compressed stream is inflated, with a sync flush so the cut-off is not an error: the whole archive is
 * megabytes and decompressing it just to read a 100-byte manifest would be wasteful (and a hard output cap would throw).
 */
function readArchiveManifest(archive) {
  const tar = zlib.gunzipSync(archive.subarray(0, 16 * 1024), {
    finishFlush: zlib.constants.Z_SYNC_FLUSH,
  });
  const name = tar.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
  const size = parseInt(tar.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim(), 8);
  if (name !== 'manifest.json' || !Number.isFinite(size) || size > 16 * 1024 - 1024) {
    throw new PackError('The archive is not a hosted build. Run the build again.');
  }
  const manifest = JSON.parse(tar.subarray(512, 512 + size).toString('utf8'));
  if (!/^vc_[A-Za-z0-9_-]{10,40}$/.test(manifest.builtForConnectionId || '')) {
    throw new PackError('The archive names no sales channel. Run the build again.');
  }
  return manifest;
}

/**
 * The SOURCE of a store, packed for a remote build (`deploy:hosted -- --remote`). Entries are sorted by path and carry no
 * clock (fixed mtime and mode, no uid), so the same files always pack to the same bytes: that is what lets the server see
 * that nothing changed and skip the build. `files` are `{ path, content }` with '/' separators, relative to the project root.
 * @returns {{ archive: Buffer, count: number, bytes: number }}
 */
function packSource(files) {
  const seen = new Set();
  const entries = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  let bytes = 0;
  for (const e of entries) {
    assertSafePath(e.path);
    if (seen.has(e.path)) throw new PackError(`A file is listed twice: ${e.path.slice(0, 80)}`);
    seen.add(e.path);
    bytes += e.content.length;
  }
  return { archive: zlib.gzipSync(tarEntries(entries), { level: 9 }), count: entries.length, bytes };
}

module.exports = { packArtifact, packSource, readArchiveManifest, PackError, LIMITS };
