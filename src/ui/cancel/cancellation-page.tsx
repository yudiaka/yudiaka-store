'use client';

/**
 * Transaction-cancellation page (/cancel).
 *
 * The form itself is the merchant's dashboard form with key `cancellation`
 * (Customers → Contact Forms). It is loaded with `contactForms.get` and
 * submitted with `createInquiry` (POST /inquiries), exactly like /contact, so
 * the merchant can edit labels, add fields or change the success text without
 * a code change. Full name and ID number are always enforced as required on
 * the client as well, since a cancellation notice is invalid without them.
 *
 * Below the form: the other ways a customer may cancel (email, phone,
 * registered mail), as the consumer-protection rules require.
 */

import { useEffect, useMemo, useState } from 'react';
import { Mail, MapPin, Phone } from 'lucide-react';
import type { ContactFormPublic, ContactFormPublicField } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import { useTranslations } from '@/core/lib/translations';
import { LoadingSpinner } from '@/ui/shared/loading-spinner';
import { CANCELLATION_PRIVACY_NOTICE } from '@/ui/legal/legal-content';
import { RichText } from '@/ui/legal/legal-page';

const FORM_KEY = 'cancellation';
/** Keys that are required no matter how the dashboard form is configured. */
const ALWAYS_REQUIRED = new Set(['full_name', 'id_number']);

type FieldValue = string | string[] | boolean;

function defaultValueFor(field: ContactFormPublicField): FieldValue {
  if (field.type === 'CHECKBOX') return false;
  if (field.type === 'MULTI_SELECT') return [];
  return field.defaultValue ?? '';
}

function isEmpty(v: FieldValue | undefined): boolean {
  if (v === undefined) return true;
  if (typeof v === 'string') return v.trim().length === 0;
  if (Array.isArray(v)) return v.length === 0;
  return v === false;
}

function isRequired(field: ContactFormPublicField): boolean {
  return field.isRequired || ALWAYS_REQUIRED.has(field.key);
}

function colSpan(width?: string): string {
  switch (width) {
    case 'HALF':
      return 'col-span-6 sm:col-span-3';
    case 'THIRD':
      return 'col-span-6 sm:col-span-2';
    default:
      return 'col-span-6';
  }
}

const baseInput =
  'bg-white text-[#14204A] placeholder:text-[#14204A]/40 w-full rounded-lg border px-3 text-base focus:outline-none focus:ring-2';
const okInput = `${baseInput} border-[#D9C58F] focus:border-[#C9A227] focus:ring-[#C9A227]/30`;
const errInput = `${baseInput} border-red-400 focus:border-red-500 focus:ring-red-200`;

const INPUT_TYPES: Record<string, string> = {
  EMAIL: 'email',
  PHONE: 'tel',
  NUMBER: 'number',
  URL: 'url',
  DATE: 'date',
};

export function CancellationPage() {
  const t = useTranslations('cancellation');
  const tc = useTranslations('contact');
  const [schema, setSchema] = useState<ContactFormPublic | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, FieldValue>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [honeypot, setHoneypot] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const locale = useMemo(() => {
    if (typeof document !== 'undefined') return document.documentElement.lang || undefined;
    return undefined;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const form = await getClient().contactForms.get(FORM_KEY, locale);
        if (cancelled) return;
        setSchema(form);
        const initial: Record<string, FieldValue> = {};
        for (const field of form.fields) initial[field.key] = defaultValueFor(field);
        setValues(initial);
      } catch {
        if (cancelled) return;
        setSchemaError(t('loadError'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [t, locale]);

  function updateValue(key: string, value: FieldValue) {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || !schema) return;

    if (honeypot.trim().length > 0) {
      setSent(true);
      return;
    }

    const newErrors: Record<string, string> = {};
    for (const field of schema.fields) {
      const v = values[field.key];
      if (isRequired(field) && isEmpty(v)) {
        newErrors[field.key] = tc('fieldRequired', { label: field.label });
        continue;
      }
      const pattern = field.validation?.pattern;
      if (pattern && typeof v === 'string' && v.trim().length > 0) {
        let ok = true;
        try {
          ok = new RegExp(pattern).test(v.trim());
        } catch {
          ok = true;
        }
        if (!ok) {
          newErrors[field.key] =
            field.validation?.patternMessage || t('invalidField', { label: field.label });
        }
      }
    }
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }
    setErrors({});

    try {
      setLoading(true);
      setSubmitError(null);
      const payload: Record<string, unknown> = {};
      for (const field of schema.fields) {
        const raw = values[field.key];
        if (raw === undefined || isEmpty(raw)) continue;
        payload[field.key] = typeof raw === 'string' ? raw.trim() : raw;
      }
      await getClient().createInquiry({ formKey: schema.key, fields: payload, locale });
      setSent(true);
      const reset: Record<string, FieldValue> = {};
      for (const field of schema.fields) reset[field.key] = defaultValueFor(field);
      setValues(reset);
      setHoneypot('');
    } catch {
      setSubmitError(t('sendFailed'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="container-narrow max-w-3xl py-12">
      <header className="mb-8 text-center">
        <h1 className="font-display text-primary text-3xl font-black sm:text-4xl">{t('title')}</h1>
        <p className="text-muted-foreground mx-auto mt-3 max-w-xl text-base">
          {schema?.description || t('subtitle')}
        </p>
      </header>

      <section className="rounded-2xl border-2 border-[#C9A227] bg-[#FBF8F0] p-5 shadow-sm sm:p-8">
        {schemaError ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {schemaError}
          </div>
        ) : !schema ? (
          <div className="flex items-center justify-center py-16">
            <LoadingSpinner />
          </div>
        ) : sent ? (
          <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-8 text-center text-green-800">
            <p className="text-lg font-bold">{t('sentTitle')}</p>
            <p className="mt-2">{schema.successMessage || t('sentBody')}</p>
            <button
              type="button"
              onClick={() => setSent(false)}
              className="text-primary mt-4 text-sm font-medium hover:underline"
            >
              {tc('sendAnother')}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            {submitError && (
              <div className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {submitError}
              </div>
            )}

            <div
              aria-hidden="true"
              className="pointer-events-none absolute -start-[10000px] h-0 w-0 overflow-hidden"
            >
              <label htmlFor="cancel-honeypot">Leave this field empty</label>
              <input
                id="cancel-honeypot"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-6 gap-4">
              {schema.fields.map((field) => (
                <Field
                  key={field.key}
                  field={field}
                  value={values[field.key] ?? defaultValueFor(field)}
                  error={errors[field.key]}
                  onChange={(v) => updateValue(field.key, v)}
                  optionalLabel={tc('optional')}
                />
              ))}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn-gold btn-lg mt-6 flex w-full items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <>
                  <LoadingSpinner size="sm" />
                  {tc('sending')}
                </>
              ) : (
                schema.submitButton || t('submit')
              )}
            </button>
          </form>
        )}
      </section>

      <section className="mt-10 rounded-2xl bg-[#14204A] p-6 text-[#E9D9A6] sm:p-8">
        <h2 className="font-display text-gold text-2xl font-bold">{t('otherWaysTitle')}</h2>
        <p className="mt-2 text-base">{t('otherWaysIntro')}</p>
        <ul className="mt-5 grid gap-4 sm:grid-cols-3">
          <li className="flex items-start gap-3">
            <Mail className="text-gold mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div className="flex flex-col">
              <span className="font-bold text-white">{t('byEmail')}</span>
              <a
                href={`mailto:${t('email')}`}
                dir="ltr"
                className="hover:text-gold text-start underline underline-offset-4"
              >
                {t('email')}
              </a>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <Phone className="text-gold mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div className="flex flex-col">
              <span className="font-bold text-white">{t('byPhone')}</span>
              <a
                href={`tel:${t('phone').replace(/\D/g, '')}`}
                dir="ltr"
                className="hover:text-gold text-start underline underline-offset-4"
              >
                {t('phone')}
              </a>
              <span className="text-sm">{t('inPerson')}</span>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <MapPin className="text-gold mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div className="flex flex-col">
              <span className="font-bold text-white">{t('byMail')}</span>
              <address className="not-italic">{t('mailAddress')}</address>
            </div>
          </li>
        </ul>
        <p className="mt-5 text-sm">{t('oralNote')}</p>
      </section>

      <p className="text-muted-foreground mt-6 text-sm leading-7">
        <RichText text={CANCELLATION_PRIVACY_NOTICE} />
      </p>
    </div>
  );
}

function Field({
  field,
  value,
  error,
  onChange,
  optionalLabel,
}: {
  field: ContactFormPublicField;
  value: FieldValue;
  error?: string;
  onChange: (v: FieldValue) => void;
  optionalLabel: string;
}) {
  const id = `cancel-${field.key}`;
  const required = isRequired(field);
  const cls = error ? errInput : okInput;
  const strVal = typeof value === 'string' ? value : '';
  const describedBy = error ? `${id}-error` : undefined;

  const label = (
    <label htmlFor={id} className="mb-1.5 block text-sm font-bold text-[#14204A]">
      {field.label}
      {required ? (
        <span className="ms-0.5 text-red-600" aria-hidden>
          *
        </span>
      ) : (
        <span className="text-muted-foreground ms-1 font-normal">({optionalLabel})</span>
      )}
    </label>
  );
  const help = field.helpText ? (
    <p className="text-muted-foreground mt-1 text-xs">{field.helpText}</p>
  ) : null;
  const errorEl = error ? (
    <p id={`${id}-error`} className="mt-1 text-xs text-red-600">
      {error}
    </p>
  ) : null;

  let control: React.ReactNode;
  switch (field.type) {
    case 'TEXTAREA':
      control = (
        <textarea
          id={id}
          rows={5}
          required={required}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          placeholder={field.placeholder}
          maxLength={field.validation?.maxLength}
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
          className={`${cls} py-2`}
        />
      );
      break;
    case 'SELECT':
      control = (
        <select
          id={id}
          required={required}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
          className={`${cls} h-11`}
        >
          <option value="">—</option>
          {field.enumValues?.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      );
      break;
    case 'MULTI_SELECT': {
      const arr = Array.isArray(value) ? value : [];
      control = (
        <div className="space-y-2">
          {field.enumValues?.map((opt) => (
            <label key={opt.value} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={arr.includes(opt.value)}
                onChange={(e) =>
                  onChange(
                    e.target.checked ? [...arr, opt.value] : arr.filter((v) => v !== opt.value)
                  )
                }
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      );
      break;
    }
    case 'CHECKBOX':
      return (
        <div className={colSpan(field.width)}>
          <label htmlFor={id} className="flex items-start gap-2 text-sm">
            <input
              id={id}
              type="checkbox"
              required={required}
              checked={value === true}
              onChange={(e) => onChange(e.target.checked)}
              className="mt-0.5"
            />
            <span>{field.label}</span>
          </label>
          {help}
          {errorEl}
        </div>
      );
    default: {
      const isId = field.key === 'id_number';
      control = (
        <input
          id={id}
          type={INPUT_TYPES[field.type] ?? 'text'}
          inputMode={isId ? 'numeric' : undefined}
          dir={isId ? 'ltr' : undefined}
          autoComplete={field.key === 'full_name' ? 'name' : undefined}
          required={required}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          placeholder={field.placeholder}
          maxLength={field.validation?.maxLength}
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
          className={`${cls} h-11 ${isId ? 'text-end' : ''}`}
        />
      );
    }
  }

  return (
    <div className={colSpan(field.width)}>
      {label}
      {control}
      {help}
      {errorEl}
    </div>
  );
}
