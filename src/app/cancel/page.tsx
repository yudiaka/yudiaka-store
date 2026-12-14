import type { Metadata } from 'next';
import { CancellationPage } from '@/ui/cancel/cancellation-page';
import { localizedAlternates } from '@/core/lib/localized-metadata';

export async function generateMetadata(): Promise<Metadata> {
  const { locale, alternates } = await localizedAlternates('/cancel');
  return locale === 'en'
    ? {
        title: 'Cancel a purchase',
        description: 'Cancellation notice form, and other ways to cancel: email, phone and registered mail.',
        alternates,
      }
    : {
        title: 'ביטול עסקה',
        description: 'טופס הודעה על ביטול עסקה, ודרכים נוספות לבטל: דוא״ל, טלפון ודואר רשום.',
        alternates,
      };
}

export default function CancelRoute() {
  return <CancellationPage />;
}
