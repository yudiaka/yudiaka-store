'use client';

import { useState, useEffect, useRef } from 'react';
import type { SetShippingAddressDto, ShippingDestinations, AddressSuggestion } from 'brainerce';
import { useTranslations } from '@/core/lib/translations';
import { cn } from '@/core/lib/utils';
import { isValidEmail, isValidPostalCode } from '@/core/lib/validation';
import { getClient } from '@/core/lib/brainerce';
import { useRegion } from '@/core/providers/store-provider';
import { usePageExists } from '@/core/hooks/use-page-exists';

// Debounce address-suggestion calls rather than firing on every keystroke —
// both to avoid a jumpy dropdown and to keep autocomplete-session call volume
// reasonable (see `getAddressSuggestions` doc in the SDK).
const ADDRESS_SEARCH_DEBOUNCE_MS = 300;
const ADDRESS_SEARCH_MIN_CHARS = 3;

// Editing any of these invalidates a previously picked suggestion: its
// coordinates describe the address the shopper selected, not what is in the
// inputs now. See `pickedPlace` below.
const PLACE_INVALIDATING_FIELDS = new Set<string>([
  'line1',
  'line2',
  'city',
  'region',
  'postalCode',
  'country',
]);

interface CheckoutConsent {
  acceptsMarketing: boolean;
  saveDetails: boolean;
  /**
   * The shopper ticked "save my card for future purchases". Payment providers
   * require this explicit, unchecked-by-default consent before a card may be
   * vaulted, so `saveCard` is only ever sent to createPaymentIntent from here.
   */
  saveCard: boolean;
}

interface CheckoutFormProps {
  onSubmit: (address: SetShippingAddressDto, consent: CheckoutConsent) => void;
  loading?: boolean;
  initialValues?: Partial<SetShippingAddressDto>;
  destinations?: ShippingDestinations | null;
  className?: string;
  showSaveDetails?: boolean;
  /** Offer the save-card consent (logged-in customers only — a guest has no account to keep it). */
  showSaveCard?: boolean;
  emailOnly?: boolean;
}

export function CheckoutForm({
  onSubmit,
  loading = false,
  initialValues,
  destinations,
  className,
  showSaveDetails = false,
  showSaveCard = false,
  emailOnly = false,
}: CheckoutFormProps) {
  const [formData, setFormData] = useState<SetShippingAddressDto>({
    email: initialValues?.email || '',
    firstName: initialValues?.firstName || '',
    lastName: initialValues?.lastName || '',
    line1: initialValues?.line1 || '',
    line2: initialValues?.line2 || '',
    city: initialValues?.city || '',
    region: initialValues?.region || '',
    postalCode: initialValues?.postalCode || '',
    country: initialValues?.country || '',
    phone: initialValues?.phone || '',
    notes: initialValues?.notes || '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const hasPrivacyPage = usePageExists('privacy');
  const hasTermsPage = usePageExists('terms');
  // Unchecked by default: saving a card needs the shopper's affirmative act.
  const [saveCard, setSaveCard] = useState(false);
  const [acceptsMarketing, setAcceptsMarketing] = useState(false);
  const [saveDetails, setSaveDetails] = useState(true);
  const t = useTranslations('checkoutForm');
  const tc = useTranslations('common');
  // Address resolution is region-scoped too: the same lookup can price and
  // zone differently per region. `undefined` on a store with no regions, and
  // the SDK omits the query param.
  const { regionId } = useRegion();
  const hasAppliedPrefill = useRef(!!initialValues);

  // Address-autocomplete state — groups one address-entry attempt for
  // session-token billing (see `getAddressSuggestions` in the SDK). A fresh
  // token is minted whenever a suggestion is picked, ending that session.
  const [addressSuggestions, setAddressSuggestions] = useState<AddressSuggestion[]>([]);
  const [showAddressSuggestions, setShowAddressSuggestions] = useState(false);
  const [isSearchingAddress, setIsSearchingAddress] = useState(false);
  const [outsideDeliveryZone, setOutsideDeliveryZone] = useState(false);
  // The suggestion the shopper actually picked, kept so it can ride along to
  // `setShippingAddress`. That is what lets the server match map-drawn
  // ("polygon") delivery zones against this address's exact coordinates
  // instead of geocoding the typed text — skipping it is the most common
  // cause of "the store says it doesn't deliver here, but it does". Null
  // whenever the address was typed by hand or edited after picking.
  const [pickedPlace, setPickedPlace] = useState<{
    placeId: string;
    sessionToken: string;
  } | null>(null);
  const addressSessionToken = useRef(
    typeof crypto !== 'undefined' ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
  );
  const addressSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (addressSearchTimer.current) clearTimeout(addressSearchTimer.current);
    };
  }, []);

  function handleLine1Change(value: string) {
    updateField('line1', value);
    setOutsideDeliveryZone(false);

    if (addressSearchTimer.current) clearTimeout(addressSearchTimer.current);

    const query = value.trim();
    if (query.length < ADDRESS_SEARCH_MIN_CHARS) {
      setAddressSuggestions([]);
      setShowAddressSuggestions(false);
      return;
    }

    addressSearchTimer.current = setTimeout(async () => {
      setIsSearchingAddress(true);
      try {
        const results = await getClient().getAddressSuggestions(query, addressSessionToken.current);
        setAddressSuggestions(results);
        setShowAddressSuggestions(results.length > 0);
      } catch {
        // Autocomplete is a soft enhancement — a failed lookup just means no
        // suggestions this keystroke; the shopper can keep typing manually.
        setAddressSuggestions([]);
        setShowAddressSuggestions(false);
      } finally {
        setIsSearchingAddress(false);
      }
    }, ADDRESS_SEARCH_DEBOUNCE_MS);
  }

  async function handleSelectAddressSuggestion(suggestion: AddressSuggestion) {
    setShowAddressSuggestions(false);
    // The token this resolution is billed under — hand the SAME one to
    // `setShippingAddress` so a server-side cache miss re-resolves within this
    // autocomplete session instead of opening a new (billed) one.
    const resolvingSessionToken = addressSessionToken.current;
    try {
      const { address, inZone } = await getClient().getAddressDetails(
        suggestion.placeId,
        resolvingSessionToken,
        { regionId }
      );
      setFormData((prev) => {
        const country = address.country || prev.country;
        // Only accept address.region if it's one of THIS store's known
        // region codes for the resolved country (destinations.regions —
        // the same list the dropdown below renders, backed by our own
        // geo-data, not Google's). Google's region code usually lines up
        // (both ultimately trace back to ISO 3166-2), but never assign a
        // value the dropdown wouldn't recognize — better an unselected
        // dropdown the shopper fills in than a silently-wrong one.
        const validRegions = destinations?.regions[country] ?? [];
        const resolvedRegionValid = validRegions.some((r) => r.code === address.region);
        return {
          ...prev,
          line1: address.line1 || prev.line1,
          city: address.city || prev.city,
          region: resolvedRegionValid
            ? address.region
            : country !== prev.country
              ? ''
              : prev.region,
          postalCode: address.postalCode || prev.postalCode,
          country,
        };
      });
      setOutsideDeliveryZone(!inZone);
      // Note we deliberately do NOT copy address.lat/lng into the form: no
      // address endpoint accepts coordinates (zone matching decides which rate
      // is charged, so the server resolves them from the placeId itself).
      // They're yours to use for a map pin and nothing else.
      setPickedPlace({ placeId: suggestion.placeId, sessionToken: resolvingSessionToken });
    } catch {
      // Resolution failed — keep whatever the shopper had typed/selected as
      // the visible text; they can still fill in the rest manually.
      setPickedPlace(null);
    } finally {
      // New session for the next address-entry attempt.
      addressSessionToken.current =
        typeof crypto !== 'undefined' ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
      setAddressSuggestions([]);
    }
  }

  // Sync prefill data when it arrives async (e.g. from getCheckoutPrefillData)
  useEffect(() => {
    if (!initialValues || hasAppliedPrefill.current) return;
    hasAppliedPrefill.current = true;
    setFormData((prev) => ({
      email: initialValues.email || prev.email,
      firstName: initialValues.firstName || prev.firstName,
      lastName: initialValues.lastName || prev.lastName,
      line1: initialValues.line1 || prev.line1,
      line2: initialValues.line2 || prev.line2 || '',
      city: initialValues.city || prev.city,
      region: initialValues.region || prev.region || '',
      postalCode: initialValues.postalCode || prev.postalCode,
      country: initialValues.country || prev.country,
      phone: initialValues.phone || prev.phone || '',
      notes: prev.notes || '',
    }));
  }, [initialValues]);

  const hasCountryOptions = destinations && destinations.countries.length > 0;
  const countryRegions = destinations?.regions[formData.country];
  const hasRegionOptions = countryRegions && countryRegions.length > 0;

  function validate(): boolean {
    const newErrors: Record<string, string> = {};

    if (!formData.email.trim()) {
      newErrors.email = t('emailRequired');
    } else if (!isValidEmail(formData.email.trim())) {
      newErrors.email = t('emailInvalid');
    }

    if (!formData.firstName.trim()) {
      newErrors.firstName = t('firstNameRequired');
    }
    if (!formData.lastName.trim()) {
      newErrors.lastName = t('lastNameRequired');
    }
    if (!emailOnly) {
      if (!formData.line1.trim()) {
        newErrors.line1 = t('addressRequired');
      }
      if (!formData.city.trim()) {
        newErrors.city = t('cityRequired');
      }
      if (!formData.postalCode.trim()) {
        newErrors.postalCode = t('postalCodeRequired');
      } else if (!isValidPostalCode(formData.postalCode.trim())) {
        newErrors.postalCode = t('postalCodeInvalid');
      }
      if (!formData.country.trim()) {
        newErrors.country = t('countryRequired');
      }
    }
    if (!privacyAccepted) {
      newErrors.privacy = t('privacyRequired');
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (validate()) {
      onSubmit(
        {
          ...formData,
          // Both undefined when the shopper typed the address by hand or
          // edited it after picking a suggestion — the server then geocodes
          // the text, which is the right behaviour once the two disagree.
          placeId: pickedPlace?.placeId,
          placeSessionToken: pickedPlace?.sessionToken,
        },
        {
          acceptsMarketing,
          saveDetails: showSaveDetails && saveDetails,
          saveCard: showSaveCard && saveCard,
        }
      );
    }
  }

  function updateField(field: keyof SetShippingAddressDto, value: string) {
    setFormData((prev) => {
      const next = { ...prev, [field]: value };
      // Reset region when country changes
      if (field === 'country' && value !== prev.country) {
        next.region = '';
      }
      return next;
    });
    // Once any address field is edited, the picked suggestion no longer
    // describes what is in the form — keeping its placeId would match delivery
    // zones against the address the shopper originally selected.
    if (PLACE_INVALIDATING_FIELDS.has(field)) {
      setPickedPlace(null);
    }
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  }

  const inputClass =
    'bg-background text-foreground placeholder:text-muted-foreground focus:ring-primary/20 focus:border-primary h-10 w-full rounded border px-3 text-sm focus:outline-none focus:ring-2';
  const selectClass =
    'bg-background text-foreground focus:ring-primary/20 focus:border-primary h-10 w-full appearance-none rounded border px-3 text-sm focus:outline-none focus:ring-2';

  return (
    <form onSubmit={handleSubmit} className={cn('space-y-4', className)}>
      {/* Email */}
      <div>
        <label htmlFor="email" className="text-foreground mb-1 block text-sm font-medium">
          {t('email')} <span className="text-destructive">*</span>
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={formData.email}
          onChange={(e) => updateField('email', e.target.value)}
          className={cn(inputClass, errors.email ? 'border-destructive' : 'border-border')}
          placeholder="your@email.com"
        />
        {errors.email && <p className="text-destructive mt-1 text-xs">{errors.email}</p>}
      </div>

      {/* Name row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="firstName" className="text-foreground mb-1 block text-sm font-medium">
            {t('firstName')} <span className="text-destructive">*</span>
          </label>
          <input
            id="firstName"
            name="firstName"
            type="text"
            autoComplete="given-name"
            value={formData.firstName}
            onChange={(e) => updateField('firstName', e.target.value)}
            className={cn(inputClass, errors.firstName ? 'border-destructive' : 'border-border')}
          />
          {errors.firstName && <p className="text-destructive mt-1 text-xs">{errors.firstName}</p>}
        </div>

        <div>
          <label htmlFor="lastName" className="text-foreground mb-1 block text-sm font-medium">
            {t('lastName')} <span className="text-destructive">*</span>
          </label>
          <input
            id="lastName"
            name="lastName"
            type="text"
            autoComplete="family-name"
            value={formData.lastName}
            onChange={(e) => updateField('lastName', e.target.value)}
            className={cn(inputClass, errors.lastName ? 'border-destructive' : 'border-border')}
          />
          {errors.lastName && <p className="text-destructive mt-1 text-xs">{errors.lastName}</p>}
        </div>
      </div>

      {!emailOnly && (
        <>
          {/* Country + Region row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="country" className="text-foreground mb-1 block text-sm font-medium">
                {t('country')} <span className="text-destructive">*</span>
              </label>
              {hasCountryOptions ? (
                <select
                  id="country"
                  name="country"
                  autoComplete="country"
                  value={formData.country}
                  onChange={(e) => updateField('country', e.target.value)}
                  className={cn(
                    selectClass,
                    errors.country ? 'border-destructive' : 'border-border'
                  )}
                >
                  <option value="">{t('selectCountry')}</option>
                  {destinations.countries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="country"
                  name="country"
                  type="text"
                  autoComplete="country"
                  value={formData.country}
                  onChange={(e) => updateField('country', e.target.value)}
                  className={cn(
                    inputClass,
                    errors.country ? 'border-destructive' : 'border-border'
                  )}
                  placeholder={t('countryPlaceholder')}
                />
              )}
              {errors.country && <p className="text-destructive mt-1 text-xs">{errors.country}</p>}
            </div>

            <div>
              <label htmlFor="region" className="text-foreground mb-1 block text-sm font-medium">
                {t('stateRegion')}
              </label>
              {hasRegionOptions ? (
                <select
                  id="region"
                  name="region"
                  autoComplete="address-level1"
                  value={formData.region || ''}
                  onChange={(e) => updateField('region', e.target.value)}
                  className={cn(selectClass, 'border-border')}
                >
                  <option value="">{t('selectRegion')}</option>
                  {countryRegions.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="region"
                  name="region"
                  type="text"
                  autoComplete="address-level1"
                  value={formData.region || ''}
                  onChange={(e) => updateField('region', e.target.value)}
                  className={cn(inputClass, 'border-border')}
                />
              )}
            </div>
          </div>

          {/* Address line 1 — autocomplete typeahead */}
          <div className="relative">
            <label htmlFor="line1" className="text-foreground mb-1 block text-sm font-medium">
              {t('address')} <span className="text-destructive">*</span>
            </label>
            {/* `autoComplete="off"` is deliberate and must stay. This field is a
                typeahead (Places suggestions below): the browser's own saved-address
                dropdown would open on top of ours and the two fight over the same
                input. Every OTHER field in this form keeps its real autofill token. */}
            <input
              id="line1"
              name="line1"
              type="text"
              autoComplete="off"
              value={formData.line1}
              onChange={(e) => handleLine1Change(e.target.value)}
              onFocus={() => setShowAddressSuggestions(addressSuggestions.length > 0)}
              onBlur={() => setTimeout(() => setShowAddressSuggestions(false), 150)}
              className={cn(inputClass, errors.line1 ? 'border-destructive' : 'border-border')}
              placeholder={t('streetAddress')}
            />
            {errors.line1 && <p className="text-destructive mt-1 text-xs">{errors.line1}</p>}

            {showAddressSuggestions && addressSuggestions.length > 0 && (
              <ul className="bg-background border-border absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded border shadow-lg">
                {addressSuggestions.map((suggestion) => (
                  <li key={suggestion.placeId}>
                    <button
                      type="button"
                      // onMouseDown fires before the input's onBlur, so the
                      // click registers before the dropdown closes.
                      onMouseDown={() => handleSelectAddressSuggestion(suggestion)}
                      className="hover:bg-muted w-full px-3 py-2 text-start text-sm"
                    >
                      {suggestion.description}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {isSearchingAddress && (
              <p className="text-muted-foreground mt-1 text-xs">{t('searchingAddress')}</p>
            )}
            {outsideDeliveryZone && (
              <p className="mt-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                {t('outsideDeliveryZone')}
              </p>
            )}
          </div>

          {/* Address line 2 */}
          <div>
            <label htmlFor="line2" className="text-foreground mb-1 block text-sm font-medium">
              {t('apartmentSuite')}
            </label>
            <input
              id="line2"
              name="line2"
              type="text"
              autoComplete="address-line2"
              value={formData.line2 || ''}
              onChange={(e) => updateField('line2', e.target.value)}
              className={cn(inputClass, 'border-border')}
              placeholder={t('aptPlaceholder')}
            />
          </div>

          {/* City + Postal code row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="city" className="text-foreground mb-1 block text-sm font-medium">
                {t('city')} <span className="text-destructive">*</span>
              </label>
              <input
                id="city"
                name="city"
                type="text"
                autoComplete="address-level2"
                value={formData.city}
                onChange={(e) => updateField('city', e.target.value)}
                className={cn(inputClass, errors.city ? 'border-destructive' : 'border-border')}
              />
              {errors.city && <p className="text-destructive mt-1 text-xs">{errors.city}</p>}
            </div>

            <div>
              <label
                htmlFor="postalCode"
                className="text-foreground mb-1 block text-sm font-medium"
              >
                {t('postalCode')} <span className="text-destructive">*</span>
              </label>
              <input
                id="postalCode"
                name="postalCode"
                type="text"
                autoComplete="postal-code"
                // No numeric inputMode on purpose: postal codes are not digits-only
                // everywhere (UK "SW1A 1AA", Canada "K1A 0B1"), and a numeric
                // keypad would make them impossible to type.
                value={formData.postalCode}
                onChange={(e) => updateField('postalCode', e.target.value)}
                className={cn(
                  inputClass,
                  errors.postalCode ? 'border-destructive' : 'border-border'
                )}
              />
              {errors.postalCode && (
                <p className="text-destructive mt-1 text-xs">{errors.postalCode}</p>
              )}
            </div>
          </div>

          {/* Phone */}
          <div>
            <label htmlFor="phone" className="text-foreground mb-1 block text-sm font-medium">
              {t('phone')}
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              value={formData.phone || ''}
              onChange={(e) => updateField('phone', e.target.value)}
              className={cn(inputClass, 'border-border')}
              maxLength={50}
              placeholder={t('phonePlaceholder')}
            />
          </div>
        </>
      )}

      {/* Order notes (optional) */}
      <div>
        <label htmlFor="orderNotes" className="text-foreground mb-1 block text-sm font-medium">
          {t('orderNotes')}
        </label>
        <textarea
          id="orderNotes"
          name="notes"
          value={formData.notes || ''}
          onChange={(e) => updateField('notes', e.target.value)}
          maxLength={2000}
          rows={3}
          className={cn(
            inputClass,
            'border-border h-auto min-h-[80px] resize-y py-2 leading-relaxed'
          )}
          placeholder={t('orderNotesPlaceholder')}
        />
      </div>

      {/* Privacy Policy (required) */}
      <div>
        <label className="flex cursor-pointer items-start gap-2">
          <input
            type="checkbox"
            checked={privacyAccepted}
            onChange={(e) => {
              setPrivacyAccepted(e.target.checked);
              if (e.target.checked && errors.privacy) {
                setErrors((prev) => {
                  const next = { ...prev };
                  delete next.privacy;
                  return next;
                });
              }
            }}
            className="accent-primary mt-0.5"
          />
          <span className="text-muted-foreground text-sm">
            {t('privacyAcceptPrefix')}{' '}
            {hasTermsPage === false ? (
              <span className="text-foreground">{t('termsLink')}</span>
            ) : (
              <a
                href="/pages/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-2"
              >
                {t('termsLink')}
              </a>
            )}{' '}
            {t('termsAndPrivacyJoin')}{' '}
            {hasPrivacyPage === false ? (
              <span className="text-foreground">{t('privacyPolicyLink')}</span>
            ) : (
              <a
                href="/pages/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-2"
              >
                {t('privacyPolicyLink')}
              </a>
            )}{' '}
            <span className="text-destructive">*</span>
          </span>
        </label>
        {errors.privacy && <p className="text-destructive mt-1 text-xs">{errors.privacy}</p>}
      </div>

      {/* Marketing consent (optional) */}
      <label className="flex cursor-pointer items-start gap-2">
        <input
          type="checkbox"
          checked={acceptsMarketing}
          onChange={(e) => setAcceptsMarketing(e.target.checked)}
          className="accent-primary mt-0.5"
        />
        <span className="text-muted-foreground text-sm">{t('acceptsMarketing')}</span>
      </label>

      {/* Save details for next time (logged-in users only) */}
      {showSaveDetails && (
        <label className="flex cursor-pointer items-start gap-2">
          <input
            type="checkbox"
            checked={saveDetails}
            onChange={(e) => setSaveDetails(e.target.checked)}
            className="accent-primary mt-0.5"
          />
          <span className="text-muted-foreground text-sm">{t('saveDetailsForNextTime')}</span>
        </label>
      )}

      {/* Save card for future purchases (logged-in, opt-in, unchecked) */}
      {showSaveCard && (
        <label className="flex cursor-pointer items-start gap-2">
          <input
            type="checkbox"
            checked={saveCard}
            onChange={(e) => setSaveCard(e.target.checked)}
            className="accent-primary mt-0.5"
          />
          <span className="text-muted-foreground text-sm">{t('saveCardConsent')}</span>
        </label>
      )}

      <button
        type="submit"
        disabled={loading}
        className="bg-primary text-primary-foreground w-full rounded px-6 py-3 text-sm font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {loading ? tc('saving') : emailOnly ? t('continueToPayment') : t('continueToShipping')}
      </button>
    </form>
  );
}
