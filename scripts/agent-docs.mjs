/**
 * Keep CLAUDE.md and AGENTS.md truthful once `npm run connect` has connected
 * the store.
 *
 * WHY THIS EXISTS. A project scaffolded with `--defer-connection` starts both
 * files with a "Not connected yet" paragraph, rendered ONCE at scaffold time.
 * `connect` then wrote the id into `.env.local` and never touched them, so a
 * connected store kept telling every coding agent that read it that it was not
 * connected. The agent believed the file, concluded the store had no channel and
 * asked the user to connect it again.
 *
 * ⛔ THE PATTERN BELOW IS COUPLED TO TWO TEMPLATES. It must keep matching the
 * deferred paragraph in `CLAUDE.md.ejs` and `AGENTS.md.ejs` (first words
 * "**Not connected yet.**", last sentence "Once connected, everything below
 * applies."). The scaffolder's publish checks render both files deferred and
 * fail if this stops matching, because a pattern that silently
 * matches nothing is exactly the bug it fixes.
 *
 * Only the channel id goes into the prose, and only when it has the shape of one:
 * the store NAME is owner-controlled text, and these files are read by agents as
 * instructions. The name is not needed: the doc already says to read it from
 * `resolveStoreName()`.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const AGENT_DOC_FILES = ['CLAUDE.md', 'AGENTS.md'];

export const NOT_CONNECTED_PARAGRAPH =
  /\*\*Not connected yet\.\*\*[\s\S]*?Once connected, everything below applies\./;

const CHANNEL_ID = /^vc_[A-Za-z0-9_-]+$/;

/** The paragraph a connected storefront's docs open with. Mirrors the
 *  non-deferred branch of the two templates, minus the store name. */
export function connectedParagraph(connectionId) {
  return (
    `**Sales channel \`${connectionId}\` — already connected.** Products, cart,\n` +
    'checkout, coupons, discounts, orders and content flow in real time from the\n' +
    'Brainerce dashboard. There is nothing to hook up.'
  );
}

/**
 * Rewrite the "Not connected yet" paragraph in each agent doc under `dir`.
 * Returns the names of the files it changed. Never throws: a doc that cannot be
 * read or written must not undo a connection that already succeeded.
 *
 * A doc whose paragraph was edited by hand no longer matches and is left alone.
 * A project that already connected before this script existed is not helped
 * either: it carries the old `connect.mjs`, which never calls this. Its owner
 * deletes the paragraph by hand (see the create-brainerce-store CHANGELOG).
 */
export function markAgentDocsConnected(dir, connectionId) {
  if (typeof connectionId !== 'string' || !CHANNEL_ID.test(connectionId)) return [];
  const changed = [];
  for (const name of AGENT_DOC_FILES) {
    const path = resolve(dir, name);
    try {
      if (!existsSync(path)) continue;
      const body = readFileSync(path, 'utf8');
      if (!NOT_CONNECTED_PARAGRAPH.test(body)) continue;
      // A function replacement, so `$` sequences in the id can never be read as
      // replacement patterns.
      const next = body.replace(NOT_CONNECTED_PARAGRAPH, () => connectedParagraph(connectionId));
      // Keep a CRLF file CRLF (the paragraph is matched across either ending).
      const out = body.includes('\r\n') ? next.replace(/\r?\n/g, '\r\n') : next;
      writeFileSync(path, out);
      changed.push(name);
    } catch {
      // Best effort by design.
    }
  }
  return changed;
}
