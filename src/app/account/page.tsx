'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Heart } from 'lucide-react';
import { Link, useRouter } from '@/core/lib/navigation';
import type { CustomerProfile, Order } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import { useAuth } from '@/core/providers/store-provider';
import { LoadingSpinner } from '@/ui/shared/loading-spinner';
import { ProfileSection } from '@/components/account/profile-section';
import { AddressBook } from '@/components/account/address-book';
import { OrderHistory } from '@/components/account/order-history';
import { ReturnsList } from '@/components/account/returns-list';
import { LoyaltyPanel } from '@/components/account/loyalty-panel';
import { SavedPaymentMethods } from '@/components/account/saved-payment-methods';
import { useTranslations } from '@/core/lib/translations';
import { useWishlist } from '@/core/hooks/use-wishlist';

/** Orders fetched per page. The API caps `limit` at 100. */
const ORDERS_PAGE_SIZE = 20;

export default function AccountPage() {
  const router = useRouter();
  const { isLoggedIn, authLoading, logout } = useAuth();
  const t = useTranslations('account');
  const tc = useTranslations('common');
  const tw = useTranslations('wishlist');
  const { status: wishlistStatus, count: wishlistCount } = useWishlist();
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  // Order history is paginated: `getMyOrders` answers the standard
  // { data, meta: { page, limit, total, totalPages } } envelope. Without the
  // page cursor below, order 21 is unreachable forever.
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersTotalPages, setOrdersTotalPages] = useState(1);
  const [ordersLoadingMore, setOrdersLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Bumped whenever a return is opened or cancelled, so the order cards re-check what can still be
  // returned and the "My returns" list reloads.
  const [returnsVersion, setReturnsVersion] = useState(0);
  const onReturnsChanged = useCallback(() => setReturnsVersion((v) => v + 1), []);

  /** Fetch one page of orders. `append` distinguishes load-more from a reload. */
  const loadOrders = useCallback(async (page: number, append: boolean) => {
    if (append) setOrdersLoadingMore(true);
    try {
      const result = await getClient().getMyOrders({ page, limit: ORDERS_PAGE_SIZE });
      setOrders((prev) => (append ? [...prev, ...result.data] : result.data));
      setOrdersPage(result.meta.page);
      setOrdersTotalPages(result.meta.totalPages);
    } catch {
      // A failed page must not blank the pages already on screen.
    } finally {
      if (append) setOrdersLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;

    if (!isLoggedIn) {
      router.push('/login');
      return;
    }

    async function loadAccountData() {
      try {
        const client = getClient();
        const [profileResult, ordersResult] = await Promise.allSettled([
          client.getMyProfile(),
          client.getMyOrders({ page: 1, limit: ORDERS_PAGE_SIZE }),
        ]);

        if (profileResult.status === 'fulfilled') {
          setProfile(profileResult.value);
        } else {
          setError('Failed to load profile.');
        }

        if (ordersResult.status === 'fulfilled') {
          setOrders(ordersResult.value.data);
          setOrdersPage(ordersResult.value.meta.page);
          setOrdersTotalPages(ordersResult.value.meta.totalPages);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load account data.';
        setError(message);
      } finally {
        setLoading(false);
      }
    }

    loadAccountData();
  }, [isLoggedIn, authLoading, router]);

  if (authLoading || !isLoggedIn) {
    return null;
  }

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (error && !profile) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6 lg:px-8">
        <h1 className="text-foreground text-2xl font-bold">{tc('error')}</h1>
        <p className="text-muted-foreground mt-2">{error}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="bg-primary text-primary-foreground mt-6 inline-flex items-center rounded px-6 py-3 font-medium transition-opacity hover:opacity-90"
        >
          {tc('tryAgain')}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-foreground text-2xl font-bold">{t('myAccount')}</h1>
        <button
          type="button"
          onClick={logout}
          className="text-muted-foreground hover:text-foreground text-sm transition-colors"
        >
          {t('signOut')}
        </button>
      </div>

      {/* Profile Section */}
      {profile && (
        <ProfileSection profile={profile} onProfileUpdate={setProfile} className="mb-6" />
      )}

      {/* Address Book */}
      {profile && (
        <AddressBook
          addresses={profile.addresses ?? []}
          onUpdate={(updated) => setProfile((p) => (p ? { ...p, addresses: updated } : p))}
          className="mb-8"
        />
      )}

      {/* Saved items. A plain link row: the list itself lives on /wishlist. The count is only
          shown once the list has really loaded, so a failed load never reads as "0 saved". */}
      <Link
        href="/wishlist"
        className="border-border hover:bg-muted/50 mb-8 flex items-center justify-between gap-3 rounded-lg border p-4 transition-colors"
      >
        <span className="flex min-w-0 items-center gap-3">
          <Heart className="text-muted-foreground h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            <span className="text-foreground block text-sm font-medium">
              {tw('accountLink')}
              {wishlistStatus === 'ready' && wishlistCount > 0 ? ` (${wishlistCount})` : ''}
            </span>
            <span className="text-muted-foreground block text-xs">{tw('accountLinkHint')}</span>
          </span>
        </span>
        <ChevronRight className="text-muted-foreground h-4 w-4 shrink-0 rtl:rotate-180" aria-hidden="true" />
      </Link>

      {/* Saved cards. Renders nothing at all until the customer has vaulted
          one by checking out with saveCard, which is the normal case, so it
          is mounted unconditionally and hides itself. Read-only on purpose:
          the only storefront call that CHARGES a vaulted card is
          subscribeToMembership, so there is no "pay with this card" action to
          offer here. */}
      <SavedPaymentMethods className="mb-8" />

      {/* Rewards. Renders nothing at all when the store has no loyalty
          programme, which is the normal case until the merchant turns one on —
          so it is mounted unconditionally and hides itself. */}
      <LoyaltyPanel className="mb-8" />

      {/* Order History */}
      <div>
        <h2 className="text-foreground mb-4 text-lg font-semibold">{t('orderHistory')}</h2>
        <OrderHistory
          orders={orders}
          hasMore={ordersPage < ordersTotalPages}
          loadingMore={ordersLoadingMore}
          onLoadMore={() => loadOrders(ordersPage + 1, true)}
          returns={{ version: returnsVersion, onChanged: onReturnsChanged }}
        />
      </div>

      {/* Renders nothing until the customer has opened a return, so it is mounted
          unconditionally and hides itself. */}
      <ReturnsList className="mt-8" version={returnsVersion} onChanged={onReturnsChanged} />
    </div>
  );
}
