'use client';

import { useState } from 'react';
import type { CustomerReturn, ReturnEligibility, ReturnResolution } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import { returnErrorKey } from '@/core/lib/return-error';
import { useTranslations } from '@/core/lib/translations';
import { formatLocalDate } from '@/core/lib/format-date';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';

const NOTE_MAX = 1000;

const SELECT_CLASS =
  'border-input bg-background text-foreground h-10 w-full rounded-md border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** One id per dialog opening: a retry after a network error replays the first request. */
function newRequestId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

interface ReturnRequestDialogProps {
  orderId: string;
  eligibility: ReturnEligibility;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called once a return was opened (the dialog stays open on its confirmation). */
  onRequested: (created: CustomerReturn) => void;
}

/**
 * "Request a return": choose the lines and quantities, a reason from the
 * store's own list, an optional note. Everything the shopper may pick comes
 * from `getReturnEligibility()`; the server checks the rules again on submit.
 */
export function ReturnRequestDialog(props: ReturnRequestDialogProps) {
  // Remount on every opening, so the form starts empty and gets a fresh request id.
  if (!props.open) return null;
  return <ReturnRequestDialogBody {...props} />;
}

function ReturnRequestDialogBody({
  orderId,
  eligibility,
  onOpenChange,
  onRequested,
}: ReturnRequestDialogProps) {
  const t = useTranslations('account');
  const lines = eligibility.lines.filter((l) => l.returnableQuantity > 0);

  // lineId -> quantity. A line that is not in the map is not part of the request.
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const [resolution, setResolution] = useState<ReturnResolution>('REFUND');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CustomerReturn | null>(null);
  const [requestId] = useState(newRequestId);

  const chosen = Object.keys(selected);
  const windowEnds =
    eligibility.windowEndsAt && !isNaN(new Date(eligibility.windowEndsAt).getTime())
      ? formatLocalDate(eligibility.windowEndsAt, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : null;

  function toggle(lineId: string, on: boolean) {
    // A validation message belongs to the choice that was wrong: fixing it clears the message.
    setError(null);
    setSelected((prev) => {
      const next = { ...prev };
      if (on) next[lineId] = 1;
      else delete next[lineId];
      return next;
    });
  }

  async function submit() {
    if (submitting) return;
    if (chosen.length === 0) {
      setError(t('returnsSelectOne'));
      return;
    }
    if (eligibility.reasons.length > 0 && !reasonCode) {
      setError(t('returnsChooseReason'));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await getClient().requestReturn({
        orderId,
        items: chosen.map((lineId) => ({ lineId, quantity: selected[lineId] })),
        reasonCode: reasonCode || undefined,
        customerNote: note.trim() || undefined,
        resolution,
        clientRequestId: requestId,
      });
      setCreated(result);
      onRequested(result);
    } catch (err) {
      setError(t(returnErrorKey(err)));
    } finally {
      setSubmitting(false);
    }
  }

  if (created) {
    return (
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('returnsSuccessTitle')}</DialogTitle>
            <DialogDescription>
              {t('returnsSuccessBody', { number: created.number })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)}>
              {t('returnsClose')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('returnsDialogTitle')}</DialogTitle>
          <DialogDescription>
            {t('returnsDialogDesc')}
            {windowEnds ? ` ${t('returnsWindowEnds', { date: windowEnds })}` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-foreground mb-1 text-sm font-medium">
              {t('returnsSelectItems')}
            </legend>
            {lines.map((line) => {
              const isOn = line.lineId in selected;
              const checkId = `return-line-${line.lineId}`;
              return (
                <div
                  key={line.lineId}
                  className="border-border flex flex-wrap items-center gap-3 rounded-md border p-3"
                >
                  <Checkbox
                    id={checkId}
                    checked={isOn}
                    onCheckedChange={(v) => toggle(line.lineId, v === true)}
                  />
                  <Label htmlFor={checkId} className="min-w-0 flex-1 text-sm font-normal">
                    <span className="block truncate">{line.name || t('productFallback')}</span>
                    <span className="text-muted-foreground block text-xs">
                      {t('returnsMaxQuantity', { count: String(line.returnableQuantity) })}
                    </span>
                  </Label>
                  {isOn && line.returnableQuantity > 1 && (
                    <select
                      aria-label={t('returnsQuantity')}
                      value={selected[line.lineId]}
                      onChange={(e) =>
                        setSelected((prev) => ({ ...prev, [line.lineId]: Number(e.target.value) }))
                      }
                      className="border-input bg-background text-foreground h-9 w-20 rounded-md border px-2 text-sm"
                    >
                      {Array.from({ length: line.returnableQuantity }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </fieldset>

          {eligibility.reasons.length > 0 && (
            <div className="space-y-1">
              <Label htmlFor="return-reason">{t('returnsReason')}</Label>
              <select
                id="return-reason"
                value={reasonCode}
                onChange={(e) => {
                  setError(null);
                  setReasonCode(e.target.value);
                }}
                className={SELECT_CLASS}
              >
                <option value="">{t('returnsReasonPlaceholder')}</option>
                {eligibility.reasons.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor="return-note">{t('returnsNote')}</Label>
            <Textarea
              id="return-note"
              value={note}
              maxLength={NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('returnsNotePlaceholder')}
            />
          </div>

          <div className="space-y-2">
            <p className="text-foreground text-sm font-medium">{t('returnsResolution')}</p>
            <RadioGroup
              value={resolution}
              onValueChange={(v) => setResolution(v as ReturnResolution)}
            >
              <div className="flex items-center gap-2">
                <RadioGroupItem value="REFUND" id="return-resolution-refund" />
                <Label htmlFor="return-resolution-refund" className="text-sm font-normal">
                  {t('returnsResolutionRefund')}
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="EXCHANGE" id="return-resolution-exchange" />
                <Label htmlFor="return-resolution-exchange" className="text-sm font-normal">
                  {t('returnsResolutionExchange')}
                </Label>
              </div>
            </RadioGroup>
            {resolution === 'EXCHANGE' && (
              <p className="text-muted-foreground text-xs">{t('returnsExchangeHint')}</p>
            )}
          </div>

          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            {t('cancel')}
          </Button>
          <Button type="button" disabled={submitting} onClick={submit}>
            {submitting ? t('returnsSubmitting') : t('returnsSubmit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
