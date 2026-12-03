/**
 * Turns a value that a person typed (a URL custom field on a product, an order customization) into something that is safe
 * to put in an `href`: an absolute http(s) address, or `null`.
 *
 * Why: `<a href={value}>` runs `javascript:alert(1)` when it is clicked, and a custom field is free text. Rendering the
 * value as a link is only for addresses that leave the page the normal way. Anything else (a `javascript:` or `data:`
 * address, a relative path, text that is not an address at all) is shown as plain text by the caller, never as a link.
 *
 * `new URL()` is the judge, not a regex: it strips the tabs and newlines a browser ignores (`java\nscript:`), so the check
 * sees the protocol the browser would see.
 */
export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.length > 2048) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}
