'use client';

import { useEffect, useState } from 'react';
import { Link } from '@/core/lib/navigation';
import { getClient } from '@/core/lib/brainerce';
import { LoadingSpinner } from '@/ui/shared/loading-spinner';
import { useTranslations } from '@/core/lib/translations';

export default function ForgotPasswordPage() {
  const t = useTranslations('auth');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The social providers this store offers, so a shopper who signed up with Google is told there is
  // no password to reset. Empty when the store offers none, or when the buttons on the login page
  // would not show either (same `redirectReady` rule as OAuthButtons): the hint must never point at
  // a button that is not there.
  const [socialProviders, setSocialProviders] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function loadProviders() {
      try {
        const result = await getClient().getAvailableOAuthProviders();
        const readiness = result as { redirectReady?: boolean };
        if (readiness.redirectReady === false) return;
        if (!cancelled) setSocialProviders(result.providers);
      } catch {
        // No social login on this store, or it could not be read: show no hint.
      }
    }
    loadProviders();
    return () => {
      cancelled = true;
    };
  }, []);

  const socialNames = socialProviders
    .map((provider) => {
      if (provider === 'GOOGLE') return t('google');
      if (provider === 'FACEBOOK') return t('facebook');
      if (provider === 'GITHUB') return t('github');
      return null;
    })
    .filter((name): name is string => !!name);
  const socialHint =
    socialNames.length > 0 ? t('socialAccountHint', { providers: socialNames.join(', ') }) : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;

    try {
      setLoading(true);
      setError(null);
      const client = getClient();
      // The reset link's host is chosen by the server (the channel's domain),
      // never by this page; the email lands on /reset-password?token=...
      await client.forgotPassword(email);
      setSent(true);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Something went wrong. Please try again.';
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <h1 className="text-foreground text-2xl font-bold">{t('forgotPasswordTitle')}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{t('forgotPasswordSubtitle')}</p>
        </div>

        {error && (
          <div className="bg-destructive/10 border-destructive/20 text-destructive rounded-lg border px-4 py-3 text-sm">
            {error}
          </div>
        )}

        {socialHint && (
          <p className="text-muted-foreground bg-muted/50 border-border rounded-lg border px-4 py-3 text-sm">
            {socialHint}
          </p>
        )}

        {sent ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-950/30 dark:text-green-300">
              {t('resetLinkSent')}
            </div>
            <Link
              href="/login"
              className="text-primary block text-center text-sm font-medium hover:underline"
            >
              {t('backToLogin')}
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="forgot-email"
                className="text-foreground mb-1.5 block text-sm font-medium"
              >
                {t('email')}
              </label>
              <input
                id="forgot-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('emailPlaceholder')}
                autoComplete="email"
                className="border-border bg-background text-foreground placeholder:text-muted-foreground focus:ring-primary/20 focus:border-primary h-10 w-full rounded border px-3 text-sm focus:outline-none focus:ring-2"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="bg-primary text-primary-foreground flex h-10 w-full items-center justify-center gap-2 rounded text-sm font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? (
                <>
                  <LoadingSpinner
                    size="sm"
                    className="border-primary-foreground/30 border-t-primary-foreground"
                  />
                  {t('sendingResetLink')}
                </>
              ) : (
                t('sendResetLink')
              )}
            </button>

            <Link
              href="/login"
              className="text-muted-foreground block text-center text-sm hover:underline"
            >
              {t('backToLogin')}
            </Link>
          </form>
        )}
      </div>
    </div>
  );
}
