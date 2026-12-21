'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellPlus,
  Filter,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import Link from 'next/link';
import type { AdCampaign, BoostRequest } from '@/lib/advertising';
import { CATEGORIES, CATEGORY_MAP, CONDITION_LABELS } from '@/lib/categories';
import { ALL_STATES, getCitiesForState } from '@/lib/nigeria';
import type { CategorySlug, ListingCondition, ListingWithSeller } from '@/lib/types';
import { SponsorBannerSlot, VideoSponsorSlot } from './AdPlacementWidgets';
import { useAuth } from './AuthProvider';
import { CategoryIcon } from './CategoryIcon';
import { ListingCard } from './ListingCard';

interface PlacementsResponse {
  banners: {
    homepage_sponsor_banner: AdCampaign[];
    category_sponsor_banner: AdCampaign[];
  };
  videoSponsor: AdCampaign | null;
  boosts: {
    featuredListingBoosts: BoostRequest[];
    searchListingBoosts: BoostRequest[];
  };
}

export function BrowseMarketplace({
  initialListings,
}: {
  initialListings: ListingWithSeller[];
}) {
  const { user } = useAuth();
  const [listings, setListings] = useState<ListingWithSeller[]>(initialListings);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategorySlug | ''>('');
  const [stateFilter, setStateFilter] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [condition, setCondition] = useState<ListingCondition | ''>('');
  const [postedWithin, setPostedWithin] = useState<'any' | '24h' | '7d' | '30d'>('any');
  const [sort, setSort] = useState<'newest' | 'price_asc' | 'price_desc'>('newest');
  const [attrFilters, setAttrFilters] = useState<Record<string, string>>({});
  const [showFilters, setShowFilters] = useState(false);

  const [savingSearch, setSavingSearch] = useState(false);
  const [saveSearchNotice, setSaveSearchNotice] = useState<string | null>(null);
  const [adData, setAdData] = useState<PlacementsResponse | null>(null);

  useEffect(() => {
    const surface = category ? 'category' : 'homepage';
    const qs = new URLSearchParams({ surface });
    if (category) qs.set('category', category);
    if (stateFilter) qs.set('state', stateFilter);
    if (query.trim()) qs.set('q', query.trim());
    if (listings.length > 0) {
      qs.set('candidateIds', listings.map((l) => l.id).join(','));
    }
    fetch(`/api/advertising/placements?${qs.toString()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (d) setAdData(d);
      })
      .catch(() => {});
  }, [category, stateFilter, query, listings]);

  const listingMap = useMemo(() => new Map(listings.map((l) => [l.id, l])), [listings]);
  const featuredCards = useMemo(() => {
    const out: Array<{ listing: ListingWithSeller; boostId: string }> = [];
    for (const b of adData?.boosts?.featuredListingBoosts ?? []) {
      const item = listingMap.get(b.targetId);
      if (item) out.push({ listing: item, boostId: b.id });
    }
    return out;
  }, [adData, listingMap]);

  const featuredIds = useMemo(() => new Set(featuredCards.map((c) => c.listing.id)), [featuredCards]);
  const searchBoostMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of adData?.boosts?.searchListingBoosts ?? []) {
      if (!featuredIds.has(b.targetId)) map.set(b.targetId, b.id);
    }
    return map;
  }, [adData, featuredIds]);

  const deduplicatedListings = useMemo(() => {
    const nonDup = listings.filter((l) => !featuredIds.has(l.id));
    const boosted = nonDup.filter((l) => searchBoostMap.has(l.id));
    const rest = nonDup.filter((l) => !searchBoostMap.has(l.id));
    return [...boosted, ...rest];
  }, [listings, featuredIds, searchBoostMap]);

  const availableCities = useMemo(
    () => (stateFilter ? getCitiesForState(stateFilter) : []),
    [stateFilter]
  );

  const categoryFilterFields = useMemo(() => {
    if (!category) return [];
    return CATEGORY_MAP[category].fields.filter((f) => f.filterable);
  }, [category]);

  const fetchListings = useCallback(
    async (overrides?: {
      q?: string;
      cat?: CategorySlug | '';
      st?: string;
      ct?: string;
      minP?: string;
      maxP?: string;
      cond?: ListingCondition | '';
      posted?: 'any' | '24h' | '7d' | '30d';
      srt?: 'newest' | 'price_asc' | 'price_desc';
      attrs?: Record<string, string>;
    }) => {
      setLoading(true);
      setError(null);
      try {
        const sp = new URLSearchParams();
        const qVal = overrides?.q ?? query;
        const catVal = overrides?.cat ?? category;
        const stVal = overrides?.st ?? stateFilter;
        const ctVal = overrides?.ct ?? cityFilter;
        const minVal = overrides?.minP ?? minPrice;
        const maxVal = overrides?.maxP ?? maxPrice;
        const condVal = overrides?.cond ?? condition;
        const postedVal = overrides?.posted ?? postedWithin;
        const sortVal = overrides?.srt ?? sort;
        const attrsVal = overrides?.attrs ?? attrFilters;

        if (qVal.trim()) sp.set('q', qVal.trim());
        if (catVal) sp.set('category', catVal);
        if (stVal) sp.set('state', stVal);
        if (ctVal) sp.set('city', ctVal);
        if (minVal) sp.set('minPrice', minVal);
        if (maxVal) sp.set('maxPrice', maxVal);
        if (condVal) sp.set('condition', condVal);
        if (postedVal && postedVal !== 'any') sp.set('postedWithin', postedVal);
        if (sortVal) sp.set('sort', sortVal);
        Object.entries(attrsVal).forEach(([k, v]) => {
          if (v.trim()) sp.set(`attr_${k}`, v.trim());
        });

        const res = await fetch(`/api/listings?${sp.toString()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('Unable to load listings.');
        const data = await res.json();
        setListings(data.listings ?? []);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Something went wrong loading listings.');
      } finally {
        setLoading(false);
      }
    },
    [
      query,
      category,
      stateFilter,
      cityFilter,
      minPrice,
      maxPrice,
      condition,
      postedWithin,
      sort,
      attrFilters,
    ]
  );

  // Sync saved state when user logs in/out
  useEffect(() => {
    fetchListings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  function handleSelectCategory(nextCat: CategorySlug | '') {
    setCategory(nextCat);
    setAttrFilters({});
    fetchListings({ cat: nextCat, attrs: {} });
  }

  function handleClearAll() {
    setQuery('');
    setCategory('');
    setStateFilter('');
    setCityFilter('');
    setMinPrice('');
    setMaxPrice('');
    setCondition('');
    setPostedWithin('any');
    setSort('newest');
    setAttrFilters({});
    fetchListings({
      q: '',
      cat: '',
      st: '',
      ct: '',
      minP: '',
      maxP: '',
      cond: '',
      posted: 'any',
      srt: 'newest',
      attrs: {},
    });
  }

  async function handleSaveSearch() {
    if (!user) {
      window.location.href = '/account';
      return;
    }
    setSavingSearch(true);
    setSaveSearchNotice(null);
    try {
      const labelParts = [
        query.trim() || (category ? CATEGORY_MAP[category].shortLabel : 'All items'),
        cityFilter || stateFilter || 'All Nigeria',
        maxPrice ? `under ₦${Number(maxPrice).toLocaleString('en-NG')}` : '',
      ].filter(Boolean);

      const res = await fetch('/api/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: labelParts.join(' • ').slice(0, 75),
          query,
          category,
          state: stateFilter,
          city: cityFilter,
          minPrice: minPrice ? Number(minPrice) : null,
          maxPrice: maxPrice ? Number(maxPrice) : null,
          condition,
          attributes: attrFilters,
          notifyInApp: true,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Could not save search.');
      }
      setSaveSearchNotice('Search alert saved! Check Saved & Alerts for new matches.');
    } catch (e) {
      setSaveSearchNotice(e instanceof Error ? e.message : 'Failed to save search.');
    } finally {
      setSavingSearch(false);
    }
  }

  const activeFilterCount = [
    stateFilter,
    cityFilter,
    minPrice,
    maxPrice,
    condition,
    postedWithin !== 'any' ? postedWithin : '',
    ...Object.values(attrFilters),
  ].filter(Boolean).length;

  return (
    <div className="space-y-6">
      {/* Hero Search & Location Banner */}
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-brand-800 via-brand-700 to-brand-900 p-5 text-white shadow-elevated sm:p-8">
        <div className="max-w-3xl space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium text-brand-100">
            <Sparkles className="h-3.5 w-3.5 text-accent-200" />
            Verified local sellers across Nigeria • Prices in ₦
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-4xl">
            Find trusted deals near you, negotiate safely in chat.
          </h1>
          <p className="text-sm text-brand-100/90 sm:text-base">
            Browse phones, Tokunbo cars, electronics, flats, furniture, and local services without
            signing in.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchListings();
          }}
          className="mt-5 grid grid-cols-1 gap-2.5 rounded-2xl bg-white p-2.5 text-ink shadow-lg sm:grid-cols-12"
        >
          <div className="relative sm:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search iPhone, Corolla, 2-bed flat..."
              aria-label="Search listings"
              className="h-11 w-full rounded-xl border border-surface-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-subtle focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />
          </div>

          <div className="relative sm:col-span-3">
            <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-accent-500" />
            <select
              value={stateFilter}
              onChange={(e) => {
                const nextState = e.target.value;
                setStateFilter(nextState);
                setCityFilter('');
                fetchListings({ st: nextState, ct: '' });
              }}
              aria-label="Select Nigerian State"
              className="h-11 w-full appearance-none rounded-xl border border-surface-border bg-surface pl-9 pr-3 text-sm font-medium text-ink focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
            >
              <option value="">All Nigeria</option>
              {ALL_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <select
              value={cityFilter}
              disabled={!stateFilter}
              onChange={(e) => {
                const nextCity = e.target.value;
                setCityFilter(nextCity);
                fetchListings({ ct: nextCity });
              }}
              aria-label="Select City or Area"
              className="h-11 w-full truncate rounded-xl border border-surface-border bg-surface px-3 text-sm font-medium text-ink disabled:opacity-50 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
            >
              <option value="">{stateFilter ? 'All cities' : 'City / Area'}</option>
              {availableCities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            className="h-11 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white transition hover:bg-brand-700 sm:col-span-2"
          >
            Search
          </button>
        </form>
      </section>

      {/* Category Navigation */}
      <section aria-label="Categories">
        <div className="no-scrollbar flex flex-nowrap gap-2.5 overflow-x-auto pb-1 lg:flex-wrap lg:justify-center lg:overflow-x-visible lg:pb-0">
          <button
            type="button"
            onClick={() => handleSelectCategory('')}
            className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-2xl border px-4 py-2.5 text-sm font-semibold transition ${
              category === ''
                ? 'border-brand-600 bg-brand-600 text-white shadow-sm'
                : 'border-surface-border bg-white text-ink hover:border-brand-300 hover:bg-brand-50/40'
            }`}
          >
            All Categories
          </button>

          {CATEGORIES.map((cat) => {
            const active = category === cat.slug;
            return (
              <button
                key={cat.slug}
                type="button"
                onClick={() => handleSelectCategory(cat.slug)}
                className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-2xl border px-4 py-2.5 text-sm font-semibold transition ${
                  active
                    ? 'border-brand-600 bg-brand-600 text-white shadow-sm'
                    : 'border-surface-border bg-white text-ink hover:border-brand-300 hover:bg-brand-50/40'
                }`}
              >
                <CategoryIcon category={cat.slug} className="h-4 w-4" />
                <span>{cat.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Homepage Sponsor Banner OR Category Sponsor Banner (collapses when disabled/empty) */}
      {category ? (
        <SponsorBannerSlot
          campaign={adData?.banners?.category_sponsor_banner?.[0]}
          placementSlug="category_sponsor_banner"
        />
      ) : (
        <SponsorBannerSlot
          campaign={adData?.banners?.homepage_sponsor_banner?.[0]}
          placementSlug="homepage_sponsor_banner"
        />
      )}

      {/* Homepage Featured Listings Carousel */}
      {featuredCards.length > 0 && (
        <section className="space-y-3" aria-label="Featured Sponsored Listings">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-ink">
              Featured Listings
            </h2>
            <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] font-semibold text-ink-muted">
              Sponsored
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 sm:gap-4">
            {featuredCards.map((c) => (
              <ListingCard
                key={c.listing.id}
                listing={c.listing}
                boostId={c.boostId}
                placementSlug="homepage_featured_listings"
                forceSponsored
              />
            ))}
          </div>
        </section>
      )}

      {/* Filter Toolbar & Category-Specific Filters */}
      <section className="rounded-2xl border border-surface-border bg-white p-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className="inline-flex items-center gap-2 rounded-xl border border-surface-border bg-surface px-3.5 py-2 text-sm font-semibold text-ink hover:bg-surface-muted"
            >
              <SlidersHorizontal className="h-4 w-4 text-brand-600" />
              Filters
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-brand-600 px-2 py-0.5 text-xs text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleSaveSearch}
              disabled={savingSearch}
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-100"
            >
              <BellPlus className="h-4 w-4" />
              {savingSearch ? 'Saving...' : 'Save search alert'}
            </button>

            {(activeFilterCount > 0 || query || category) && (
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-ink-muted hover:bg-surface-muted hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="sort-select" className="text-xs font-medium text-ink-muted">
              Sort:
            </label>
            <select
              id="sort-select"
              value={sort}
              onChange={(e) => {
                const nextSort = e.target.value as 'newest' | 'price_asc' | 'price_desc';
                setSort(nextSort);
                fetchListings({ srt: nextSort });
              }}
              className="rounded-xl border border-surface-border bg-surface px-3 py-1.5 text-sm font-medium text-ink focus:border-brand-600 focus:outline-none"
            >
              <option value="newest">Newest &amp; Promoted</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </div>
        </div>

        {saveSearchNotice && (
          <p className="mt-2.5 rounded-xl bg-brand-50 px-3 py-2 text-xs font-medium text-brand-800">
            {saveSearchNotice}{' '}
            <Link href="/saved" className="underline">
              View Saved &amp; Alerts
            </Link>
          </p>
        )}

        {(showFilters || categoryFilterFields.length > 0) && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-surface-border pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink-muted">
                Min Price (₦)
              </label>
              <input
                type="number"
                min={0}
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                placeholder="e.g. 50000"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-ink-muted">
                Max Price (₦)
              </label>
              <input
                type="number"
                min={0}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="e.g. 1500000"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-ink-muted">Condition</label>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value as ListingCondition | '')}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              >
                <option value="">Any condition</option>
                {Object.entries(CONDITION_LABELS)
                  .filter(([k]) => k !== 'not_applicable')
                  .map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-ink-muted">Date Posted</label>
              <select
                value={postedWithin}
                onChange={(e) =>
                  setPostedWithin(e.target.value as 'any' | '24h' | '7d' | '30d')
                }
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              >
                <option value="any">Anytime</option>
                <option value="24h">Last 24 hours</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
              </select>
            </div>

            {/* Category-Specific Filters */}
            {categoryFilterFields.map((field) => (
              <div key={field.key}>
                <label className="mb-1 block text-xs font-semibold text-brand-700">
                  {field.label}
                  {field.filterType === 'max_number' ? ' (Max)' : ''}
                  {field.filterType === 'min_number' ? ' (Min)' : ''}
                </label>
                {field.type === 'select' && field.options ? (
                  <select
                    value={attrFilters[field.key] ?? ''}
                    onChange={(e) =>
                      setAttrFilters((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    className="h-10 w-full rounded-xl border border-brand-200 bg-brand-50/40 px-3 text-sm"
                  >
                    <option value="">Any {field.label.toLowerCase()}</option>
                    {field.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                        {field.unit ? ` ${field.unit}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={field.type === 'number' ? 'number' : 'text'}
                    value={attrFilters[field.key] ?? ''}
                    onChange={(e) =>
                      setAttrFilters((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    placeholder={field.placeholder || `Filter by ${field.label.toLowerCase()}`}
                    className="h-10 w-full rounded-xl border border-brand-200 bg-brand-50/40 px-3 text-sm"
                  />
                )}
              </div>
            ))}

            <div className="flex items-end sm:col-span-2 lg:col-span-4">
              <button
                type="button"
                onClick={() => fetchListings()}
                className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
              >
                <Filter className="h-4 w-4" />
                Apply Filters
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Results Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-ink">
          {category ? CATEGORY_MAP[category].label : 'Fresh Listings'}
          {stateFilter ? ` in ${cityFilter ? `${cityFilter}, ` : ''}${stateFilter}` : ''}
          <span className="ml-2 text-sm font-normal text-ink-muted">
            ({listings.length} {listings.length === 1 ? 'item' : 'items'})
          </span>
        </h2>

        <Link
          href="/requests"
          className="text-sm font-semibold text-brand-700 hover:underline"
        >
          Can&apos;t find it? Post a Buyer Request →
        </Link>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-semibold">{error}</p>
          <button
            type="button"
            onClick={() => fetchListings()}
            className="mt-2 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white"
          >
            Try again
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 sm:gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="overflow-hidden rounded-2xl border border-surface-border bg-white p-3"
            >
              <div className="aspect-[4/3] animate-pulse rounded-xl bg-surface-muted" />
              <div className="mt-3 h-5 w-1/2 animate-pulse rounded bg-surface-muted" />
              <div className="mt-2 h-4 w-4/5 animate-pulse rounded bg-surface-muted" />
              <div className="mt-2 h-3 w-2/3 animate-pulse rounded bg-surface-muted" />
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && listings.length === 0 && (
        <div className="rounded-3xl border border-dashed border-surface-border bg-white px-6 py-12 text-center">
          <p className="font-display text-xl font-semibold text-ink">No matching listings found</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-muted">
            Try widening your Nigerian state/city or price range, or save this search to get an
            alert as soon as a seller posts a match.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={handleClearAll}
              className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
            >
              Clear all filters
            </button>
            <Link
              href="/requests"
              className="rounded-xl border border-surface-border bg-surface px-4 py-2.5 text-sm font-semibold text-ink hover:bg-surface-muted"
            >
              Post &ldquo;I&apos;m looking for…&rdquo;
            </Link>
          </div>
        </div>
      )}

      {/* Listing Cards Grid + Tap-to-Play Video Sponsor below first group */}
      {!loading && deduplicatedListings.length > 0 && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 sm:gap-4">
            {deduplicatedListings.slice(0, 4).map((item) => (
              <ListingCard
                key={item.id}
                listing={item}
                boostId={searchBoostMap.get(item.id)}
                placementSlug="category_search_results"
              />
            ))}
          </div>

          <VideoSponsorSlot campaign={adData?.videoSponsor} />

          {deduplicatedListings.length > 4 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 sm:gap-4">
              {deduplicatedListings.slice(4).map((item) => (
                <ListingCard
                  key={item.id}
                  listing={item}
                  boostId={searchBoostMap.get(item.id)}
                  placementSlug="category_search_results"
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
