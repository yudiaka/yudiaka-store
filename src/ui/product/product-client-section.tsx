'use client';

import { useEffect } from 'react';
import { CdnImage as Image } from '@/ui/shared/cdn-image';
import { NoPhotoTile } from '@/ui/shared/no-photo-tile';
import type { Product, ProductMetafield } from 'brainerce';
import { useProductPage } from '@/core/hooks/use-product-page';
import { addToCartErrorMessageKey } from '@/core/lib/add-to-cart-error';
import { PriceDisplay } from '@/ui/product/price-display';
import { VariantSelector } from '@/ui/product/variant-selector';
import { StockBadge } from '@/ui/product/stock-badge';
import { DiscountBadge } from '@/ui/product/discount-badge';
import { WishlistButton } from '@/ui/product/wishlist-button';
import { BackInStockForm, canOfferStockAlert } from '@/ui/product/back-in-stock-form';
import { RecommendationSection } from '@/ui/product/recommendation-section';
import { customersAlsoBoughtOf } from '@/core/lib/sdk-compat';
import { FrequentlyBoughtTogether } from '@/ui/product/frequently-bought-together';
import { CustomizationFields } from '@/ui/product/customization-fields';
import { ModifierGroupSelector } from '@/ui/product/modifier-group-selector';
import { useTranslations } from '@/core/lib/translations';
import { flyToCart, firstVisible } from '@/ui/shared/fly-to-cart';
import { openCartDrawer } from '@/ui/cart/cart-drawer';
import { sanitizeProductHtml } from '@/core/lib/sanitize-html';
import { safeHttpUrl } from '@/core/lib/safe-http-url';
import { cn } from '@/core/lib/utils';
import {
  IconBag,
  IconCheck,
  IconMinus,
  IconPlus,
  IconTruck,
  IconBadgeCheck,
  IconDownload,
} from '@/ui/shared/icons';

/** Render a metafield value based on its type */
function MetafieldValue({ field }: { field: ProductMetafield }) {
  const tc = useTranslations('common');
  switch (field.type) {
    case 'IMAGE': {
      if (!field.value) return <span>-</span>;
      return (
        <img
          src={field.value}
          alt={field.definitionName}
          className="h-16 w-16 rounded-lg border object-cover"
        />
      );
    }
    case 'GALLERY': {
      let urls: string[] = [];
      try {
        const parsed = JSON.parse(field.value);
        urls = Array.isArray(parsed)
          ? parsed.filter((u: unknown) => typeof u === 'string' && u)
          : [];
      } catch {
        urls = field.value ? [field.value] : [];
      }
      if (urls.length === 0) return <span>-</span>;
      return (
        <span className="flex flex-wrap gap-2">
          {urls.map((url, i) => (
            <img
              key={i}
              src={url}
              alt={`${field.definitionName} ${i + 1}`}
              className="h-16 w-16 rounded-lg border object-cover"
            />
          ))}
        </span>
      );
    }
    case 'URL': {
      if (!field.value) return <span>-</span>;
      // Free text: only an http(s) address becomes a link, so `javascript:` can never run on click.
      const href = safeHttpUrl(field.value);
      return href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline underline-offset-2"
        >
          {field.value}
        </a>
      ) : (
        <span className="break-all">{field.value}</span>
      );
    }
    case 'COLOR':
      return field.value ? (
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-block h-4 w-4 rounded-full border"
            style={{ backgroundColor: field.value }}
          />
          {field.value}
        </span>
      ) : (
        <span>-</span>
      );
    case 'BOOLEAN':
      return <span>{field.value === 'true' ? tc('yes') : tc('no')}</span>;
    case 'DATE':
    case 'DATETIME': {
      if (!field.value) return <span>-</span>;
      try {
        const date = new Date(field.value);
        return (
          <span>
            {field.type === 'DATETIME' ? date.toLocaleString() : date.toLocaleDateString()}
          </span>
        );
      } catch {
        return <span>{field.value}</span>;
      }
    }
    default:
      return <span>{field.value || '-'}</span>;
  }
}

interface ProductClientSectionProps {
  product: Product;
  /**
   * From `getStoreInfo().stockAlertsEnabled` — the merchant switch for
   * back-in-stock alerts on this storefront. Undefined on a public-storefront
   * (storeId) client, where the setting does not apply and the feature is on.
   */
  stockAlertsEnabled?: boolean;
}

export function ProductClientSection({
  product: initialProduct,
  stockAlertsEnabled,
}: ProductClientSectionProps) {
  const t = useTranslations('productDetail');

  const {
    product,
    recommendations,
    images,
    selectedImageIndex,
    setSelectedImageIndex,
    mainImageUrl,
    selectedVariant,
    setSelectedVariant,
    priceInfo,
    displayPrice,
    inventory,
    canPurchase,
    description,
    quantity,
    setQuantity,
    addingToCart,
    addedMessage,
    addToCartError,
    handleAddToCart,
    customizationFields,
    customizationValues,
    setCustomizationValues,
    customizationErrors,
    modifierGroups,
    modifierSelections,
    setModifierSelection,
    modifierError,
  } = useProductPage(initialProduct);

  // `addedMessage` flips true only after the server confirms the add (it
  // stays false on validation failures), so it is the reliable moment to
  // slide the mini-cart open.
  useEffect(() => {
    if (addedMessage) openCartDrawer();
  }, [addedMessage]);

  return (
    <article className="container-narrow py-8 lg:py-12">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:gap-14">
        {/* Image Gallery */}
        <figure className="lg:sticky lg:top-24 lg:self-start">
          {/* `relative` + `aspect-square` are layout-critical for next/image fill */}
          <div
            data-pdp-gallery
            className="relative aspect-square overflow-hidden rounded-2xl border-2 border-[#C9A227] bg-[#14204A] shadow-[0_28px_60px_-30px_rgba(14,23,53,0.55)]"
          >
            {mainImageUrl ? (
              <Image
                src={mainImageUrl}
                alt={product.name}
                fill
                sizes="(max-width: 1024px) 100vw, 50vw"
                priority
                className="object-cover"
              />
            ) : (
              // No photo yet: the designed typographic tile. The h1 beside the
              // gallery carries the accessible name.
              <NoPhotoTile name={product.name} size="lg" />
            )}
          </div>

          {/* Thumbnails */}
          {images.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-2.5">
              {images.map((img, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSelectedImageIndex(idx)}
                  aria-pressed={selectedImageIndex === idx}
                  className={cn(
                    'relative h-[4.5rem] w-[4.5rem] overflow-hidden rounded-lg bg-[#14204A] transition-colors',
                    selectedImageIndex === idx
                      ? 'border-[3px] border-[#C9A227]'
                      : 'border border-[#D9C58F] hover:border-[#C9A227]'
                  )}
                >
                  <Image
                    src={img.url}
                    alt={img.alt || `${product.name} ${idx + 1}`}
                    fill
                    sizes="72px"
                    className="object-cover"
                  />
                </button>
              ))}
            </div>
          )}
          <figcaption className="sr-only">{product.name}</figcaption>
        </figure>

        {/* Product Info / buy box */}
        <section className="max-w-xl">
          {/* Categories */}
          {product.categories && product.categories.length > 0 && (
            <p className="mb-2 text-[0.95rem] font-bold text-gold-ink">
              {product.categories.map((cat) => cat.name).join(' · ')}
            </p>
          )}

          {/* Brand */}
          {(product as { brands?: Array<{ id: string; name: string }> }).brands &&
            (product as { brands: Array<{ id: string; name: string }> }).brands.length > 0 && (
              <p className="text-muted-foreground mb-1 text-sm">
                {t('by')}{' '}
                <span className="text-foreground font-medium">
                  {(product as { brands: Array<{ id: string; name: string }> }).brands
                    .map((b) => b.name)
                    .join(', ')}
                </span>
              </p>
            )}

          {/* Title */}
          <h1 className="font-display text-3xl font-black text-primary sm:text-[2.6rem] sm:leading-tight">
            {product.name}
          </h1>

          {/* Tags */}
          {(product as unknown as { tags?: Array<{ id: string; name: string }> }).tags &&
            (product as unknown as { tags: Array<{ id: string; name: string }> }).tags.length >
              0 && (
              <ul className="text-muted-foreground mt-2 flex flex-wrap gap-1.5 text-xs">
                {(product as unknown as { tags: Array<{ id: string; name: string }> }).tags.map(
                  (tag) => (
                    <li key={tag.id}>#{tag.name}</li>
                  )
                )}
              </ul>
            )}

          {/* Price + stock */}
          <div className="mt-5 flex flex-wrap items-center gap-4 border-b border-[#D9C58F] pb-6 [&_[data-size=lg]>span:first-child]:text-3xl [&_[data-size=lg]>span:first-child]:font-black [&_[data-size=lg]>span:first-child]:text-gold-ink">
            <PriceDisplay
              price={displayPrice.price}
              salePrice={displayPrice.salePrice ?? undefined}
              currency={displayPrice.currency}
              size="lg"
            />
            {/* Active discount rule on this product, as a badge.
                `product.discount` is returned by getProductBySlug and is
                null/absent when no rule applies, and DiscountBadge returns
                null on a falsy `discount`, so this renders nothing on a store
                with no discounts configured. */}
            <DiscountBadge discount={product.discount} />
            {product.isDownloadable ? (
              <span className="badge-soft">
                <IconDownload size={16} />
                {t('instantDownload')}
              </span>
            ) : (
              <StockBadge inventory={inventory} />
            )}
          </div>

          {/* Variant Selector */}
          {/* A KIT is bought as ONE line, but the shopper needs to see what is
              in the box before deciding. These rows are display only — never add
              them to the cart individually; the kit reserves its components on
              its own. */}
          {product.type === 'KIT' && product.kitComponents?.length ? (
            <div className="mb-6">
              <h2 className="mb-3 text-sm font-medium">{t('whatsInTheBox')}</h2>
              <ul className="divide-y rounded-lg border">
                {product.kitComponents.map((c) => (
                  <li
                    key={`${c.productId}-${c.variantId ?? ''}`}
                    className="flex items-center gap-3 p-3"
                  >
                    {c.image ? (
                      <img
                        src={c.image}
                        alt={c.name}
                        className="h-10 w-10 shrink-0 rounded border object-cover"
                      />
                    ) : (
                      <span className="relative block h-10 w-10 shrink-0 overflow-hidden rounded border">
                        <NoPhotoTile name={c.name} size="sm" />
                      </span>
                    )}
                    <span className="flex-1 text-sm">{c.name}</span>
                    <span className="text-muted-foreground text-sm">x{c.quantity}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {product.type === 'VARIABLE' && product.variants && product.variants.length > 0 && (
            <VariantSelector
              product={product}
              selectedVariant={selectedVariant}
              onVariantChange={setSelectedVariant}
              className="mt-6"
            />
          )}

          {/* Customization Fields (buyer input) */}
          {customizationFields.length > 0 && (
            <CustomizationFields
              fields={customizationFields}
              values={customizationValues}
              onChange={setCustomizationValues}
              errors={customizationErrors}
            />
          )}

          {/* Modifier groups (gift wrap, engraving options, …) */}
          {modifierGroups.length > 0 && (
            <div className="mt-6 space-y-5">
              {modifierGroups.map((group) => (
                <ModifierGroupSelector
                  key={group.attachmentId ?? group.id}
                  group={group}
                  value={modifierSelections[group.id] ?? []}
                  onChange={(next) => setModifierSelection(group.id, next)}
                  disabled={addingToCart}
                />
              ))}
              {modifierError && (
                <p role="alert" className="text-destructive text-sm font-medium">
                  {modifierError}
                </p>
              )}
            </div>
          )}

          {/* Quantity + Add to Cart */}
          <div className="mt-7 flex flex-nowrap items-center gap-2 sm:flex-wrap sm:gap-3">
            <div
              className="flex h-12 shrink-0 items-center rounded-full border"
              role="group"
              aria-label={t('quantityLabel')}
            >
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                aria-label={t('decreaseQuantity')}
                className="text-foreground hover:bg-secondary flex h-full w-9 items-center justify-center rounded-s-full transition-colors disabled:opacity-40 sm:w-11"
                disabled={quantity <= 1}
              >
                <IconMinus size={16} />
              </button>
              <span aria-live="polite" className="min-w-7 text-center text-sm font-semibold sm:min-w-8">
                {quantity}
              </span>
              <button
                type="button"
                onClick={() => setQuantity((q) => q + 1)}
                aria-label={t('increaseQuantity')}
                className="text-foreground hover:bg-secondary flex h-full w-9 items-center justify-center rounded-e-full transition-colors sm:w-11"
              >
                <IconPlus size={16} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                flyToCart(firstVisible('[data-pdp-gallery]'));
                handleAddToCart();
              }}
              disabled={!canPurchase || addingToCart}
              className={cn(
                // `min-w-0 flex-1` + tighter padding below `sm`: quantity, this button and the
                // square wishlist heart must stay on ONE row down to 320px (the text may wrap
                // to two lines inside the fixed height rather than push the heart down).
                'btn-gold btn-lg min-w-0 flex-1 whitespace-normal px-3 text-sm leading-tight sm:min-w-64 sm:flex-none sm:whitespace-nowrap sm:px-8 sm:text-base',
                addedMessage && 'opacity-90'
              )}
            >
              <span className="hidden sm:inline-flex">
                {addedMessage ? <IconCheck size={20} /> : <IconBag size={20} />}
              </span>
              {addingToCart
                ? t('addingToCart')
                : addedMessage
                  ? t('addedToCart')
                  : !canPurchase
                    ? t('outOfStock')
                    : t('addToCart')}
            </button>

            {/* Save for later. Saves the PRODUCT (not the picked variant), like the heart on a card. */}
            <WishlistButton variant="square" productId={product.id} product={product} />
          </div>

          {/*
            Why the add was refused. Deliberately OUTSIDE the modifier block
            above: that block only renders when the product HAS modifier
            groups, so a refusal shown there would be invisible on almost
            every product and the shopper would just watch the button reset.
          */}
          {addToCartError && (
            <p role="alert" className="text-destructive mt-3 text-sm font-medium">
              {t(addToCartErrorMessageKey(addToCartError))}
            </p>
          )}

          {/*
            Sold out is not the end of the page. `canOfferStockAlert` is the whole
            gate — it also covers the merchant's switch and backorderable items,
            where an alert would tell someone to come back and do what they can
            already do. Pass the selected variant: without it a shopper who wanted
            the medium is mailed when the small returns.
          */}
          {canOfferStockAlert(inventory, stockAlertsEnabled) && (
            <div className="mt-6">
              <BackInStockForm productId={product.id} variantId={selectedVariant?.id} />
            </div>
          )}

          {/* Reassurance row */}
          <ul className="text-muted-foreground mt-6 space-y-2 border-t pt-5 text-sm">
            <li className="flex items-center gap-2.5">
              <span className="text-primary">
                <IconTruck size={20} />
              </span>
              {t('shippingNote')}
            </li>
            <li className="flex items-center gap-2.5">
              <span className="text-primary">
                <IconBadgeCheck size={20} />
              </span>
              {t('guaranteeNote')}
            </li>
          </ul>

          {/* Download after purchase note */}
          {product.isDownloadable && (
            <p className="text-muted-foreground mt-4 text-sm">{t('downloadAfterPurchase')}</p>
          )}

          {/* Description */}
          {description && (
            <section className="mt-8">
              <h2 className="mb-3 text-xl">{t('description')}</h2>
              {'html' in description ? (
                // Security: merchant-authored product description HTML,
                // sanitized via `sanitizeProductHtml` (isomorphic-dompurify,
                // allowlisted tags) before injecting.
                <div
                  className="prose-store"
                  dangerouslySetInnerHTML={{ __html: sanitizeProductHtml(description.html) }}
                />
              ) : (
                <p className="prose-store whitespace-pre-wrap">{description.text}</p>
              )}
            </section>
          )}

          {/* Metafields / Specifications */}
          {product.metafields && product.metafields.length > 0 && (
            <section className="mt-8">
              <h2 className="mb-3 text-xl">{t('specifications')}</h2>
              <table className="w-full overflow-hidden rounded-xl border text-sm">
                <tbody className="divide-y">
                  {product.metafields.map((field) => (
                    <tr key={field.id} className="odd:bg-secondary/50">
                      <th
                        scope="row"
                        className="text-muted-foreground w-1/3 px-4 py-3 text-start font-medium"
                      >
                        {field.definitionName}
                      </th>
                      <td className="px-4 py-3">
                        <MetafieldValue field={field} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </section>
      </div>

      {/* Manual cross-sells: the merchant's own list, under a NEUTRAL title. It is not
          "frequently bought together": that heading belongs to the automatic group below, and
          that automatic feature's switch must not hide a hand-picked list (`respectSwitch`). */}
      {recommendations?.crossSells && recommendations.crossSells.length > 0 && (
        <FrequentlyBoughtTogether
          items={recommendations.crossSells}
          currentProduct={product}
          title={t('recommendedForYou')}
          respectSwitch={false}
          className="mt-14"
        />
      )}

      {/* Upsells */}
      {recommendations?.upsells && recommendations.upsells.length > 0 && (
        <RecommendationSection
          title={t('upgradeYourChoice')}
          items={recommendations.upsells}
          className="mt-14"
        />
      )}

      {/* Related products */}
      {recommendations?.related && recommendations.related.length > 0 && (
        <RecommendationSection
          title={t('similarProducts')}
          items={recommendations.related}
          className="mt-14"
        />
      )}

      {/* Automatic suggestions from real purchase history: ONE group, its own section AFTER the
          manual ones, never merged into them. `kind` picks the heading: "bought_together" is
          "Frequently bought together", "similar" is "Products you may like". */}
      {recommendations?.automatic &&
        recommendations.automatic.items.length > 0 &&
        (recommendations.automatic.kind === 'bought_together' ? (
          <FrequentlyBoughtTogether
            items={recommendations.automatic.items}
            currentProduct={product}
            title={t('frequentlyBoughtTogether')}
            className="mt-14"
          />
        ) : (
          <RecommendationSection
            title={t('productsYouMayLike')}
            items={recommendations.automatic.items}
            className="mt-14"
          />
        ))}

      {/* "Customers also bought": what customers who bought this product went on to buy in a
          SEPARATE order. A different claim from "Frequently bought together" (one order), so it
          is its own section after the automatic group, never merged into it. The server sends it
          only when the store has enough repeat customers and the merchant left it on, and never
          falls back to similar products: render nothing when it is absent. */}
      {customersAlsoBoughtOf(recommendations) &&
        customersAlsoBoughtOf(recommendations)!.items.length > 0 && (
          <RecommendationSection
            title={t('customersAlsoBought')}
            items={customersAlsoBoughtOf(recommendations)!.items}
            className="mt-14"
          />
        )}
    </article>
  );
}
