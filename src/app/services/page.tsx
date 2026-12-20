'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Briefcase, MapPin, Search, ShieldCheck, Wrench, Zap } from 'lucide-react';
import { formatNaira } from '@/lib/format';
import {
  getPricingTypeLabel,
  getServiceCategoryLabel,
  SERVICE_CATEGORIES,
  SERVICE_PRICING_TYPES,
} from '@/lib/jobs-services';
import { NIGERIA_LOCATIONS } from '@/lib/nigeria';
import type { ServiceOffering } from '@/lib/types';

export default function ServicesBrowsePage() {
  const [services, setServices] = useState<ServiceOffering[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [workMode, setWorkMode] = useState('');
  const [pricingType, setPricingType] = useState('');
  const [emergencyOnly, setEmergencyOnly] = useState(false);

  const loadServices = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (category) qs.set('category', category);
      if (stateFilter) qs.set('state', stateFilter);
      if (workMode) qs.set('workMode', workMode);
      if (pricingType) qs.set('pricingType', pricingType);
      if (emergencyOnly) qs.set('emergencyOnly', '1');
      const res = await fetch(`/api/services?${qs.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setServices(data.services ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [category, emergencyOnly, pricingType, q, stateFilter, workMode]);

  useEffect(() => {
    loadServices();
  }, [loadServices]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-gradient-to-br from-brand-700 to-brand-900 p-6 text-white shadow-card">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold">
            <Wrench className="h-3.5 w-3.5" />
            Marketly Jobs &amp; Services • Powered by Rundjob
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold sm:text-3xl">
            Find Trusted Artisans, Technicians &amp; Skilled Professionals
          </h1>
          <p className="mt-1 text-sm text-white/85">
            Compare verified Nigerian professionals across 21 trade, digital, and home-service categories.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/post-job"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent-500 px-4 text-xs font-bold text-white shadow-sm hover:bg-accent-600"
          >
            <Briefcase className="h-4 w-4" />
            Post a Job
          </Link>
          <Link
            href="/account/services"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-xs font-bold text-brand-900 hover:bg-surface-muted"
          >
            Offer a Service
          </Link>
          <Link
            href="/jobs"
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 text-xs font-semibold text-white hover:bg-white/20"
          >
            Browse Open Jobs
          </Link>
        </div>
      </div>

      {/* Category Chips */}
      <div className="flex gap-2 overflow-x-auto pb-1 lg:flex-wrap lg:justify-center lg:overflow-visible">
        <button
          type="button"
          onClick={() => setCategory('')}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
            category === ''
              ? 'bg-brand-600 text-white'
              : 'border border-surface-border bg-white text-ink-muted hover:text-ink'
          }`}
        >
          All Services
        </button>
        {SERVICE_CATEGORIES.map((cat) => (
          <button
            key={cat.slug}
            type="button"
            onClick={() => setCategory(cat.slug)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              category === cat.slug
                ? 'bg-brand-600 text-white'
                : 'border border-surface-border bg-white text-ink-muted hover:text-ink'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-3xl border border-surface-border bg-white p-4 shadow-card sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-subtle" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Solar, AC repair, tailor..."
            className="h-10 w-full rounded-xl border border-surface-border bg-surface pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
        >
          <option value="">All Nigerian States</option>
          {NIGERIA_LOCATIONS.map((st) => (
            <option key={st.state} value={st.state}>
              {st.state}
            </option>
          ))}
        </select>
        <select
          value={workMode}
          onChange={(e) => setWorkMode(e.target.value)}
          className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
        >
          <option value="">On-site or Remote</option>
          <option value="on_site">On-site Only</option>
          <option value="remote">Remote Only</option>
          <option value="both">Both</option>
        </select>
        <select
          value={pricingType}
          onChange={(e) => setPricingType(e.target.value)}
          className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
        >
          <option value="">All Pricing Models</option>
          {SERVICE_PRICING_TYPES.map((pt) => (
            <option key={pt.value} value={pt.value}>
              {pt.label}
            </option>
          ))}
        </select>
        <label className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-surface-border bg-surface px-3 text-xs font-semibold text-ink">
          <input
            type="checkbox"
            checked={emergencyOnly}
            onChange={(e) => setEmergencyOnly(e.target.checked)}
          />
          <Zap className="h-3.5 w-3.5 text-accent-600" />
          Emergency Available
        </label>
      </div>

      {/* Results */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-52 animate-pulse rounded-3xl bg-white" />
          ))}
        </div>
      ) : services.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center">
          <p className="font-display text-lg font-bold text-ink">No matching services yet</p>
          <p className="mt-1 text-sm text-ink-muted">
            Post a job so qualified professionals can send you tailored quotes, or publish your own service.
          </p>
          <div className="mt-4 flex justify-center gap-3">
            <Link
              href="/post-job"
              className="inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-bold text-white"
            >
              Post a Job
            </Link>
            <Link
              href="/account/provider"
              className="inline-flex h-10 items-center rounded-xl border border-surface-border bg-white px-5 text-xs font-bold text-ink"
            >
              Become a Provider
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {services.map((sv) => (
            <Link
              key={sv.id}
              href={`/services/${sv.id}`}
              className="flex flex-col justify-between rounded-3xl border border-surface-border bg-white p-5 shadow-card transition hover:border-brand-300"
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-bold text-brand-800">
                    {getServiceCategoryLabel(sv.category)}
                  </span>
                  {sv.isEmergency && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-accent-50 px-2 py-0.5 text-[10px] font-bold text-accent-700">
                      <Zap className="h-3 w-3" />
                      Emergency
                    </span>
                  )}
                </div>
                <h2 className="font-display text-lg font-bold text-ink">{sv.title}</h2>
                <p className="line-clamp-2 text-xs text-ink-muted">{sv.description}</p>
              </div>

              <div className="mt-4 space-y-2 border-t border-surface-border pt-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-brand-700">
                    {sv.pricingType === 'request_quote'
                      ? 'Request a Quote'
                      : `${getPricingTypeLabel(sv.pricingType)}: ${formatNaira(sv.priceNgn || 0)}`}
                  </span>
                  <span className="inline-flex items-center gap-1 text-ink-muted">
                    <MapPin className="h-3.5 w-3.5" />
                    {sv.city}, {sv.state}
                  </span>
                </div>
                {sv.provider && (
                  <div className="flex items-center justify-between text-ink-muted">
                    <span className="font-semibold text-ink">
                      {sv.provider.user?.fullName || sv.provider.headline}
                    </span>
                    {sv.provider.user?.verifiedProvider && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        <ShieldCheck className="h-3 w-3" />
                        Verified Provider
                      </span>
                    )}
                  </div>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
