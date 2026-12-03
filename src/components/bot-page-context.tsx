'use client';

import { useEffect } from 'react';

import { clearBotPage, publishBotPage, type BotPage } from '@/core/lib/bot-page-context';

/**
 * Tells the shopping assistant which product or category page this is, so "is this one in stock?"
 * needs no search first. Render it once inside a product or category page; it renders nothing.
 *
 * `id` is the product's or category's id (not the slug). `label` is the name, shown in the chat
 * window only: the assistant sends the server the page type and the id, never the name or the URL.
 * It clears itself when the page goes away, so a product id never follows the shopper to another page.
 */
export function BotPageContext({
  pageType,
  id,
  label,
}: {
  pageType: 'product' | 'category';
  id: string;
  label?: string;
}) {
  useEffect(() => {
    const page: BotPage =
      pageType === 'product'
        ? { pageType, productId: id, label }
        : { pageType, categoryId: id, label };
    publishBotPage(page);
    return () => clearBotPage(page);
  }, [pageType, id, label]);

  return null;
}
