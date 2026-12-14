/**
 * Renders one legal document (terms, privacy, shipping & returns,
 * accessibility) in the store's navy/gold look. Inline [text](href) links:
 * internal paths go through <Link>, mailto/tel stay plain anchors.
 */
import * as React from 'react';
import { SmartLink } from '@/core/lib/navigation';
import type { LegalBlock, LegalDoc } from '@/ui/legal/legal-content';

const linkCls = 'text-primary font-bold underline underline-offset-4 hover:text-[#8A6D12]';

/** Parses **bold** and [text](href) inside one line of legal text. */
export function RichText({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|\[(.+?)\]\((.+?)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1] !== undefined) {
      parts.push(
        <strong key={i++} className="text-primary">
          {m[1]}
        </strong>
      );
    } else {
      const label = m[2] ?? '';
      const href = m[3] ?? '';
      const isLtr = /^(mailto|tel):/.test(href);
      parts.push(
        <SmartLink key={i++} href={href} dir={isLtr ? 'ltr' : undefined} className={linkCls}>
          {label}
        </SmartLink>
      );
    }
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

function Block({ block }: { block: LegalBlock }) {
  if (block.type === 'p') {
    return (
      <p className="leading-8">
        <RichText text={block.text} />
      </p>
    );
  }
  const ListTag = block.type === 'ol' ? 'ol' : 'ul';
  return (
    <ListTag
      className={`${block.type === 'ol' ? 'list-decimal' : 'list-disc'} space-y-2 ps-6 leading-8 marker:font-bold marker:text-[#C9A227]`}
    >
      {block.items.map((item, idx) => (
        <li key={idx}>
          <RichText text={item} />
        </li>
      ))}
    </ListTag>
  );
}

export function LegalPage({
  doc,
  englishDoc,
  locale,
}: {
  doc: LegalDoc;
  /** The English translation, shown on /en pages. The Hebrew `doc` stays the binding version. */
  englishDoc?: LegalDoc;
  /** The page language (from the route). */
  locale?: string;
}) {
  const isEnglish = locale === 'en' && !!englishDoc;
  const shown = isEnglish && englishDoc ? englishDoc : doc;
  return (
    <div className="container-narrow max-w-3xl py-12" dir={isEnglish ? 'ltr' : 'rtl'} lang={isEnglish ? 'en' : 'he'}>
      <header className="mb-8 border-b-2 border-[#C9A227] pb-6 text-center">
        <h1 className="font-display text-primary text-3xl font-black sm:text-4xl">{shown.title}</h1>
        {shown.updated && (
          <p className="text-muted-foreground mt-2 text-sm">
            {isEnglish ? 'Last updated' : 'עודכן לאחרונה'}: {shown.updated}
          </p>
        )}
      </header>

      {isEnglish && (
        <div className="mb-8 rounded-lg border border-[#C9A227] bg-[#FBF6E6] p-5 text-[#14204A]">
          <p className="leading-7">
            This is an English translation provided for convenience. The{' '}
            {/* The Hebrew page lives at the same path without /en, so a plain anchor (SmartLink would add /en). */}
            {/* eslint-disable-next-line no-restricted-syntax */}
            <a href={`/${doc.slug}`} hrefLang="he" className={linkCls}>
              Hebrew version
            </a>{' '}
            is the binding text, and it prevails in case of any difference. If you have a question, please{' '}
            <SmartLink href="/contact" className={linkCls}>
              contact us
            </SmartLink>
            .
          </p>
        </div>
      )}

      <article className="space-y-8 text-base text-[#14204A]">
        {shown.intro && (
          <div className="space-y-3">
            {shown.intro.map((b, idx) => (
              <Block key={idx} block={b} />
            ))}
          </div>
        )}
        {shown.sections.map((section, idx) => (
          <section key={idx} className="space-y-3">
            {section.heading && (
              <h2 className="font-display text-primary text-xl font-bold sm:text-2xl">{section.heading}</h2>
            )}
            {section.blocks.map((b, bIdx) => (
              <Block key={bIdx} block={b} />
            ))}
          </section>
        ))}
      </article>
    </div>
  );
}
