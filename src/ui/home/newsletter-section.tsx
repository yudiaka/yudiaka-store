'use client';

/**
 * Newsletter signup band — forest brand block with an inline email form.
 *
 * ⛔ IT IS CONFIRMED OPT-IN AND THAT CANNOT BE TURNED OFF.
 * `marketing.subscribe()` creates the contact and mails a confirmation link.
 * The address is unmailable, and invisible to every campaign audience, until
 * the recipient clicks it, which is why the success state says "check your
 * email" and never "you're subscribed". The second is a lie until a click
 * lands in a mailbox this code cannot see, and most people never click.
 *
 * ⛔ THE RESPONSE CARRIES NO INFORMATION. `{ ok: true }` comes back identically
 * for a new address, one that confirmed months ago, one inside its 24-hour
 * resend cooldown, and one suppressed after a bounce. Deliberately so: a
 * response that told them apart would turn this public form into a way to test
 * whether a given person shops here. Render one success state and stop.
 *
 * `source` is the only signal the merchant gets about WHICH capture works, so
 * it differs from the footer's. Rate limited to 3 requests / 60s per IP.
 *
 * See `ui/layout/newsletter-signup.tsx` for the footer's copy of this.
 */
import * as React from 'react';
import { getClient } from '@/core/lib/brainerce';
import { useTranslations } from '@/core/lib/translations';
import { IconMail, IconCheck } from '@/ui/shared/icons';

export function NewsletterSection() {
  const t = useTranslations('home');
  const tn = useTranslations('newsletter');
  const [email, setEmail] = React.useState('');
  const [honeypot, setHoneypot] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // <html lang> is set from the active locale, and passing it decides the
  // language of the confirmation email. Omit it and a Hebrew shopper gets
  // English.
  const locale = React.useMemo(() => {
    if (typeof document !== 'undefined') return document.documentElement.lang || undefined;
    return undefined;
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || !email.trim()) return;
    setLoading(true);
    setError(null);
    try {
      await getClient().marketing.subscribe({
        email: email.trim(),
        locale,
        source: 'home-band',
        honeypot,
      });
      setDone(true);
      setEmail('');
    } catch {
      // A 429 lands here too. The copy stays generic rather than explaining
      // the rate limit, which would only show an abuser where the edge is.
      setError(tn('genericError'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="section-pad">
      <div className="container-page">
        <div className="wash-forest text-primary-foreground relative overflow-hidden rounded-3xl px-6 py-12 shadow-[0_30px_70px_-28px_hsl(var(--primary)/0.55)] sm:px-12 lg:px-20 lg:py-16">
          <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
            <span
              aria-hidden="true"
              className="bg-primary-foreground/10 mb-5 flex h-12 w-12 items-center justify-center rounded-full"
            >
              <IconMail size={24} />
            </span>
            <h2 className="text-primary-foreground text-4xl sm:text-5xl">{t('newsletterTitle')}</h2>
            <p className="text-primary-foreground/75 mt-3 max-w-lg">{t('newsletterSubtitle')}</p>

            {done ? (
              <p
                role="status"
                className="bg-primary-foreground/10 mt-8 inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold"
              >
                <IconCheck size={18} />
                {t('newsletterSuccess')}
              </p>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="mt-8 flex w-full max-w-md flex-col gap-3 sm:flex-row"
              >
                <label className="sr-only" htmlFor="newsletter-email">
                  {t('newsletterPlaceholder')}
                </label>
                <input
                  id="newsletter-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('newsletterPlaceholder')}
                  className="input bg-background text-foreground h-12 flex-1 border-transparent"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="btn bg-background text-foreground hover:bg-background/90 h-12 shrink-0 px-7 disabled:opacity-60"
                >
                  {loading ? tn('submitting') : t('newsletterCta')}
                </button>

                {/*
                  Honeypot. Bots complete every text input; a human never sees
                  this one, so a non-empty value rejects the request
                  server-side. Positioned off-screen rather than
                  `display:none`, because some bots skip hidden inputs, and kept out
                  of the tab order and the accessibility tree.
                */}
                <input
                  type="text"
                  name="company_website"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                  style={HONEYPOT_STYLE}
                />
              </form>
            )}

            {error ? (
              <p role="alert" className="text-primary-foreground mt-3 text-sm">
                {error}
              </p>
            ) : null}

            {!done && (
              <p className="text-primary-foreground/60 mt-3 text-xs">{t('newsletterPrivacy')}</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Honeypot field styling. It must stay in the DOM (bots fill any input) but never be seen or
 * reached. Do NOT park it at `left: -9999px`: in an RTL page that is the scrolling side, so it
 * stretches the document to ~10,000px and lets a Hebrew visitor scroll sideways into blank space.
 * A clipped 1px box inside its container adds no scrollable overflow in either direction.
 */
const HONEYPOT_STYLE = {
  position: 'absolute',
  insetInlineStart: 0,
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  border: 0,
  overflow: 'hidden',
  opacity: 0,
  clipPath: 'inset(50%)',
  pointerEvents: 'none',
} as const;
