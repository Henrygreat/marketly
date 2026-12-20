'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, ShieldCheck, Truck } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import {
  INTERNATIONAL_DELIVERY_ORIGINS,
  LOGISTICS_CAPABILITIES,
  type InternationalDeliveryOrigin,
  type LogisticsCapability,
} from '@/lib/logistics';
import type { LogisticsPartner } from '@/lib/types';

export default function LogisticsPartnersPage() {
  const { user } = useAuth();
  const [partners, setPartners] = useState<LogisticsPartner[]>([]);
  const [companyName, setCompanyName] = useState('');
  const [cacNumber, setCacNumber] = useState('');
  const [taxId, setTaxId] = useState('');
  const [registeredAddress, setRegisteredAddress] = useState('');
  const [representativeName, setRepresentativeName] = useState('');
  const [insurancePolicy, setInsurancePolicy] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [vehicleTypesText, setVehicleTypesText] = useState('Dispatch Bikes, Cargo Vans');
  const [capabilities, setCapabilities] = useState<LogisticsCapability[]>(['SAME_CITY', 'INTERSTATE']);
  const [customsCapable, setCustomsCapable] = useState(false);
  const [intlOrigins, setIntlOrigins] = useState<InternationalDeliveryOrigin[]>([]);
  const [workingHours, setWorkingHours] = useState('Mon–Sat 8:00 AM – 6:00 PM');
  const [maxWeightKg, setMaxWeightKg] = useState('500');
  const [pricingModel, setPricingModel] = useState('Zone + Weight itemised quotation');
  const [lossDamagePolicy, setLossDamagePolicy] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/logistics/partners?scope=public', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { partners: [] }))
      .then((data) => setPartners(data.partners ?? []));
  }, []);

  function toggleCap(cap: LogisticsCapability) {
    setCapabilities((prev) =>
      prev.includes(cap) ? prev.filter((c) => c !== cap) : [...prev, cap]
    );
  }

  function toggleIntlOrigin(origin: InternationalDeliveryOrigin) {
    setIntlOrigins((prev) =>
      prev.includes(origin) ? prev.filter((o) => o !== origin) : [...prev, origin]
    );
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    const routes = capabilities.includes('INTERNATIONAL')
      ? intlOrigins.map((origin) => ({
          originCountry: origin,
          originState: origin,
          destinationState: 'Lagos',
          routeType: 'INTERNATIONAL' as LogisticsCapability,
          estimatedHours: origin === 'United Kingdom' ? 120 : 168,
        }))
      : undefined;
    const res = await fetch('/api/logistics/partners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'register',
        companyName,
        cacNumber,
        taxId,
        registeredAddress,
        representativeName,
        insurancePolicy,
        bankName,
        bankAccountNumber,
        vehicleTypes: vehicleTypesText
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean),
        serviceCapabilities: capabilities,
        customsCapable,
        workingHours,
        maxWeightKg: Number(maxWeightKg) || 100,
        pricingModel,
        lossDamagePolicy,
        routes,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Partner registration failed.');
      return;
    }
    setNotice(
      `Company "${data.partner.companyName}" submitted with PENDING status. Marketly Verification Officers must approve your CAC/licences before quoting.`
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-bold text-sky-800">
            <Building2 className="h-3.5 w-3.5" />
            Marketly Verified Fleet Onboarding
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold text-ink">
            Logistics Partner Onboarding &amp; Directory
          </h1>
        </div>
        <Link href="/account/logistics" className="text-xs font-bold text-brand-700 hover:underline">
          Company Portal &amp; Shipments →
        </Link>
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

      {!user ? (
        <div className="rounded-3xl border border-surface-border bg-white p-6 text-center shadow-card">
          <p className="text-sm font-semibold text-ink">Sign in to register your logistics company.</p>
          <Link
            href="/account?next=/logistics/partners"
            className="mt-3 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-bold text-white"
          >
            Sign In
          </Link>
        </div>
      ) : (
        <form onSubmit={handleRegister} className="space-y-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <h2 className="font-display text-lg font-bold text-ink">Register a Logistics Organisation</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Registered Company Name"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="text"
              required
              value={cacNumber}
              onChange={(e) => setCacNumber(e.target.value)}
              placeholder="CAC Registration Number"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="text"
              value={taxId}
              onChange={(e) => setTaxId(e.target.value)}
              placeholder="TIN / Tax ID"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="text"
              required
              value={representativeName}
              onChange={(e) => setRepresentativeName(e.target.value)}
              placeholder="Authorised Representative"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="text"
              required
              value={registeredAddress}
              onChange={(e) => setRegisteredAddress(e.target.value)}
              placeholder="Registered Head Office Address"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm sm:col-span-2"
            />
            <input
              type="text"
              required
              value={insurancePolicy}
              onChange={(e) => setInsurancePolicy(e.target.value)}
              placeholder="Goods-in-Transit Insurance Policy / Provider"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm sm:col-span-2"
            />
            <input
              type="text"
              required
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Corporate Bank Name"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="text"
              required
              value={bankAccountNumber}
              onChange={(e) => setBankAccountNumber(e.target.value)}
              placeholder="Corporate Bank Account Number (masked in UI)"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="text"
              required
              value={vehicleTypesText}
              onChange={(e) => setVehicleTypesText(e.target.value)}
              placeholder="Vehicles (comma separated)"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="number"
              required
              min="1"
              value={maxWeightKg}
              onChange={(e) => setMaxWeightKg(e.target.value)}
              placeholder="Max Parcel Weight (kg)"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="text"
              required
              value={workingHours}
              onChange={(e) => setWorkingHours(e.target.value)}
              placeholder="Working Hours"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
            <input
              type="text"
              required
              value={pricingModel}
              onChange={(e) => setPricingModel(e.target.value)}
              placeholder="Pricing Model"
              className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>

          <div>
            <p className="mb-1.5 text-xs font-bold text-ink">Capabilities</p>
            <div className="flex flex-wrap gap-1.5">
              {LOGISTICS_CAPABILITIES.map((c) => {
                const selected = capabilities.includes(c.value);
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => toggleCap(c.value)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      selected
                        ? 'bg-sky-700 text-white'
                        : 'border border-surface-border bg-surface text-ink-muted'
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          <textarea
            rows={2}
            required
            value={lossDamagePolicy}
            onChange={(e) => setLossDamagePolicy(e.target.value)}
            placeholder="Loss, delay, and damage claims policy..."
            className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm"
          />

          {capabilities.includes('INTERNATIONAL') && (
            <div>
              <p className="mb-1.5 text-xs font-bold text-ink">
                International Corridors Covered (to Nigeria)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {INTERNATIONAL_DELIVERY_ORIGINS.map((origin) => {
                  const selected = intlOrigins.includes(origin);
                  return (
                    <button
                      key={origin}
                      type="button"
                      onClick={() => toggleIntlOrigin(origin)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        selected
                          ? 'bg-brand-600 text-white'
                          : 'border border-surface-border bg-surface text-ink-muted'
                      }`}
                    >
                      {origin} → Nigeria
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs font-semibold text-ink">
            <input
              type="checkbox"
              checked={customsCapable}
              onChange={(e) => setCustomsCapable(e.target.checked)}
            />
            Licensed for Nigerian Customs Clearance
          </label>

          <button
            type="submit"
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-6 text-xs font-bold text-white"
          >
            <Truck className="h-4 w-4" />
            Submit for Verification
          </button>
        </form>
      )}

      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">
          Approved Logistics Companies ({partners.length})
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {partners.map((p) => (
            <div key={p.id} className="rounded-2xl border border-surface-border bg-surface p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-ink">{p.companyName}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 font-bold text-sky-800">
                  <ShieldCheck className="h-3 w-3" />
                  Approved
                </span>
              </div>
              <p className="mt-1 text-ink-muted">CAC: {p.cacNumber} • Max: {p.maxWeightKg}kg</p>
              <p className="mt-1 text-ink-subtle">{p.pricingModel}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
