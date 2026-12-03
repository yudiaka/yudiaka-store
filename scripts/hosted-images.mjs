/**
 * Shrinks the images of a hosted build that are too big to ship, so a heavy photo does not stop a site from going live.
 *
 * Hosting accepts one static file up to `LIMITS.MAX_ASSET_FILE_BYTES` and all static files together up to
 * `LIMITS.MAX_ASSET_BYTES` (hosted-pack.cjs). A store made by an AI often carries a few photos straight from a camera or a stock
 * site: 30 MB of JPEG that nobody can see the difference of at half the size. Instead of refusing the build, this re-encodes ONLY
 * what is over a limit, and only as much as needed:
 *
 *   - a raster image (JPEG, PNG, WebP, AVIF) over the per-file limit is re-encoded at the highest quality that fits;
 *   - if the static files together are still over the total, the heaviest images are re-encoded until they fit;
 *   - the file name, its folder and its FORMAT never change, so every reference in the code keeps working;
 *   - an image that is already small is never touched, and neither is a GIF, an SVG, an animated image, a video or a font.
 *
 * It works on the build OUTPUT (the `{ path, content }` list the packer takes), never on the project's own files.
 * Needs `sharp` (an image library with a prebuilt binary). The platform builder carries a pinned copy; a build on someone's own
 * computer uses the project's. With neither, nothing is shrunk and the packer reports the oversize file as it always did.
 *
 * Self-contained on purpose (node built-ins; `sharp` is loaded by name): the platform builder runs a copy of it.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';

/** The raster formats this re-encodes, by file extension. Everything else is left exactly as it is. */
const FORMAT_BY_EXTENSION = {
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
  '.png': 'png',
  '.webp': 'webp',
  '.avif': 'avif',
};

/** Where the platform builder keeps its pinned copy of sharp (see its Dockerfile). */
export const IMAGE_TOOLS_DIR = '/opt/brainerce-image';

/** Below this an image is not worth touching when the TOTAL is over: the saving would not matter. */
const MIN_WORTH_SHRINKING_BYTES = 512 * 1024;

/** The result must come in a little under the limit, not exactly on it (a limit is a refusal, a target is a goal). */
const TARGET_FRACTION = 0.98;

/** How far a picture may be scaled down when no quality is enough: each step is 85% of the one before. */
const MAX_SCALE_STEPS = 8;

/** Everything at once is the heaviest thing this does: a hard stop so a pile of huge images cannot eat the build's time. */
const DEFAULT_DEADLINE_MS = 3 * 60 * 1000;

/** Kept free for the packing (gzip of tens of MB) and the last lines, when the builder gives a time budget. */
const PACK_RESERVE_SECONDS = 45;

/** Quality range tried per format (`hi` first, then a search down to `lo`) and the one used while scaling down. */
const QUALITY = {
  jpeg: { hi: 90, lo: 55, scaled: 78 },
  webp: { hi: 90, lo: 55, scaled: 78 },
  avif: { hi: 75, lo: 35, scaled: 50 },
  png: { hi: 95, lo: 40, scaled: 85 },
};

const mib = (n) => `${(n / (1024 * 1024)).toFixed(2)} MiB`;

/** The format an asset path would be re-encoded as, or `null` when it is not an image this touches. */
export function shrinkableFormat(path) {
  const dot = path.lastIndexOf('.');
  if (dot < 0 || path.lastIndexOf('/') > dot) return null;
  return FORMAT_BY_EXTENSION[path.slice(dot).toLowerCase()] ?? null;
}

/** True for a file this would re-encode when it is over a limit. */
export function isShrinkableImage(path) {
  return shrinkableFormat(path) !== null;
}

/**
 * The sharp library, or `null` when none works. Tried in order: the builder's pinned copy, then the project's own. A copy only
 * counts after it has really encoded a pixel: a binary built for another computer loads and then fails on first use.
 */
export async function loadSharp(root, env = process.env) {
  const places = [
    env.BRAINERCE_IMAGE_TOOLS_DIR ? join(env.BRAINERCE_IMAGE_TOOLS_DIR, 'package.json') : null,
    join(IMAGE_TOOLS_DIR, 'package.json'),
    root ? join(root, 'package.json') : null,
  ].filter(Boolean);
  for (const place of places) {
    try {
      const candidate = createRequire(place)('sharp');
      const sharp = typeof candidate === 'function' ? candidate : candidate?.default;
      if (typeof sharp !== 'function') continue;
      await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
        .jpeg()
        .toBuffer();
      // One image at a time, nothing remembered between them: a build holds several big files in memory already.
      sharp.cache(false);
      sharp.concurrency(1);
      return sharp;
    } catch {
      /* not installed here, or its binary does not run here: try the next place */
    }
  }
  return null;
}

/** One encode of the (already scaled) picture in `format` at `quality`. */
function encode(sharp, input, format, quality, width) {
  let image = sharp(input).rotate(); // bakes the camera's rotation in, because the metadata that carried it is dropped
  if (width) image = image.resize({ width, withoutEnlargement: true });
  if (format === 'jpeg') return image.jpeg({ quality, mozjpeg: true }).toBuffer();
  if (format === 'webp') return image.webp({ quality, effort: 4 }).toBuffer();
  if (format === 'avif') return image.avif({ quality, effort: 3 }).toBuffer();
  // PNG has no quality of its own: the lossy form is a palette of at most 256 colours (alpha is kept).
  return image
    .png({ palette: true, quality, colours: 256, effort: 7, compressionLevel: 9 })
    .toBuffer();
}

/** The highest quality in [lo, hi] whose output fits `target`: `hi` first (often enough), then `lo`, then a search between. */
async function highestQualityThatFits(run, { hi, lo }, target, stop = () => false) {
  const top = await run(hi);
  if (top.length <= target) return top;
  if (stop()) return null;
  const bottom = await run(lo);
  if (bottom.length > target) return null;
  let best = bottom;
  let low = lo + 1;
  let high = hi - 1;
  // Out of time mid-search: what already fits is a valid answer, only a better one is given up.
  while (low <= high && !stop()) {
    const mid = (low + high) >> 1;
    const out = await run(mid);
    if (out.length <= target) {
      best = out;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}

/**
 * Re-encodes one image to at most `target` bytes, or `null` when that cannot be done (or not before `stop()` says so).
 * Order: the same pixels at the best quality that fits; only then a smaller picture. `resized` says which one it took.
 */
export async function shrinkImage(sharp, content, format, target, stop = () => false) {
  const meta = await sharp(content).metadata();
  if ((meta.pages ?? 1) > 1) return { skipped: 'animated' };
  const run = (quality, width) => encode(sharp, content, format, quality, width);
  const range = QUALITY[format];

  if (format === 'png') {
    // Lossless first: a PNG that is only badly compressed loses nothing at all.
    const lossless = await sharp(content)
      .rotate()
      .png({ compressionLevel: 9, effort: 7 })
      .toBuffer();
    if (lossless.length <= target) return { content: lossless, resized: false };
  }
  if (stop()) return { skipped: 'time' };
  const sameSize = await highestQualityThatFits((q) => run(q), range, target, stop);
  if (sameSize) return { content: sameSize, resized: false };

  const width = meta.width;
  if (!width) return { skipped: 'unreadable' };
  for (let step = 1; step <= MAX_SCALE_STEPS; step += 1) {
    if (stop()) return { skipped: 'time' };
    const out = await run(range.scaled, Math.max(16, Math.round(width * 0.85 ** step)));
    if (out.length <= target) return { content: out, resized: true };
  }
  return { skipped: 'still-too-large' };
}

/**
 * Shrinks what is over a limit. `assets` is the packer's list (`{ path, content }`); a NEW list comes back, the input is not
 * changed. `shrunk` names every image that was re-encoded, `skipped` every oversize image that could not be (and why).
 *
 * @param {Array<{ path: string, content: Buffer }>} assets
 * @param {{ limits: { MAX_ASSET_FILE_BYTES: number, MAX_ASSET_BYTES: number }, sharp: Function,
 *           deadlineMs?: number, now?: () => number }} options
 */
export async function shrinkImages(assets, { limits, sharp, deadlineMs = DEFAULT_DEADLINE_MS, now = Date.now }) {
  const out = assets.map((a) => ({ ...a }));
  const shrunk = [];
  const skipped = [];
  const startedAt = now();
  const stop = () => now() - startedAt > deadlineMs;
  const fileTarget = Math.floor(limits.MAX_ASSET_FILE_BYTES * TARGET_FRACTION);

  async function shrinkAt(index, target) {
    const asset = out[index];
    const format = shrinkableFormat(asset.path);
    const before = asset.content.length;
    let result;
    try {
      result = await shrinkImage(sharp, asset.content, format, target, stop);
    } catch (error) {
      skipped.push({ path: asset.path, bytes: before, reason: 'unreadable', detail: String(error?.message ?? error).slice(0, 160) });
      return false;
    }
    if (!result.content || result.content.length >= before) {
      skipped.push({ path: asset.path, bytes: before, reason: result.skipped ?? 'no-gain' });
      return false;
    }
    asset.content = result.content;
    shrunk.push({ path: asset.path, before, after: result.content.length, resized: result.resized });
    return true;
  }

  // 1. One file over the per-file limit: that file cannot be shipped at all, so it is always worth the loss.
  const oversize = out
    .map((a, index) => ({ index, bytes: a.content.length, path: a.path }))
    .filter((e) => e.bytes > limits.MAX_ASSET_FILE_BYTES && isShrinkableImage(e.path))
    .sort((a, b) => b.bytes - a.bytes);
  for (const entry of oversize) await shrinkAt(entry.index, fileTarget);

  // 2. All files together over the total: the heaviest images give up just what is missing, never more than they can.
  let total = out.reduce((sum, a) => sum + a.content.length, 0);
  if (total > limits.MAX_ASSET_BYTES) {
    const heaviest = out
      .map((a, index) => ({ index, bytes: a.content.length, path: a.path }))
      .filter((e) => e.bytes >= MIN_WORTH_SHRINKING_BYTES && isShrinkableImage(e.path))
      .sort((a, b) => b.bytes - a.bytes);
    for (const entry of heaviest) {
      if (total <= limits.MAX_ASSET_BYTES || stop()) break;
      const missing = total - Math.floor(limits.MAX_ASSET_BYTES * TARGET_FRACTION);
      const target = Math.max(entry.bytes - missing, Math.floor(entry.bytes * 0.3));
      const before = out[entry.index].content.length;
      if (await shrinkAt(entry.index, target)) total -= before - out[entry.index].content.length;
    }
  }
  return { assets: out, shrunk, skipped, stoppedForTime: stop() };
}

/**
 * How long the shrinking may run, in ms, or `undefined` for the default. The platform builder gives the build a fixed budget
 * (`BRAINERCE_BUILD_BUDGET_SECONDS`, what is left of its limit) and the packing and the upload still have to fit after this, so
 * the deadline is that budget minus the time already used and a reserve. 0 means: no time left, do not start.
 */
export function shrinkDeadlineMs(env = process.env, usedSeconds = process.uptime()) {
  const budget = Number(env.BRAINERCE_BUILD_BUDGET_SECONDS);
  if (!Number.isFinite(budget) || budget <= 0) return undefined;
  return Math.max(0, Math.floor((budget - usedSeconds - PACK_RESERVE_SECONDS) * 1000));
}

/** The lines the build prints about what was shrunk (nothing when nothing was). One image per line, heaviest saving first. */
export function shrinkSummaryLines(result) {
  const lines = [];
  if (result.shrunk.length > 0) {
    const n = result.shrunk.length;
    lines.push(
      `${n} ${n === 1 ? 'image was' : 'images were'} compressed to fit the hosting size limits ` +
        '(names, folders and formats are unchanged; an image that was not over a limit was not touched):'
    );
    for (const s of [...result.shrunk].sort((a, b) => b.before - b.after - (a.before - a.after))) {
      lines.push(
        `   ${s.path}  ${mib(s.before)} → ${mib(s.after)}${s.resized ? ' (also made smaller in pixels)' : ''}`
      );
    }
  }
  for (const s of result.skipped) {
    const why =
      s.reason === 'animated'
        ? 'it is animated, so it was left as it is'
        : s.reason === 'time'
          ? 'the compression time ran out'
          : s.reason === 'still-too-large'
            ? 'it is still too large at a much smaller size'
            : 'it could not be read as an image';
    lines.push(`   ${s.path} (${mib(s.bytes)}) was not compressed: ${why}.`);
  }
  return lines;
}
