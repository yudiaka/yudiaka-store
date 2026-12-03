'use client';

import { useTranslations } from '@/core/lib/translations';

/** Navy trust band under the hero: payment, delivery, handmade. */
export function BenefitsBand() {
  const t = useTranslations('judaica');
  const items = [1, 2, 3].map((n) => ({
    title: t(`benefit${n}Title`),
    desc: t(`benefit${n}Desc`),
  }));

  return (
    <section aria-label={t('benefitsLabel')} className="bg-primary text-primary-foreground">
      <div className="container-narrow grid gap-6 py-7 sm:grid-cols-3">
        {items.map((item) => (
          <div key={item.title} className="flex flex-col gap-1">
            <strong className="text-lg text-gold">{item.title}</strong>
            <span className="text-[0.95rem] text-[#E9D9A6]">{item.desc}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
