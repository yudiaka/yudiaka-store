'use client';

import { usePathname } from 'next/navigation';
import { MessageCircle } from 'lucide-react';
import { useTranslations } from '@/core/lib/translations';

/** wa.me number, international format without "+". */
export const WHATSAPP_NUMBER = '972527665466';

/**
 * Floating WhatsApp button (bottom-start). Hidden on the cart and checkout
 * pages so it never covers the order summary or payment buttons (rule R5).
 */
export function WhatsAppButton() {
  const pathname = usePathname() ?? '';
  const t = useTranslations('judaica');
  if (/\/(cart|checkout)(\/|$)/.test(pathname)) return null;

  return (
    <a
      href={`https://wa.me/${WHATSAPP_NUMBER}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('whatsappAria')}
      className="fixed bottom-5 left-5 z-40 inline-flex min-h-14 items-center gap-2.5 rounded-full border-2 border-gold bg-primary px-5 text-[1.0625rem] font-bold text-gold shadow-[0_10px_24px_rgba(14,23,53,0.3)] transition-transform hover:-translate-y-0.5"
    >
      <MessageCircle size={24} aria-hidden="true" />
      {t('whatsapp')}
    </a>
  );
}
