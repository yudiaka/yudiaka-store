'use client';

import { Link } from '@/core/lib/navigation';
import { useTranslations } from '@/core/lib/translations';
import { useStoreInfo } from '@/core/providers/store-provider';

/** "Our story": the artist's own words about parchment, materials and process. */
export function EditorialBand() {
  const t = useTranslations('judaica');
  const storeName = useStoreInfo().storeInfo?.name ?? '';

  const blocks: { title?: string; paras: string[]; contactLink?: boolean }[] = [
    { paras: [t('storyP1'), t('storyP2')] },
    { title: t('materialsTitle'), paras: [t('materialsP1'), t('materialsP2')] },
    { title: t('processTitle'), paras: [t('processP1')] },
    { title: t('judaicaTitle'), paras: [t('judaicaP1')] },
    { title: t('stamTitle'), paras: [t('stamP1')], contactLink: true },
  ];

  return (
    <section id="about" className="scroll-mt-40 bg-secondary">
      <div className="container-narrow py-16 lg:py-[4.5rem]">
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          <h2 className="text-[2.5rem] font-bold text-primary">{t('storyTitle')}</h2>
          {blocks.map((b, i) => (
            <div key={i} className="flex flex-col gap-4">
              {b.title && <h3 className="mt-2 text-2xl font-bold text-primary">{b.title}</h3>}
              {b.paras.map((p) => (
                <p key={p.slice(0, 24)} className="text-lg leading-[1.7] text-foreground/85">
                  {p}
                </p>
              ))}
              {b.contactLink && (
                <p className="text-lg">
                  <Link href="/contact" className="font-semibold text-primary underline underline-offset-4 hover:text-gold-ink">
                    {t('contactUs')}
                  </Link>
                </p>
              )}
            </div>
          ))}
          <p className="mt-2 text-lg leading-[1.7] text-foreground/85">
            {t('signoff')}
            <br />
            <span className="font-display text-[1.375rem] font-bold text-primary">{storeName}</span>
          </p>
        </div>
      </div>
    </section>
  );
}
