'use client';

import { useEffect, useState } from 'react';
import { Link } from '@/core/lib/navigation';
import { getClient } from '@/core/lib/brainerce';
import { checkAuthStatus } from '@/core/lib/auth';
import { useTranslations } from '@/core/lib/translations';
import type { MyProductReview, ProductReview, ReviewPhotoUpload } from 'brainerce';
import { IconPlus, IconStar } from '@/ui/shared/icons';

interface ReviewFormProps {
  productId: string;
}

type PhotoPolicy = MyProductReview['photos'];

/**
 * Whether this store holds a review for the merchant's approval before shoppers see it.
 * `required` comes from getMyProductReview().reviewsRequireApproval, `awaiting` from the
 * customer's own review (myReview.pendingApproval). Both are absent on an older backend,
 * which means false.
 */
interface ReviewApproval {
  required: boolean;
  awaiting: boolean;
}

type Stage =
  | { kind: 'loading' }
  | { kind: 'signed_out' }
  | { kind: 'not_eligible'; reason: MyProductReview['reason'] }
  | { kind: 'submit'; photos: PhotoPolicy; approval: ReviewApproval }
  // `existingPhotos` comes from myImages, which INCLUDES photos still awaiting
  // the merchant — so a customer editing their review sees the one they already
  // uploaded instead of a form that looks like it lost it.
  | {
      kind: 'edit';
      review: ProductReview;
      photos: PhotoPolicy;
      existingPhotos: ReviewPhotoUpload[];
      approval: ReviewApproval;
    };

/**
 * Single component that decides which UI to render for a customer on a PDP:
 * - Loading while we check auth state and eligibility
 * - Signed out -> sign-in CTA
 * - Signed in but not eligible -> "purchase this product to review"
 * - Eligible without review -> submit form
 * - Eligible with existing review -> edit/delete form (rating + body prefilled)
 *
 * DESIGN ME — review submit/edit form; auth via checkAuthStatus(), eligibility
 * + existing review via getClient().getMyProductReview(productId).
 */
export function ReviewForm({ productId }: ReviewFormProps) {
  const [stage, setStage] = useState<Stage>({ kind: 'loading' });
  const t = useTranslations('reviews');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const auth = await checkAuthStatus();
      if (cancelled) return;
      if (!auth.isLoggedIn) {
        setStage({ kind: 'signed_out' });
        return;
      }
      try {
        const me = await getClient().getMyProductReview(productId);
        if (cancelled) return;
        if (!me.eligible) {
          setStage({ kind: 'not_eligible', reason: me.reason });
          return;
        }
        const existingPhotos: ReviewPhotoUpload[] = me.myImages.map((img) => ({
          key: img.assetKey,
          url: img.thumbnailUrl ?? img.url,
          width: img.width,
          height: img.height,
        }));
        if (me.myReview) {
          setStage({
            kind: 'edit',
            review: me.myReview,
            photos: me.photos,
            existingPhotos,
            approval: {
              required:
                (me as MyProductReview & { reviewsRequireApproval?: boolean })
                  .reviewsRequireApproval === true,
              awaiting:
                (me.myReview as ProductReview & { pendingApproval?: boolean }).pendingApproval ===
                true,
            },
          });
          return;
        }
        setStage({
          kind: 'submit',
          photos: me.photos,
          approval: {
            required:
              (me as MyProductReview & { reviewsRequireApproval?: boolean })
                .reviewsRequireApproval === true,
            awaiting: false,
          },
        });
      } catch {
        if (!cancelled) setStage({ kind: 'not_eligible', reason: 'product_not_found' });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [productId]);

  if (stage.kind === 'loading') {
    return (
      <p role="status" className="text-muted-foreground text-sm">
        {t('loading')}
      </p>
    );
  }

  if (stage.kind === 'signed_out') {
    return (
      <p className="text-muted-foreground text-sm">
        <Link href="/login" className="text-primary font-semibold underline underline-offset-2">
          {t('signIn')}
        </Link>{' '}
        {t('signInSuffix')}
      </p>
    );
  }

  if (stage.kind === 'not_eligible') {
    return <NotEligibleMessage reason={stage.reason} />;
  }

  if (stage.kind === 'edit') {
    return (
      <EditReviewBlock
        productId={productId}
        initial={stage.review}
        photos={stage.photos}
        approval={stage.approval}
        existingPhotos={stage.existingPhotos}
        onDeleted={() =>
          setStage({
            kind: 'submit',
            photos: stage.photos,
            approval: { ...stage.approval, awaiting: false },
          })
        }
      />
    );
  }

  return (
    <SubmitReviewBlock productId={productId} photos={stage.photos} approval={stage.approval} />
  );
}

function NotEligibleMessage({ reason }: { reason: MyProductReview['reason'] }) {
  const t = useTranslations('reviews');
  let message: string;
  switch (reason) {
    case 'no_eligible_order':
      message = t('onlyPurchasers');
      break;
    case 'reviews_disabled':
      message = t('reviewsDisabled');
      break;
    default:
      message = t('cannotReview');
  }
  return <p className="text-muted-foreground text-sm">{message}</p>;
}

function SubmitReviewBlock({
  productId,
  photos,
  approval,
}: {
  productId: string;
  photos: PhotoPolicy;
  approval: ReviewApproval;
}) {
  return (
    <ReviewEditor
      productId={productId}
      mode="create"
      initialRating={5}
      initialBody=""
      photos={photos}
      approval={approval}
      initialPhotos={[]}
    />
  );
}

function EditReviewBlock({
  productId,
  initial,
  photos,
  existingPhotos,
  approval,
  onDeleted,
}: {
  productId: string;
  initial: ProductReview;
  photos: PhotoPolicy;
  existingPhotos: ReviewPhotoUpload[];
  approval: ReviewApproval;
  onDeleted: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const t = useTranslations('reviews');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDelete() {
    if (!window.confirm(t('confirmDelete'))) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await getClient().deleteMyProductReview(productId);
      onDeleted();
      window.location.reload();
    } catch {
      setDeleteError(t('deleteFailed'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <ReviewEditor
        productId={productId}
        mode="edit"
        initialRating={initial.rating}
        initialBody={initial.body ?? ''}
        photos={photos}
        approval={approval}
        initialPhotos={existingPhotos}
      />
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
        <p className="text-muted-foreground text-xs">{t('startOver')}</p>
        <button
          type="button"
          onClick={handleDelete}
          disabled={deleting}
          className="text-destructive text-xs font-semibold underline underline-offset-2 disabled:opacity-50"
        >
          {deleting ? t('deleting') : t('deleteReview')}
        </button>
      </div>
      {deleteError && (
        <p role="alert" className="text-destructive mt-2 text-sm font-medium">
          {deleteError}
        </p>
      )}
    </div>
  );
}

/**
 * The actual form. Same shape for create and edit — only the API method
 * and the heading differ. Optimistic UX: success state + page reload to
 * let the server-rendered reviews list pick up the change.
 */
/**
 * Says, before and after submitting, that this store checks a review before it appears.
 * A held review is not in the public list, so without this the customer would conclude
 * that their review was lost.
 */
function ReviewApprovalNote({
  approval,
  mode,
}: {
  approval: ReviewApproval;
  mode: 'create' | 'edit';
}) {
  const t = useTranslations('reviews');
  if (approval.awaiting) {
    return (
      <p role="status" className="text-xs text-amber-700">
        {t('reviewAwaiting')}
      </p>
    );
  }
  if (!approval.required) return null;
  return (
    <p className="text-muted-foreground text-xs">
      {mode === 'edit' ? t('reviewEditNeedsApproval') : t('reviewNeedsApproval')}
    </p>
  );
}

function ReviewEditor({
  productId,
  mode,
  initialRating,
  initialBody,
  photos,
  initialPhotos,
  approval,
}: {
  productId: string;
  mode: 'create' | 'edit';
  initialRating: number;
  initialBody: string;
  photos: PhotoPolicy;
  initialPhotos: ReviewPhotoUpload[];
  approval: ReviewApproval;
}) {
  const [rating, setRating] = useState(initialRating);
  const t = useTranslations('reviews');
  const [body, setBody] = useState(initialBody);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [uploads, setUploads] = useState<ReviewPhotoUpload[]>(initialPhotos);
  const [uploading, setUploading] = useState(false);
  const roomLeft = photos.maxPerReview - uploads.length;

  async function handleFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    // Reset the input so picking the same file twice still fires a change event.
    event.target.value = '';
    if (picked.length === 0) return;

    const tooBig = picked.some((file) => file.size > photos.maxBytes);
    const accepted = picked.filter((file) => file.size <= photos.maxBytes).slice(0, roomLeft);
    if (tooBig) setError(t('photoTooLarge'));

    if (accepted.length === 0) return;
    setUploading(true);
    try {
      const done = await Promise.all(
        accepted.map((file) => getClient().uploadReviewPhoto(productId, file))
      );
      setUploads((prev) => [...prev, ...done]);
      if (!tooBig) setError(null);
    } catch {
      setError(t('photoUploadFailed'));
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const client = getClient();
      // imageKeys REPLACES the photo set, so send every key we still want. Keys,
      // never urls — the url on an upload is only good for the local preview.
      const input = {
        rating,
        body: body.trim() || undefined,
        ...(photos.enabled ? { imageKeys: uploads.map((upload) => upload.key) } : {}),
      };
      if (mode === 'edit') {
        await client.updateMyProductReview(productId, input);
      } else {
        await client.submitProductReview(productId, input);
      }
      setSuccess(true);
      setTimeout(() => window.location.reload(), 1200);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 409) {
        setError(t('alreadySubmitted'));
      } else if (status === 403) {
        setError(t('onlyPurchasers'));
      } else if (status === 429) {
        setError(t('tooMany'));
      } else {
        setError(mode === 'edit' ? t('updateFailed') : t('submitFailed'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <p role="status" className="text-primary text-sm font-semibold">
        {approval.required
          ? t('thanksPending')
          : mode === 'edit'
            ? t('thanksUpdated')
            : t('thanksSubmitted')}
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <h3 className="font-sans text-base font-semibold">
        {mode === 'edit' ? t('editYourReview') : t('writeReview')}
      </h3>
      <ReviewApprovalNote approval={approval} mode={mode} />

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">{t('yourRating')}</legend>
        <div className="inline-flex gap-1" role="radiogroup" aria-label={t('starRating')}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              onClick={() => setRating(n)}
              className={n <= rating ? 'text-primary' : 'text-border hover:text-primary/50'}
            >
              <IconStar size={24} filled={n <= rating} />
              <span className="sr-only">{n}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <label className="block text-sm font-medium">
        {t('yourReview')}{' '}
        <span className="text-muted-foreground font-normal">({t('optionalField')})</span>
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          maxLength={5000}
          rows={4}
          className="input mt-1.5 h-auto min-h-24 py-2.5"
        />
      </label>

      {photos.enabled && (
        <fieldset className="space-y-2">
          <legend className="text-foreground text-sm">
            {t('addPhotos')}{' '}
            <span className="text-muted-foreground text-xs">
              ({uploads.length}/{photos.maxPerReview})
            </span>
          </legend>

          {uploads.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {uploads.map((upload) => (
                <li key={upload.key} className="relative">
                  <img
                    src={upload.url}
                    alt=""
                    width={upload.width ?? undefined}
                    height={upload.height ?? undefined}
                    className="border-border h-20 w-20 rounded-sm border object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setUploads((prev) => prev.filter((item) => item.key !== upload.key))
                    }
                    aria-label={t('removePhoto')}
                    className="bg-background/90 text-foreground absolute end-1 top-1 rounded-full px-1.5 text-xs leading-5 shadow-sm"
                  >
                    &times;
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* A <label> wrapping a visually hidden input, not a bare file control.
              The browser's own "Choose Files" button cannot be styled and looks
              nothing like the rest of the form. Two things this has to do that the
              native control did for free: `disabled` on a hidden input greys
              NOTHING, so the label paints its own disabled state, and the line
              underneath says WHY it is disabled rather than leaving a dead button.
              The input stays a real input (no ref.click()) so keyboard and
              assistive tech reach it, and focus-within restores the focus ring. */}
          <label
            className={`btn-outline btn-sm focus-within:ring-primary/40 inline-flex cursor-pointer items-center gap-2 focus-within:ring-2 ${
              uploading || roomLeft <= 0 ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            <IconPlus size={16} />
            {uploading ? t('photoUploading') : t('choosePhotos')}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              disabled={uploading || roomLeft <= 0}
              onChange={handleFiles}
              className="sr-only"
            />
          </label>

          <p className="text-muted-foreground text-xs">
            {roomLeft <= 0
              ? t('photoLimitReached', { max: String(photos.maxPerReview) })
              : t('photoFormats', { mb: String(Math.round(photos.maxBytes / (1024 * 1024))) })}
          </p>
          {/* Said BEFORE they submit: a shopper who uploads, submits, and cannot
              find their photo will conclude the site is broken. */}
          {photos.requiresApproval && (
            <p className="text-muted-foreground text-xs">{t('photosNeedApproval')}</p>
          )}
        </fieldset>
      )}

      {error && (
        <p role="alert" className="text-destructive text-sm font-medium">
          {error}
        </p>
      )}

      <button type="submit" disabled={submitting || uploading} className="btn-primary btn-sm">
        {submitting
          ? mode === 'edit'
            ? t('saving')
            : t('submittingBtn')
          : mode === 'edit'
            ? t('saveChanges')
            : t('submitReview')}
      </button>
    </form>
  );
}
