/**
 * Which page the shopper is on, for the shopping assistant (`components/brainerce-bot.tsx`).
 *
 * The assistant is mounted once in the layout and survives client-side navigation, so it cannot
 * read the page from where it is mounted. The two pages whose id is NOT in the URL (a product and a
 * category are addressed by slug) publish theirs through `<BotPageContext>`; every other page type
 * is read from the path. The assistant tells the server only the page type and the id: never the
 * URL, and never the title (the `label` is shown in the chat window only).
 */
export type BotPageType = 'home' | 'product' | 'category' | 'cart' | 'checkout' | 'content';

export interface BotPage {
  pageType: BotPageType;
  productId?: string;
  categoryId?: string;
  /** The product or category name for the "Viewing: …" line in the chat window. Never sent. */
  label?: string;
}

let published: BotPage | null = null;
const listeners = new Set<() => void>();

/** Called by `<BotPageContext>` when a product or category page mounts. */
export function publishBotPage(page: BotPage): void {
  published = page;
  listeners.forEach((fn) => fn());
}

/** Called when that page unmounts. Only clears its own entry, so a quick navigation cannot erase the next page's. */
export function clearBotPage(page: BotPage): void {
  if (published !== page) return;
  published = null;
  listeners.forEach((fn) => fn());
}

export function getPublishedBotPage(): BotPage | null {
  return published;
}

/** Runs after every publish or clear. Returns the unsubscribe function. */
export function subscribeBotPage(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/**
 * The page types that need no id, read from the path (locale prefix already removed). Routes that
 * carry no useful meaning for the assistant (account, login, order status…) report no page, so it
 * behaves exactly as it did before pages existed there.
 */
export function botPageFromPath(path: string): BotPage | null {
  if (path === '/' || path === '') return { pageType: 'home' };
  if (path === '/cart' || path.startsWith('/cart/')) return { pageType: 'cart' };
  if (path === '/checkout' || path.startsWith('/checkout/')) return { pageType: 'checkout' };
  if (
    path === '/blog' ||
    path.startsWith('/blog/') ||
    path === '/faq' ||
    path === '/contact' ||
    path.startsWith('/pages/')
  ) {
    return { pageType: 'content' };
  }
  return null;
}

/**
 * What the assistant should be told right now: what a product or category page published, else what
 * the path says. A product or category route whose page has not published yet (still loading) reports
 * nothing rather than a guess.
 */
export function currentBotPage(path: string): BotPage | null {
  if (path.startsWith('/products/') || path.startsWith('/category/')) return published;
  return botPageFromPath(path);
}
