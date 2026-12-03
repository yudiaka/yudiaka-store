/**
 * Read and write single values in `.env.local` the way Next.js reads them.
 *
 * ⛔ `toEnvLiteral` MIRRORS `toEnvLiteral` in the `create-brainerce-store`
 * scaffolder, which writes the initial `.env.local`, and `parseEnvLiteral` is its exact inverse. The three
 * must move together: the scaffolder, `npm run setup` and `npm run connect`
 * all write this file, and Next.js reads it, so they have to agree on what a
 * value looks like. This used to be broken in both directions — the scaffold
 * wrote `KEY="value"` and `setup` read the quotes as part of the value
 * (`"https://api.brainerce.com"/api/vc/...` → "Failed to parse URL"), while
 * `setup` wrote values bare, so a name with a `#` or a `$` in it was cut off
 * or expanded.
 *
 * What the decoder actually does. Next.js loads `.env.local` through the
 * dotenv 16 bundled inside `@next/env`, plus dotenv-expand, and that parser
 * does LESS than people assume (verified against the bundled source and by
 * loading a probe file through `loadEnvConfig`):
 *   - one layer of matching quotes (`"…"`, `'…'`, `` `…` ``) is stripped;
 *   - inside DOUBLE quotes only `\n` and `\r` are unescaped;
 *   - `\"` and `\\` are NOT unescaped in any form — the backslash stays;
 *   - dotenv-expand turns `\$` into `$` in every form and expands a bare
 *     `$VAR`, so `$` is the one character that must always be escaped;
 *   - an unquoted value ends at the first `#` and is trimmed.
 */

/** Control chars never belong in a store name and would break the
 *  KEY=VALUE line structure even inside quotes. */
function stripControlChars(value) {
  return String(value).replace(/\p{Cc}/gu, '');
}

/**
 * Encode `value` so that Next.js reads back exactly `value`.
 *
 * Escape `$`, then pick the quote character the value does not contain:
 * double quotes by default (refused when the value carries a literal `\n` /
 * `\r` sequence, which double quotes would turn into a real newline), single
 * quotes next, backticks last. A value containing all three quote characters
 * cannot be represented losslessly; its backticks are dropped rather than
 * failing the whole setup on a store name.
 */
export function toEnvLiteral(value) {
  const clean = stripControlChars(value).replace(/\$/g, '\\$');
  if (!clean.includes('"') && !/\\[nr]/.test(clean)) return `"${clean}"`;
  if (!clean.includes("'")) return `'${clean}'`;
  return `\`${clean.replace(/`/g, '')}\``;
}

/**
 * Decode the right-hand side of a `KEY=...` line exactly as `@next/env` does.
 *
 * The regex is dotenv's own value group: a quoted form is only accepted when
 * nothing but whitespace or a `# comment` follows the closing quote, otherwise
 * the whole thing is an unquoted value that ends at the first `#`. Then the
 * same post-processing: trim, strip one layer of matching quotes, unescape
 * `\n` / `\r` for double quotes only, and turn `\$` back into `$`.
 * `$VAR` expansion itself is not replicated: `toEnvLiteral` escapes every `$`,
 * so nothing these scripts write ever expands.
 */
export function parseEnvLiteral(raw) {
  const match = String(raw).match(
    /^(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`(?:\\`|[^`])*`|[^#\r\n]+)?\s*(?:#.*)?$/
  );
  let value = ((match && match[1]) || '').trim();
  const quote = value[0];
  value = value.replace(/^(['"`])([\s\S]*)\1$/, '$2');
  if (quote === '"') value = value.replace(/\\n/g, '\n').replace(/\\r/g, '\r');
  return value.replace(/\\\$/g, '$');
}

/** The decoded value of `key` in `content`, or `null` when the line is absent. */
export function getVar(content, key) {
  const match = content.match(new RegExp(`^${key}=(.*)$`, 'm'));
  return match ? parseEnvLiteral(match[1]) : null;
}

/**
 * Set `key` to `value` in `content`, rewriting the existing line in place so
 * hand-added variables and comments around it survive, or appending it. The
 * value is always written through `toEnvLiteral`.
 */
export function setVar(content, key, value) {
  const line = `${key}=${toEnvLiteral(value)}`;
  const regex = new RegExp(`^${key}=.*$`, 'm');
  if (regex.test(content)) {
    // Replacer FUNCTION, not string: a store name containing `$&` or `$1`
    // would otherwise be interpreted as a replacement pattern.
    return content.replace(regex, () => line);
  }
  const body = content.trimEnd();
  return body ? `${body}\n${line}\n` : `${line}\n`;
}
