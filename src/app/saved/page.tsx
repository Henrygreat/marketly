'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, Bookmark, CheckCheck, Trash2 } from 'lucide-react';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import type { ListingWithSeller, MarketAlert, SavedSearch } from '@/lib/types';
import { useAuth } from '@/components/AuthProvider';
import { ListingCard } from '@/components/ListingCard';

export default function SavedPage() {
  const { user, loading: authLoading, refreshSession } = useAuth();
  const [savedListings, setSavedListings] = useState<ListingWithSeller[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [alerts, setAlerts] = useState<MarketAlert[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await fetch('/api/saved', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setSavedListings(data.savedListings ?? []);
        setSavedSearches(data.savedSearches ?? []);
        setAlerts(data.alerts ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    loadData();
  }, [user, authLoading, loadData]);

  async function handleMarkAllRead() {
    await fetch('/api/saved', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alertId: 'all' }),
    });
    await loadData();
    await refreshSession();
  }

  async function handleDeleteSavedSearch(id: string) {
    await fetch(`/api/saved?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadData();
  }

  if (!authLoading && !user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-surface-border bg-white p-6 text-center shadow-card">
        <Bookmark className="mx-auto h-10 w-10 text-brand-600" />
        <h1 className="mt-3 font-display text-2xl font-bold text-ink">Saved Items &amp; Alerts</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Sign in to save favourite listings, set saved search alerts, and receive price-drop
          notifications.
        </p>
        <Link
          href="/account"
          className="mt-5 inline-flex h-11 items-center rounded-xl bg-brand-600 px-6 text-sm font-semibold text-white"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">
          Saved Items &amp; Alerts
        </h1>
        <p className="text-sm text-ink-muted">
          Price drops on saved items and instant alerts for your saved searches.
        </p>
      </div>

      {/* Alerts Section */}
      <section className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <Bell className="h-5 w-5 text-accent-500" />
            Notifications ({alerts.filter((a) => !a.isRead).length} unread)
          </h2>
          {alerts.some((a) => !a.isRead) && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1 rounded-xl bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </button>
          )}
        </div>

        <div className="mt-4 space-y-2.5">
          {loading ? (
            <div className="h-16 animate-pulse rounded-2xl bg-surface-muted" />
          ) : alerts.length === 0 ? (
            <p className="rounded-2xl bg-surface p-4 text-center text-xs text-ink-muted">
              No alerts yet. Save an item or save a search on Browse to get notified!
            </p>
          ) : (
            alerts.map((alert) => (
              <div
                key={alert.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5 ${
                  alert.isRead
                    ? 'border-surface-border bg-surface/50'
                    : 'border-brand-200 bg-brand-50/60'
                }`}
              >
                <div>
                  <p className="text-sm font-bold text-ink">{alert.title}</p>
                  <p className="text-xs text-ink-muted">{alert.body}</p>
                  <span className="text-[11px] text-ink-subtle">
                    {formatRelativeTime(alert.createdAt)}
                  </span>
                </div>
                {alert.listingId && (
                  <Link
                    href={`/listings/${alert.listingId}`}
                    className="rounded-xl bg-brand-600 px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    View Item
                  </Link>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Saved Searches */}
      <section className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">Saved Search Alerts</h2>
        <div className="mt-3 space-y-2.5">
          {savedSearches.length === 0 ? (
            <p className="rounded-2xl bg-surface p-4 text-center text-xs text-ink-muted">
              No saved searches yet. Click &ldquo;Save search alert&rdquo; on the Browse page.
            </p>
          ) : (
            savedSearches.map((ss) => (
              <div
                key={ss.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface p-3.5"
              >
                <div>
                  <p className="text-sm font-bold text-ink">{ss.name}</p>
                  <p className="text-xs text-ink-muted">
                    {[
                      ss.query && `"${ss.query}"`,
                      ss.category && ss.category,
                      ss.state && `${ss.city ? `${ss.city}, ` : ''}${ss.state}`,
                      ss.maxPrice && `Max ${formatNaira(ss.maxPrice)}`,
                    ]
                      .filter(Boolean)
                      .join(' • ') || 'All active listings'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteSavedSearch(ss.id)}
                  aria-label="Delete saved search"
                  className="inline-flex items-center gap-1 rounded-xl border border-surface-border bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Saved Listings */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold text-ink">
          Saved Listings ({savedListings.length})
        </h2>
        {savedListings.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-surface-border bg-white p-8 text-center">
            <p className="text-sm text-ink-muted">You haven&apos;t saved any listings yet.</p>
            <Link
              href="/"
              className="mt-3 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-semibold text-white"
            >
              Browse Marketplace
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 sm:gap-4">
            {savedListings.map((item) => (
              <ListingCard key={item.id} listing={item} onSaveChanged={() => loadData()} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
