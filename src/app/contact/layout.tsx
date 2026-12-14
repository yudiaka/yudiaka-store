import type { Metadata } from 'next';
import { localizedAlternates } from '@/core/lib/localized-metadata';

// The contact page itself is a client component (the form is dashboard-
// driven), so its metadata lives here. Indexable on purpose — a crawlable
// contact page is a store-trust signal for both Google and AI assistants.
export async function generateMetadata(): Promise<Metadata> {
  const { locale, alternates } = await localizedAlternates('/contact');
  return locale === 'en'
    ? {
        title: 'Contact',
        description: 'Contact the shop – questions, orders and customer service.',
        alternates,
      }
    : {
        title: 'צור קשר',
        description: 'יצירת קשר עם החנות — שאלות, הזמנות ושירות לקוחות.',
        alternates,
      };
}

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
