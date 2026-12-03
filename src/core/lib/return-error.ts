import { getErrorCode } from '@/core/lib/add-to-cart-error';

/**
 * Message keys (under `account.*`) for the stable codes `requestReturn` refuses
 * with. The API's `message` is English whatever the shopper's language, so a
 * known code is always shown from our own messages. A refusal with no known code
 * (a network drop, a 5xx) returns `returnsErrorGeneric`.
 *
 * The rules are checked again on the server on every request, so the window can
 * close between the moment the dialog opened and the click: this is not dead
 * code just because the dialog already looked at `getReturnEligibility()`.
 */
const RETURN_ERROR_KEYS = {
  WINDOW_EXPIRED: 'returnsErrorWindowExpired',
  NOT_SHIPPED: 'returnsErrorNotShipped',
  RETURNS_DISABLED: 'returnsErrorDisabled',
  QUANTITY_EXCEEDS_RETURNABLE: 'returnsErrorQuantity',
  FINAL_SALE: 'returnsErrorNotReturnable',
  GIFT_CARD: 'returnsErrorNotReturnable',
  DIGITAL: 'returnsErrorNotReturnable',
  BUNDLE: 'returnsErrorNotReturnable',
  ALREADY_RETURNED: 'returnsErrorQuantity',
} as const;

export type ReturnErrorKey =
  | (typeof RETURN_ERROR_KEYS)[keyof typeof RETURN_ERROR_KEYS]
  | 'returnsErrorGeneric';

export function returnErrorKey(err: unknown): ReturnErrorKey {
  const code = getErrorCode(err);
  if (code && code in RETURN_ERROR_KEYS) {
    return RETURN_ERROR_KEYS[code as keyof typeof RETURN_ERROR_KEYS];
  }
  return 'returnsErrorGeneric';
}
