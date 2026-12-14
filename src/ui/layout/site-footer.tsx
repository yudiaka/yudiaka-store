/**
 * Footer: deepest-navy band with gold headings: brand + tagline + newsletter,
 * contact details, and an information column (the merchant's dashboard columns
 * from Sell → Content → Footer when configured, otherwise the essentials).
 * Also mounts the floating WhatsApp button, which hides itself on cart/checkout.
 */
import * as React from 'react';
import { XCircle } from 'lucide-react';
import { Link, SmartLink } from '@/core/lib/navigation';
import type { Content } from 'brainerce';
import { messages as staticMessages } from '@/i18n';
import { IconSocial } from '@/ui/shared/icons';
import { resolveNavUrl } from '@/ui/layout/nav-url';
import { NewsletterSignup } from '@/ui/layout/newsletter-signup';
import { WhatsAppButton } from '@/ui/layout/whatsapp-button';
import { WHATSAPP_NUMBER } from '@/ui/layout/whatsapp-number';

interface SiteFooterProps {
  footer: Content<'FOOTER'> | null;
  storeName?: string;
  locale?: string;
}

const PHONE_DISPLAY = '052-766-5466';
const PHONE_TEL = '0527665466';

const linkCls = 'text-[#E9D9A6] underline-offset-4 transition-colors hover:text-gold hover:underline';

export async function SiteFooter({ footer, storeName }: SiteFooterProps) {
  const t = (staticMessages.footer ?? {}) as Record<string, string>;
  const tj = (staticMessages.judaica ?? {}) as Record<string, string>;

  const data = footer?.data;
  const columns = data?.columns ?? [];
  const social = data?.social ?? [];
  const year = new Date().getFullYear();
  const brandLabel = storeName ?? 'Store';

  const fallbackLinks = [
    { url: '/#about', label: tj.storyTitle },
    { url: '/products', label: t.linkProducts },
    { url: '/faq', label: t.linkFaq },
    { url: '/contact', label: t.linkContact },
    { url: '/cart', label: t.linkCart },
  ];

  const legalLinks = [
    { url: '/terms', label: t.linkTerms },
    { url: '/privacy', label: t.linkPrivacy },
    { url: '/shipping-returns', label: t.linkShipping },
    { url: '/accessibility', label: t.linkAccessibility },
  ];

  return (
    <footer className="mt-auto bg-[#0E1735] text-[#E9D9A6]">
      <div className="container-narrow grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Link href="/" className="font-display text-2xl font-black text-gold">
            {brandLabel}
          </Link>
          <span className="text-[0.95rem]">{tj.tagline}</span>
          <div className="chrome-navy mt-6 max-w-sm">
            <NewsletterSignup />
          </div>
          {social.length > 0 && (
            <ul className="mt-5 flex flex-wrap items-center gap-2">
              {social.map((entry, idx) => (
                <li key={`${entry.platform}-${idx}`}>
                  <a
                    href={entry.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={entry.platform}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-gold text-gold transition-colors hover:bg-[#14204A]"
                  >
                    <IconSocial platform={entry.platform} size={20} />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-1.5 text-base">
          <h3 className="mb-1 font-sans text-base font-bold text-gold">{tj.contactTitle}</h3>
          <span>
            {tj.phoneLabel}{' '}
            <a href={`tel:${PHONE_TEL}`} dir="ltr" className={linkCls}>
              {PHONE_DISPLAY}
            </a>
          </span>
          <span>
            {tj.whatsappLabel}{' '}
            <a
              href={`https://wa.me/${WHATSAPP_NUMBER}`}
              target="_blank"
              rel="noopener noreferrer"
              dir="ltr"
              className={linkCls}
            >
              {PHONE_DISPLAY}
            </a>
          </span>
          <SmartLink href="/contact" className={linkCls}>
            {t.linkContact}
          </SmartLink>
        </div>

        {columns.length > 0 ? (
          columns.map((col, idx) => (
            <nav key={`${col.title}-${idx}`} aria-label={col.title} className="flex flex-col gap-1.5">
              <h3 className="mb-1 font-sans text-base font-bold text-gold">{col.title}</h3>
              {col.links.map((link, linkIdx) => (
                <SmartLink key={`${link.url}-${linkIdx}`} href={resolveNavUrl(link.url)} className={linkCls}>
                  {link.label}
                </SmartLink>
              ))}
            </nav>
          ))
        ) : (
          <nav aria-label={t.quickLinksTitle} className="flex flex-col gap-1.5">
            <h3 className="mb-1 font-sans text-base font-bold text-gold">{t.quickLinksTitle}</h3>
            {fallbackLinks.map((link) => (
              <SmartLink key={link.url} href={link.url} className={linkCls}>
                {link.label}
              </SmartLink>
            ))}
          </nav>
        )}
      </div>

      <nav
        aria-label={t.legalTitle}
        className="container-narrow flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-[#2A3766] py-4 text-sm"
      >
        {legalLinks.map((link) => (
          <Link key={link.url} href={link.url} className={linkCls}>
            {link.label}
          </Link>
        ))}
      </nav>

      <div className="container-narrow flex flex-col items-center justify-between gap-3 border-t border-[#2A3766] py-4 text-center text-sm sm:flex-row">
        <span>{data?.copyright ?? `© ${year} ${brandLabel} · ${tj.rights}`}</span>
        <Link
          href="/cancel"
          className="inline-flex items-center gap-2 rounded-full border-2 border-gold bg-gold px-5 py-2 text-base font-bold text-[#0E1735] transition-colors hover:bg-transparent hover:text-gold"
        >
          <XCircle className="h-4 w-4" aria-hidden />
          {t.linkCancel}
        </Link>
      </div>

      <WhatsAppButton />
    </footer>
  );
}
