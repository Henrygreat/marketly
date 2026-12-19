'use client';

import { useMemo, useState } from 'react';
import { CATEGORIES } from '@/lib/categories';
import type { CategorySlug, ListingStatus, ListingWithSeller } from '@/lib/types';
import { ListingCard } from './ListingCard';

export function StorefrontClient({ listings }: { listings: ListingWithSeller[] }) {
  const [category, setCategory] = useState<CategorySlug | ''>('');
  const [statusFilter, setStatusFilter] = useState<ListingStatus | 'all'>('all');

  const presentCategories = useMemo(() => {
    const slugs = new Set(listings.map((l) => l.category));
    return CATEGORIES.filter((c) => slugs.has(c.slug));
  }, [listings]);

  const filtered = useMemo(() => {
    return listings.filter((item) => {
      if (category && item.category !== category) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      return true;
    });
  }, [listings, category, statusFilter]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold text-ink">
          Storefront Inventory ({filtered.length})
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter storefront by category"
            value={category}
            onChange={(e) => setCategory(e.target.value as CategorySlug | '')}
            className="h-9 rounded-xl border border-surface-border bg-white px-3 text-xs font-semibold text-ink"
          >
            <option value="">All Categories</option>
            {presentCategories.map((cat) => (
              <option key={cat.slug} value={cat.slug}>
                {cat.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter storefront by availability"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ListingStatus | 'all')}
            className="h-9 rounded-xl border border-surface-border bg-white px-3 text-xs font-semibold text-ink"
          >
            <option value="all">All Statuses</option>
            <option value="active">Available</option>
            <option value="reserved">Reserved</option>
            <option value="sold">Sold</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center text-sm text-ink-muted">
          No items match your selected storefront filters.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 sm:gap-4">
          {filtered.map((item) => (
            <ListingCard key={item.id} listing={item} />
          ))}
        </div>
      )}
    </section>
  );
}
