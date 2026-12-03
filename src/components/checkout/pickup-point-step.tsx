'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Checkout, PickupPoint } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import { useTranslations } from '@/core/lib/translations';
import { cn } from '@/core/lib/utils';

interface PickupPointStepProps {
  checkoutId: string;
  /** The point already chosen on this checkout, if any (a reload keeps it). */
  chosenId?: string | null;
  /** Called with the checkout the server returns once a point is stored. */
  onChosen: (checkout: Checkout) => void;
  className?: string;
}

type Status = 'loading' | 'ready' | 'error';

/**
 * Where the parcel goes, for a shipping rate that delivers to a carrier pickup point (a partner shop
 * or a locker): the points nearest the shipping address, one to choose.
 *
 * Three states the shopper must be able to tell apart, because they mean different things:
 *  - an empty list: no point is near. Offer a search elsewhere.
 *  - an error: the carrier could not be reached. Offer a retry. NEVER say "none near you": it would
 *    quietly take the option away from a shopper who has one.
 *  - a rejected choice (the point stopped being listed): refresh the list.
 *
 * `hours` and `note` are the carrier's own words and are often absent: shown as written, never parsed.
 */
export function PickupPointStep({
  checkoutId,
  chosenId = null,
  onChosen,
  className,
}: PickupPointStepProps) {
  const t = useTranslations('checkout');
  const [points, setPoints] = useState<PickupPoint[]>([]);
  const [status, setStatus] = useState<Status>('loading');
  const [saving, setSaving] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [city, setCity] = useState('');
  const [searchedCity, setSearchedCity] = useState<string | null>(null);

  const load = useCallback(
    async (searchCity: string | null) => {
      setStatus('loading');
      setSaveError(false);
      try {
        const found = await getClient().getPickupPoints(
          checkoutId,
          searchCity ? { city: searchCity } : {}
        );
        setPoints(found);
        setStatus('ready');
      } catch {
        setStatus('error');
      }
    },
    [checkoutId]
  );

  useEffect(() => {
    void load(null);
  }, [load]);

  async function choose(point: PickupPoint) {
    setSaving(point.id);
    setSaveError(false);
    try {
      onChosen(await getClient().selectPickupPoint(checkoutId, point));
    } catch {
      // The point may have closed since the list was read: show the current list again.
      setSaveError(true);
      await load(searchedCity);
    } finally {
      setSaving(null);
    }
  }

  function search(event: React.FormEvent) {
    event.preventDefault();
    const value = city.trim();
    setSearchedCity(value || null);
    void load(value || null);
  }

  return (
    <div className={cn('space-y-4', className)}>
      <p className="text-muted-foreground text-sm">{t('pickupPointIntro')}</p>

      <form onSubmit={search} className="flex gap-2">
        <input
          type="text"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          placeholder={t('pickupPointSearchPlaceholder')}
          aria-label={t('pickupPointSearchPlaceholder')}
          autoComplete="address-level2"
          className="border-border bg-background text-foreground min-w-0 flex-1 rounded border px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={status === 'loading'}
          className="border-border text-foreground hover:bg-muted rounded border px-4 py-2 text-sm"
        >
          {t('pickupPointSearch')}
        </button>
      </form>

      {saveError && (
        <p role="alert" className="text-destructive text-sm">
          {t('pickupPointNoLongerAvailable')}
        </p>
      )}

      {status === 'loading' && (
        <p className="text-muted-foreground py-6 text-center text-sm">{t('pickupPointLoading')}</p>
      )}

      {status === 'error' && (
        <div role="alert" className="py-6 text-center">
          <p className="text-destructive text-sm">{t('pickupPointLoadFailed')}</p>
          <button
            type="button"
            onClick={() => void load(searchedCity)}
            className="text-primary mt-2 text-sm hover:underline"
          >
            {t('pickupPointRetry')}
          </button>
        </div>
      )}

      {status === 'ready' && points.length === 0 && (
        <div className="py-6 text-center">
          <p className="text-foreground text-sm">{t('pickupPointNone')}</p>
          <p className="text-muted-foreground mt-1 text-xs">{t('pickupPointNoneHint')}</p>
        </div>
      )}

      {status === 'ready' && points.length > 0 && (
        <ul className="space-y-3">
          {points.map((point) => {
            const isChosen = chosenId === point.id;
            return (
              <li key={point.id}>
                <button
                  type="button"
                  onClick={() => void choose(point)}
                  disabled={saving !== null}
                  aria-pressed={isChosen}
                  className={cn(
                    'flex w-full items-start gap-4 rounded border px-4 py-3 text-start transition-colors',
                    isChosen
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:border-muted-foreground',
                    saving !== null && 'cursor-not-allowed opacity-60'
                  )}
                >
                  <div
                    className={cn(
                      'mt-1 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border-2',
                      isChosen ? 'border-primary' : 'border-muted-foreground/40'
                    )}
                  >
                    {isChosen && <div className="bg-primary h-2 w-2 rounded-full" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-foreground text-sm font-medium">{point.name}</p>
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      {[point.address.street1, point.address.city].filter(Boolean).join(', ')}
                    </p>
                    {point.hours && (
                      <p className="text-muted-foreground mt-0.5 text-xs">
                        {t('pickupPointHours')} {point.hours}
                      </p>
                    )}
                    {point.note && (
                      <p className="text-muted-foreground mt-0.5 text-xs">{point.note}</p>
                    )}
                  </div>
                  {point.distanceKm != null && (
                    <span className="text-muted-foreground flex-shrink-0 text-xs">
                      {t('pickupPointDistance', { km: String(point.distanceKm) })}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
