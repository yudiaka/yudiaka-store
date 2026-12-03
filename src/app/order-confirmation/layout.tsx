import type { Metadata } from 'next';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  // Static, server-rendered marker for Brainerce's Google Customer Reviews
  // readiness check (Apps → Google → Readiness tab): it fetches this route
  // with a plain HTTP GET, no JS execution, so the signal that the survey
  // component is wired up has to live in server-rendered HTML, not in
  // anything the client component below renders after mount. Keep this in
  // place whenever `<GoogleCustomerReviewsOptIn />` is used on this route —
  // removing one without the other makes the readiness check lie.
  other: { 'brainerce-google-customer-reviews': '1' },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
