'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Globe, ShieldCheck, Truck } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import {
  INTERNATIONAL_DELIVERY_ORIGINS,
  type DeliveryScope,
  type InternationalDeliveryOrigin,
} from '@/lib/logistics';
import { NIGERIA_LOCATIONS } from '@/lib/nigeria';
import type { DeliveryRoutePartnerMatch, LogisticsPartner } from '@/lib/types';

export default function LogisticsHubPage() {
  const router = useRouter();
  const { user } = useAuth();

  const [partners, setPartners] = useState<LogisticsPartner[]>([]);
  const [scope, setScope] = useState<DeliveryScope>('within_nigeria');
  const [originCountry, setOriginCountry] = useState<InternationalDeliveryOrigin>('United Kingdom');
  const [originCity, setOriginCity] = useState('London');

  const [pickupState, setPickupState] = useState('Lagos');
  const [pickupCity, setPickupCity] = useState('Ikeja');
  const [pickupArea, setPickupArea] = useState('');
  const [exactPickupAddress, setExactPickupAddress] = useState('');

  const [destinationState, setDestinationState] = useState('Abuja (FCT)');
  const [destinationCity, setDestinationCity] = useState('Wuse');
  const [destinationArea, setDestinationArea] = useState('');
  const [exactDestinationAddress, setExactDestinationAddress] = useState('');

  const [parcelCategory, setParcelCategory] = useState('Phones & Electronics');
  const [itemDescription, setItemDescription] = useState('');
  const [weightKg, setWeightKg] = useState('2.5');
  const [dimensionsCm, setDimensionsCm] = useState('');
  const [declaredValueNgn, setDeclaredValueNgn] = useState('250000');
  const [urgency, setUrgency] = useState<'same_day' | 'scheduled' | 'standard' | 'express'>('standard');
  const [isFragile, setIsFragile] = useState(true);
  const [insuranceRequired, setInsuranceRequired] = useState(true);
  const [specialInstructions, setSpecialInstructions] = useState('');

  const [routeCoverage, setRouteCoverage] = useState<{
    coverageStatus: 'MATCHED' | 'AWAITING_PROVIDER';
    matchingPartners: DeliveryRoutePartnerMatch[];
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/logistics/partners?scope=public', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { partners: [] }))
      .then((data) => setPartners(data.partners ?? []));
  }, []);

  useEffect(() => {
    const qs = new URLSearchParams({
      coverage: 'check',
      scope,
      originCountry: scope === 'international' ? originCountry : 'Nigeria',
      pickupState: scope === 'international' ? originCountry : pickupState,
      destinationState,
      weightKg: weightKg || '1',
    });
    fetch(`/api/logistics/requests?${qs.toString()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.coverageStatus) setRouteCoverage(data);
      });
  }, [scope, originCountry, pickupState, destinationState, weightKg]);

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
          scope,
          originCountry: scope === 'international' ? originCountry : 'Nigeria',
          pickupState: scope === 'international' ? originCountry : pickupState,
          pickupCity: scope === 'international' ? originCity.trim() || originCountry : pickupCity,
          pickupArea: pickupArea.trim() || (scope === 'international' ? originCity : pickupCity),
          exactPickupAddress,
          destinationState,
          destinationCity,
          destinationArea,
          exactDestinationAddress,
          parcelCategory,
          itemDescription,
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
      setNotice(
        data.request?.coverageStatus === 'AWAITING_PROVIDER'
          ? 'Delivery request saved in QUOTE_REQUESTED status. No approved provider covers this route yet—your request stays pending for review or an incoming quote.'
          : 'Delivery request posted. Exact addresses stay hidden until you appoint a partner.'
      );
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
            Local, Interstate &amp; International Shipping to Nigeria
          </h1>
          <p className="mt-1 text-sm text-white/85">
            Local, interstate and international shipping for goods you already own or ordered—from anywhere in Nigeria or the UK, USA &amp; China.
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
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-ink">Request Delivery</h2>
            <p className="text-xs text-ink-muted">
              Choose domestic Nigeria pickup/delivery or international shipping for goods you already own or ordered abroad.
            </p>
          </div>

          {/* Scope Selector: Within Nigeria vs International */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setScope('within_nigeria')}
              className={`flex items-start gap-2.5 rounded-2xl border p-3.5 text-left text-xs transition ${
                scope === 'within_nigeria'
                  ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600'
                  : 'border-surface-border bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              <Truck className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
              <div>
                <p className="font-bold text-ink">Within Nigeria</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  Local, interstate and heavy-item shipping across Nigerian cities.
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setScope('international')}
              className={`flex items-start gap-2.5 rounded-2xl border p-3.5 text-left text-xs transition ${
                scope === 'international'
                  ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600'
                  : 'border-surface-border bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              <Globe className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
              <div>
                <p className="font-bold text-ink">International (UK, USA, China → Nigeria)</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  Ship packages you already own or have already ordered from UK, USA or China.
                </p>
              </div>
            </button>
          </div>

          {/* Route Provider Matching Banner */}
          {routeCoverage && (
            <div
              className={`flex items-start gap-2.5 rounded-2xl border p-3.5 text-xs ${
                routeCoverage.coverageStatus === 'MATCHED'
                  ? 'border-brand-200 bg-brand-50 text-brand-900'
                  : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              {routeCoverage.coverageStatus === 'MATCHED' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              )}
              <div>
                {routeCoverage.coverageStatus === 'MATCHED' ? (
                  <>
                    <p className="font-bold">
                      {routeCoverage.matchingPartners.length} approved logistics partner
                      {routeCoverage.matchingPartners.length === 1 ? '' : 's'} cover this route
                    </p>
                    <p className="mt-0.5 text-[11px]">
                      Matching carriers:{' '}
                      {routeCoverage.matchingPartners.map((m) => m.companyName).join(', ')}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-bold">
                      No approved provider currently covers{' '}
                      {scope === 'international'
                        ? `${originCountry} → ${destinationState}, Nigeria`
                        : `${pickupState} → ${destinationState}`}{' '}
                      yet
                    </p>
                    <p className="mt-0.5 text-[11px]">
                      You can still submit this request. It will remain pending in review (`QUOTE_REQUESTED`) until an approved partner quotes shipping, handling, and estimated customs charges.
                    </p>
                  </>
                )}
              </div>
            </div>
          )}

          <p className="text-xs text-ink-muted">
            Privacy notice: Only city/area names are visible to quoting partners. Exact street addresses unlock only for your appointed carrier.
          </p>

          {scope === 'within_nigeria' ? (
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
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-ink">Origin Country *</label>
                <select
                  value={originCountry}
                  onChange={(e) => {
                    const next = e.target.value as InternationalDeliveryOrigin;
                    setOriginCountry(next);
                    setOriginCity(next === 'United Kingdom' ? 'London' : next === 'United States' ? 'New York' : 'Guangzhou');
                  }}
                  className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                >
                  {INTERNATIONAL_DELIVERY_ORIGINS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-ink">Origin City *</label>
                <input
                  type="text"
                  required
                  value={originCity}
                  onChange={(e) => setOriginCity(e.target.value)}
                  placeholder="e.g. London, Houston, Guangzhou"
                  className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                />
              </div>
              <input
                type="text"
                required
                value={pickupArea}
                onChange={(e) => setPickupArea(e.target.value)}
                placeholder="Origin dispatch area / warehouse district"
                className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
              <input
                type="text"
                required
                value={exactPickupAddress}
                onChange={(e) => setExactPickupAddress(e.target.value)}
                placeholder="Exact collection / supplier address (kept private)"
                className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 border-t border-surface-border pt-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Destination State (Nigeria)</label>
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

          <div className="space-y-3 border-t border-surface-border pt-3">
            <input
              type="text"
              required={scope === 'international'}
              value={itemDescription}
              onChange={(e) => setItemDescription(e.target.value)}
              placeholder="Package description (what item(s) are you shipping, e.g. 2 boxed laptops + accessories)"
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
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
                step="0.1"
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
                placeholder="Dimensions if known (e.g. 30x20x15 cm)"
                className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm sm:col-span-2"
              />
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as 'same_day' | 'scheduled' | 'standard' | 'express')}
                className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm sm:col-span-2"
              >
                {scope === 'within_nigeria' ? (
                  <>
                    <option value="standard">Interstate / Standard</option>
                    <option value="same_day">Local Same-Day</option>
                    <option value="scheduled">Scheduled Window</option>
                    <option value="express">Express / Heavy Dispatch</option>
                  </>
                ) : (
                  <>
                    <option value="standard">Standard Air / Sea Freight</option>
                    <option value="express">Express Air Freight</option>
                    <option value="scheduled">Consolidated Scheduled Cargo</option>
                  </>
                )}
              </select>
              <label className="flex h-10 items-center gap-2 text-xs font-semibold text-ink sm:col-span-2">
                <input
                  type="checkbox"
                  checked={isFragile}
                  onChange={(e) => setIsFragile(e.target.checked)}
                />
                Fragile / High-value
              </label>
              <label className="flex h-10 items-center gap-2 text-xs font-semibold text-ink sm:col-span-2">
                <input
                  type="checkbox"
                  checked={insuranceRequired}
                  onChange={(e) => setInsuranceRequired(e.target.checked)}
                />
                Transit Insurance
              </label>
            </div>
          </div>

          <textarea
            rows={2}
            value={specialInstructions}
            onChange={(e) => setSpecialInstructions(e.target.value)}
            placeholder="Special handling instructions, crate requirements, or collection notes..."
            className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm"
          />

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-11 items-center rounded-xl bg-brand-600 px-6 text-xs font-bold text-white hover:bg-brand-700"
          >
            {submitting ? 'Submitting...' : 'Submit Delivery Request'}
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
