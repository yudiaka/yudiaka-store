'use client';

import { useEffect, useRef } from 'react';

/**
 * The shopping assistant's entry box: a visible question on the page where buying starts (the home
 * page), for example "What would you like to put together, and what is your budget?", with a few
 * example requests. Sending one opens the chat and sends it as the shopper's first message, so the
 * assistant composes the whole purchase instead of waiting for someone to find the chat bubble.
 *
 * The question and the examples are the merchant's, set in the Brainerce dashboard (Customers,
 * Storefront Bot, Studio, Look & greeting, "Entry box on your page"); without them the box asks its
 * own default question in the shopper's language. It draws NOTHING (and the wrapper collapses) until
 * the bot is switched Live there, so it is always safe to keep on the page.
 *
 * It talks to the chat widget `BrainerceBotWidget` mounts in the layout (same cart, same session), so
 * there is one assistant on the page, not two. `mountEntryBox` exists from `brainerce` 3.28; on an
 * older SDK this component draws nothing.
 */
type MountEntryBox = (options: {
  connectionId: string;
  baseUrl?: string;
  target: HTMLElement;
}) => Promise<{ destroy(): void } | null>;

export function BrainerceBotEntry({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const target = ref.current;
    const connectionId =
      process.env.NEXT_PUBLIC_BRAINERCE_SALES_CHANNEL_ID ||
      process.env.NEXT_PUBLIC_BRAINERCE_CONNECTION_ID;
    if (!target || !connectionId) return;

    let box: { destroy(): void } | null = null;
    let cancelled = false;
    void import('brainerce/bot').then(async (mod) => {
      const mount = (mod as { mountEntryBox?: MountEntryBox }).mountEntryBox;
      if (cancelled || !mount) return;
      const mounted = await mount({
        connectionId,
        baseUrl: process.env.NEXT_PUBLIC_BRAINERCE_API_URL || undefined,
        target,
      });
      if (cancelled) mounted?.destroy();
      else box = mounted;
    });
    return () => {
      cancelled = true;
      box?.destroy();
    };
  }, []);

  // `empty:hidden`: while nothing was drawn (bot off, old SDK) the wrapper takes no space.
  return <div ref={ref} className={`${className ?? ''} empty:hidden`.trim()} />;
}
