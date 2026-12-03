/**
 * Storefront announcement bar — fully driven by the merchant's dashboard.
 *
 * The merchant configures announcements in the Brainerce dashboard under
 *   Sell → Content → Announcement
 *
 * Rendering adapts automatically to any announcement shape returned by the
 * API — never hardcode the message or severity here.
 *
 * API contract:
 *   GET → client.content.announcement.list(locale) → Content<'ANNOUNCEMENT'>[]
 *   Empty array → renders nothing (page layout stays intact).
 *
 * Time-bounded: each announcement may have `startsAt` / `endsAt` ISO
 * timestamps. We filter client-side so the cached server response can be
 * shared across visitors regardless of the current time.
 *
 * Tone by `data.severity`: info/success ride the forest brand band;
 * warning switches to the destructive tone so it reads as urgent.
 */
'use client';

import * as React from 'react';
import type { Content } from 'brainerce';
// The CTA is merchant-written: an internal path, a full URL, mailto: or tel:.
// SmartLink soft-navigates for a path and renders a plain <a> for the rest.
import { SmartLink } from '@/core/lib/navigation';
import { resolveNavUrl } from '@/ui/layout/nav-url';
import { IconX } from '@/ui/shared/icons';

interface AnnouncementBarProps {
  /** Pre-fetched list from the server. Pass `[]` to render nothing. */
  announcements: Content<'ANNOUNCEMENT'>[];
}

const STORAGE_KEY = 'brainerce_dismissed_announcements';

export function AnnouncementBar({ announcements }: AnnouncementBarProps) {
  const [dismissed, setDismissed] = React.useState<Set<string>>(() => new Set());

  // Hydrate dismissals from localStorage on mount (avoids SSR/CSR mismatch).
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) setDismissed(new Set(JSON.parse(raw) as string[]));
    } catch {
      // ignore malformed storage
    }
  }, []);

  const dismiss = (id: string) => {
    setDismissed((prev) => {
      const next = new Set(prev);
      next.add(id);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
        } catch {
          // ignore quota errors
        }
      }
      return next;
    });
  };

  const now = Date.now();
  const visible = announcements.filter((a) => {
    if (dismissed.has(a.id)) return false;
    const startOk = !a.data.startsAt || new Date(a.data.startsAt).getTime() <= now;
    const endOk = !a.data.endsAt || new Date(a.data.endsAt).getTime() >= now;
    return startOk && endOk;
  });

  if (visible.length === 0) return null;

  return (
    <div role="region" aria-label="Site announcements">
      {visible.map((announcement) => {
        const isWarning = announcement.data.severity === 'warning';
        return (
          <div
            key={announcement.id}
            data-severity={announcement.data.severity}
            className={
              isWarning
                ? 'bg-destructive text-destructive-foreground'
                : 'bg-primary text-primary-foreground'
            }
          >
            <div className="container-page flex min-h-9 items-center justify-center gap-3 py-1.5 text-center text-[13px] font-medium">
              <span>
                {announcement.data.message}
                {announcement.data.ctaHref && announcement.data.ctaLabel ? (
                  <>
                    {' '}
                    <SmartLink
                      href={resolveNavUrl(announcement.data.ctaHref)}
                      className="underline underline-offset-2 hover:opacity-80"
                    >
                      {announcement.data.ctaLabel}
                    </SmartLink>
                  </>
                ) : null}
              </span>
              {announcement.data.dismissible ? (
                <button
                  type="button"
                  onClick={() => dismiss(announcement.id)}
                  aria-label="Dismiss announcement"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-primary-foreground/15"
                >
                  <IconX size={16} />
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
