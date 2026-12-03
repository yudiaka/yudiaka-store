import type { Metadata } from 'next';

// The contact page itself is a client component (the form is dashboard-
// driven), so its metadata lives here. Indexable on purpose — a crawlable
// contact page is a store-trust signal for both Google and AI assistants.
export const metadata: Metadata = {
  title: 'צור קשר',
  description: 'יצירת קשר עם החנות — שאלות, הזמנות ושירות לקוחות.',
  alternates: { canonical: '/contact' },
};

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
