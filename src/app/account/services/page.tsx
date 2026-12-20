'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Wrench } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { formatNaira } from '@/lib/format';
import {
  getPricingTypeLabel,
  getServiceCategoryLabel,
  SERVICE_CATEGORIES,
  SERVICE_PRICING_TYPES,
  type ServiceCategorySlug,
  type ServicePricingType,
} from '@/lib/jobs-services';
import { NIGERIA_LOCATIONS } from '@/lib/nigeria';
import type { ServiceOffering } from '@/lib/types';

export default function AccountServicesPage() {
  const { user, loading: authLoading } = useAuth();
  const [services, setServices] = useState<ServiceOffering[]>([]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ServiceCategorySlug>('solar_inverter');
  const [pricingType, setPricingType] = useState<ServicePricingType>('starting_from');
  const [priceNgn, setPriceNgn] = useState('35000');
  const [workMode, setWorkMode] = useState<'on_site' | 'remote' | 'both'>('on_site');
  const [stateName, setStateName] = useState('Lagos');
  const [city, setCity] = useState('Ikeja');
  const [isEmergency, setIsEmergency] = useState(false);
  const [description, setDescription] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadServices = useCallback(async () => {
    const res = await fetch('/api/services?mine=1', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      setServices(data.services ?? []);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && user) loadServices();
  }, [authLoading, loadServices, user]);

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    const res = await fetch('/api/services', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        category,
        pricingType,
        priceNgn: pricingType === 'request_quote' ? null : Number(priceNgn) || 0,
        workMode,
        state: stateName,
        city,
        isEmergency,
        description,
        status: 'active',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not publish service offering.');
      return;
    }
    setTitle('');
    setDescription('');
    setNotice('Service offering published cleanly.');
    await loadServices();
  }

  if (!authLoading && !user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-surface-border bg-white p-6 text-center shadow-card">
        <p className="font-display text-lg font-bold text-ink">Sign in to Offer a Service</p>
        <Link
          href="/account?next=/account/services"
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-bold text-white"
        >
          Sign In
        </Link>
      </div>
    );
  }

  const cities = NIGERIA_LOCATIONS.find((s) => s.state === stateName)?.cities ?? ['Ikeja'];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
            <Wrench className="h-3.5 w-3.5" />
            Service Offerings
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold text-ink">
            Offer Services on Marketly (Rundjob)
          </h1>
        </div>
        <Link
          href="/account/provider"
          className="inline-flex h-9 items-center rounded-xl border border-surface-border bg-white px-4 text-xs font-bold text-brand-700"
        >
          Edit Provider Profile →
        </Link>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          {error}{' '}
          {error.includes('provider profile') && (
            <Link href="/account/provider" className="underline">
              Set up Provider Profile first →
            </Link>
          )}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs font-semibold text-brand-800">
          {notice}
        </div>
      )}

      <form onSubmit={handlePublish} className="space-y-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">Create New Service Offering</h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <input
            type="text"
            required
            minLength={5}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Service Title (e.g. Split AC Full Chemical Servicing)"
            className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm sm:col-span-2"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ServiceCategorySlug)}
            className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
          >
            {SERVICE_CATEGORIES.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            value={pricingType}
            onChange={(e) => setPricingType(e.target.value as ServicePricingType)}
            className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
          >
            {SERVICE_PRICING_TYPES.map((pt) => (
              <option key={pt.value} value={pt.value}>
                {pt.label}
              </option>
            ))}
          </select>
          {pricingType !== 'request_quote' && (
            <input
              type="number"
              required
              min={500}
              value={priceNgn}
              onChange={(e) => setPriceNgn(e.target.value)}
              placeholder="Price in ₦"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          )}
          <select
            value={workMode}
            onChange={(e) => setWorkMode(e.target.value as 'on_site' | 'remote' | 'both')}
            className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
          >
            <option value="on_site">On-site</option>
            <option value="remote">Remote</option>
            <option value="both">Both</option>
          </select>
          <select
            value={stateName}
            onChange={(e) => {
              setStateName(e.target.value);
              setCity(NIGERIA_LOCATIONS.find((s) => s.state === e.target.value)?.cities[0] ?? 'City');
            }}
            className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
          >
            {NIGERIA_LOCATIONS.map((s) => (
              <option key={s.state} value={s.state}>
                {s.state}
              </option>
            ))}
          </select>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
          >
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <textarea
          rows={3}
          required
          minLength={20}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Explain scope, inspection check, warranty, and excluded consumables..."
          className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm"
        />

        <label className="flex items-center gap-2 text-xs font-semibold text-ink">
          <input
            type="checkbox"
            checked={isEmergency}
            onChange={(e) => setIsEmergency(e.target.checked)}
          />
          Same-day / Emergency call-out supported
        </label>

        <button
          type="submit"
          className="inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-bold text-white"
        >
          Publish Service
        </button>
      </form>

      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">
          Your Service Offerings ({services.length})
        </h2>
        {services.length === 0 ? (
          <p className="text-xs text-ink-muted">You have not published any service offerings yet.</p>
        ) : (
          <div className="space-y-2.5">
            {services.map((sv) => (
              <div
                key={sv.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface p-4 text-xs"
              >
                <div>
                  <Link href={`/services/${sv.id}`} className="font-bold text-ink hover:underline">
                    {sv.title}
                  </Link>
                  <p className="text-ink-muted">
                    {getServiceCategoryLabel(sv.category)} •{' '}
                    {sv.pricingType === 'request_quote'
                      ? 'Request a Quote'
                      : `${getPricingTypeLabel(sv.pricingType)} ${formatNaira(sv.priceNgn || 0)}`}
                  </p>
                </div>
                <span className="rounded-full bg-brand-50 px-2.5 py-0.5 font-bold uppercase text-brand-800">
                  {sv.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
