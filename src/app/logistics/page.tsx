'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Truck } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { NIGERIA_LOCATIONS } from '@/lib/nigeria';
import type { LogisticsPartner } from '@/lib/types';

export default function LogisticsHubPage() {
  const router = useRouter();
  const { user } = useAuth();

  const [partners, setPartners] = useState<LogisticsPartner[]>([]);
  const [pickupState, setPickupState] = useState('Lagos');
  const [pickupCity, setPickupCity] = useState('Ikeja');
  const [pickupArea, setPickupArea] = useState('');
  const [exactPickupAddress, setExactPickupAddress] = useState('');
  const [destinationState, setDestinationState] = useState('Abuja (FCT)');
  const [destinationCity, setDestinationCity] = useState('Wuse');
  const [destinationArea, setDestinationArea] = useState('');
  const [exactDestinationAddress, setExactDestinationAddress] = useState('');
  const [parcelCategory, setParcelCategory] = useState('Phones & Electronics');
  const [weightKg, setWeightKg] = useState('2.5');
  const [dimensionsCm, setDimensionsCm] = useState('30x20x15');
  const [declaredValueNgn, setDeclaredValueNgn] = useState('250000');
  const [urgency, setUrgency] = useState<'same_day' | 'scheduled' | 'standard' | 'express'>('standard');
  const [isFragile, setIsFragile] = useState(true);
  const [insuranceRequired, setInsuranceRequired] = useState(true);
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/logistics/partners?scope=public', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { partners: [] }))
      .then((data) => setPartners(data.partners ?? []));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      router.push('/account?next=/logistics');
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/logistics/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceType: 'STANDALONE',
          pickupState,
          pickupCity,
          pickupArea,
          exactPickupAddress,
          destinationState,
          destinationCity,
          destinationArea,
          exactDestinationAddress,
          parcelCategory,
          weightKg: Number(weightKg) || 1,
          dimensionsCm,
          declaredValueNgn: Number(declaredValueNgn) || 0,
          isFragileOrHighValue: isFragile,
          urgency,
          insuranceRequired,
          specialInstructions,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit delivery request.');
      setNotice('Delivery request posted. Exact addresses stay hidden until you appoint a partner.');
      router.push('/account/logistics');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setSubmitting(false);
    }
  }

  const pickupCities = NIGERIA_LOCATIONS.find((s) => s.state === pickupState)?.cities ?? ['Ikeja'];
  const destCities = NIGERIA_LOCATIONS.find((s) => s.state === destinationState)?.cities ?? ['Wuse'];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-gradient-to-br from-sky-700 to-brand-800 p-6 text-white shadow-card">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold">
            <Truck className="h-3.5 w-3.5" />
            Marketly Logistics Network
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold sm:text-3xl">
            Same-City, Interstate &amp; Heavy-Item Delivery Across Nigeria
          </h1>
          <p className="mt-1 text-sm text-white/85">
            Request itemised quotes from vetted Nigerian courier &amp; freight companies with OTP-verified pickup and delivery.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/account/logistics"
            className="inline-flex h-10 items-center rounded-xl bg-white px-4 text-xs font-bold text-brand-900"
          >
            Track Shipments &amp; Quotes
          </Link>
          <Link
            href="/logistics/partners"
            className="inline-flex h-10 items-center rounded-xl border border-white/30 bg-white/10 px-4 text-xs font-semibold text-white"
          >
            Register Logistics Company
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs font-semibold text-brand-800">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card lg:col-span-8"
        >
          <h2 className="font-display text-lg font-bold text-ink">Request a Delivery Quote</h2>
          <p className="text-xs text-ink-muted">
            Privacy notice: Only area names are visible to quoting partners. Exact street addresses unlock only for your appointed logistics partner.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Pickup State</label>
              <select
                value={pickupState}
                onChange={(e) => {
                  setPickupState(e.target.value);
                  setPickupCity(NIGERIA_LOCATIONS.find((s) => s.state === e.target.value)?.cities[0] ?? 'City');
                }}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              >
                {NIGERIA_LOCATIONS.map((s) => (
                  <option key={s.state} value={s.state}>
                    {s.state}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Pickup City</label>
              <select
                value={pickupCity}
                onChange={(e) => setPickupCity(e.target.value)}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              >
                {pickupCities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              required
              value={pickupArea}
              onChange={(e) => setPickupArea(e.target.value)}
              placeholder="Public pickup area (e.g. Computer Village)"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="text"
              required
              value={exactPickupAddress}
              onChange={(e) => setExactPickupAddress(e.target.value)}
              placeholder="Exact pickup address (kept private until appointed)"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-surface-border pt-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Destination State</label>
              <select
                value={destinationState}
                onChange={(e) => {
                  setDestinationState(e.target.value);
                  setDestinationCity(NIGERIA_LOCATIONS.find((s) => s.state === e.target.value)?.cities[0] ?? 'City');
                }}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              >
                {NIGERIA_LOCATIONS.map((s) => (
                  <option key={s.state} value={s.state}>
                    {s.state}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Destination City</label>
              <select
                value={destinationCity}
                onChange={(e) => setDestinationCity(e.target.value)}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              >
                {destCities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              required
              value={destinationArea}
              onChange={(e) => setDestinationArea(e.target.value)}
              placeholder="Public destination area (e.g. Wuse Zone 4)"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="text"
              required
              value={exactDestinationAddress}
              onChange={(e) => setExactDestinationAddress(e.target.value)}
              placeholder="Exact destination address (kept private until appointed)"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-surface-border pt-3 sm:grid-cols-4">
            <input
              type="text"
              required
              value={parcelCategory}
              onChange={(e) => setParcelCategory(e.target.value)}
              placeholder="Parcel category"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm sm:col-span-2"
            />
            <input
              type="number"
              step="0.5"
              min="0.1"
              required
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              placeholder="Weight (kg)"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="number"
              min="0"
              required
              value={declaredValueNgn}
              onChange={(e) => setDeclaredValueNgn(e.target.value)}
              placeholder="Value (₦)"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="text"
              value={dimensionsCm}
              onChange={(e) => setDimensionsCm(e.target.value)}
              placeholder="Dimensions (cm)"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <select
              value={urgency}
              onChange={(e) => setUrgency(e.target.value as 'same_day' | 'scheduled' | 'standard' | 'express')}
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            >
              <option value="standard">Standard Delivery</option>
              <option value="same_day">Same-Day</option>
              <option value="scheduled">Scheduled Window</option>
              <option value="express">Express</option>
            </select>
            <label className="flex h-10 items-center gap-2 text-xs font-semibold text-ink">
              <input
                type="checkbox"
                checked={isFragile}
                onChange={(e) => setIsFragile(e.target.checked)}
              />
              Fragile / High-value
            </label>
            <label className="flex h-10 items-center gap-2 text-xs font-semibold text-ink">
              <input
                type="checkbox"
                checked={insuranceRequired}
                onChange={(e) => setInsuranceRequired(e.target.checked)}
              />
              Transit Insurance
            </label>
          </div>

          <textarea
            rows={2}
            value={specialInstructions}
            onChange={(e) => setSpecialInstructions(e.target.value)}
            placeholder="Special handling instructions, crate requirements, or pickup notes..."
            className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm"
          />

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-11 items-center rounded-xl bg-brand-600 px-6 text-xs font-bold text-white hover:bg-brand-700"
          >
            {submitting ? 'Submitting...' : 'Request Quotes'}
          </button>
        </form>

        <aside className="space-y-4 lg:col-span-4">
          <div className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
            <h2 className="font-display text-base font-bold text-ink">
              Approved Logistics Partners ({partners.length})
            </h2>
            {partners.length === 0 ? (
              <p className="mt-2 text-xs text-ink-muted">
                Logistics companies are vetted before approval. Register your fleet or courier company cleanly.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {partners.map((p) => (
                  <div key={p.id} className="rounded-2xl border border-surface-border bg-surface p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-ink">{p.companyName}</span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                        <ShieldCheck className="h-3 w-3" />
                        Approved
                      </span>
                    </div>
                    <p className="mt-1 text-ink-muted">
                      {p.serviceCapabilities.join(', ')} • {p.completedDeliveriesCount} deliveries
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
