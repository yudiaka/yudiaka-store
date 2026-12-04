import type { Metadata } from 'next';
import { CancellationPage } from '@/ui/cancel/cancellation-page';

export const metadata: Metadata = {
  title: 'ביטול עסקה',
  description: 'טופס הודעה על ביטול עסקה, ודרכים נוספות לבטל: דוא״ל, טלפון ודואר רשום.',
  alternates: { canonical: '/cancel' },
};

export default function CancelRoute() {
  return <CancellationPage />;
}
