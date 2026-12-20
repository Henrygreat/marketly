'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Truck } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import type {
  DeliveryRequest,
  LogisticsPartner,
  LogisticsQuote,
  Shipment,
} from '@/lib/types';

export default function AccountLogisticsPage() {
  const { user, loading: authLoading } = useAuth();
  const [myRequests, setMyRequests] = useState<DeliveryRequest[]>([]);
  const [openForPartners, setOpenForPartners] = useState<DeliveryRequest[]>([]);
  const [myPartners, setMyPartners] = useState<LogisticsPartner[]>([]);
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [selectedReqId, setSelectedReqId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<{
    request: DeliveryRequest;
    quotes: LogisticsQuote[];
    shipment: Shipment | null;
  } | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [reqRes, partnerRes, shipRes] = await Promise.all([
      fetch('/api/logistics/requests?scope=mine', { cache: 'no-store' }),
      fetch('/api/logistics/partners?scope=mine', { cache: 'no-store' }),
      fetch('/api/logistics/shipments/mine', { cache: 'no-store' }),
    ]);
    if (reqRes.ok) setMyRequests((await reqRes.json()).requests ?? []);
    if (partnerRes.ok) {
      const pData = await partnerRes.json();
      setMyPartners(pData.partners ?? []);
      if ((pData.partners ?? []).some((p: LogisticsPartner) => p.status === 'APPROVED')) {
        const openRes = await fetch('/api/logistics/requests?scope=open', { cache: 'no-store' });
        if (openRes.ok) setOpenForPartners((await openRes.json()).requests ?? []);
      }
    }
    if (shipRes.ok) setShipments((await shipRes.json()).shipments ?? []);
  }, []);

  useEffect(() => {
    if (!authLoading && user) loadAll();
  }, [authLoading, loadAll, user]);

  async function inspectRequest(id: string) {
    setSelectedReqId(id);
    const res = await fetch(`/api/logistics/requests/${id}`, { cache: 'no-store' });
    if (res.ok) setSelectedDetail(await res.json());
  }

  async function acceptLogisticsQuote(reqId: string, quoteId: string) {
    setNotice(null);
    const res = await fetch(`/api/logistics/requests/${reqId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'accept_quote', quoteId }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Failed to accept quote.');
      return;
    }
    setNotice('Logistics partner appointed & Collection/Delivery OTPs created cleanly.');
    await loadAll();
    await inspectRequest(reqId);
  }

  async function submitQuickQuote(reqId: string, partnerId: string) {
    setNotice(null);
    const res = await fetch(`/api/logistics/requests/${reqId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'submit_quote',
        partnerId,
        baseChargeNgn: 4500,
        distanceChargeNgn: 2500,
        weightChargeNgn: 1000,
        handlingFeeNgn: 500,
        insuranceFeeNgn: 1000,
        customsEstimateNgn: 0,
        dutiesMode: 'NOT_APPLICABLE',
        expectedCollection: 'Next business day morning',
        estimatedDelivery: '24–72 hours',
        note: 'Includes sealed tamper-evident packaging.',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Could not submit quote.');
      return;
    }
    setNotice('Itemised logistics quotation submitted.');
    await inspectRequest(reqId);
  }

  async function advanceShipment(shipmentId: string, nextStatus: string) {
    setNotice(null);
    const res = await fetch(`/api/logistics/shipments/${shipmentId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'advance_status',
        nextStatus,
        otpCode: otpInput.trim() || undefined,
        custodyLocation: 'Lagos Dispatch Hub',
        note: `Updated to ${nextStatus}`,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Shipment update failed.');
      return;
    }
    setOtpInput('');
    setNotice(`Shipment updated to ${nextStatus}.`);
    await loadAll();
  }

  if (!authLoading && !user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-surface-border bg-white p-6 text-center shadow-card">
        <p className="font-display text-lg font-bold text-ink">Sign in to manage Logistics &amp; Shipments</p>
        <Link
          href="/account?next=/account/logistics"
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-bold text-white"
        >
          Sign In
        </Link>
      </div>
    );
  }

  const approvedPartner = myPartners.find((p) => p.status === 'APPROVED');

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-bold text-sky-800">
            <Truck className="h-3.5 w-3.5" />
            Deliveries, Tracking &amp; Partner Fleet
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold text-ink">Marketly Logistics Portal</h1>
        </div>
        <div className="flex gap-2">
          <Link href="/logistics" className="inline-flex h-9 items-center rounded-xl bg-brand-600 px-4 text-xs font-bold text-white">
            + Request Delivery
          </Link>
          <Link href="/logistics/partners" className="inline-flex h-9 items-center rounded-xl border border-surface-border bg-white px-4 text-xs font-bold text-ink">
            Partner Onboarding
          </Link>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs font-semibold text-brand-800">
          {notice}
        </div>
      )}

      {/* Active Shipments & OTPs */}
      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">Shipments &amp; OTP Verification ({shipments.length})</h2>
        {shipments.length === 0 ? (
          <p className="text-xs text-ink-muted">No active shipments yet.</p>
        ) : (
          <div className="space-y-3">
            {shipments.map((sh) => {
              const isCustomer = sh.customerId === user?.id;
              return (
                <div key={sh.id} className="space-y-2 rounded-2xl border border-surface-border bg-surface p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-ink">{sh.trackingCode}</span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 font-bold uppercase ring-1 ring-surface-border">
                      {sh.status}
                    </span>
                  </div>
                  <p className="text-ink-muted">
                    Carrier: {sh.partnerName || sh.partnerId} • Updated {formatRelativeTime(sh.updatedAt)}
                  </p>
                  {isCustomer && (sh.collectionOtpPreview || sh.deliveryOtpPreview) && (
                    <div className="rounded-xl border border-brand-200 bg-brand-50 p-2.5 text-brand-900">
                      Private Handover OTPs (Customer only): Collection{' '}
                      <strong className="font-mono">{sh.collectionOtpPreview}</strong> • Delivery{' '}
                      <strong className="font-mono">{sh.deliveryOtpPreview}</strong>
                    </div>
                  )}
                  {!isCustomer && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value)}
                        placeholder="Enter Collection / Delivery OTP"
                        className="h-8 rounded-lg border border-surface-border bg-white px-2.5 text-xs"
                      />
                      {sh.status === 'QUOTE_ACCEPTED' && (
                        <button
                          type="button"
                          onClick={() => advanceShipment(sh.id, 'COLLECTED')}
                          className="h-8 rounded-lg bg-brand-600 px-3 font-bold text-white"
                        >
                          Verify Collection OTP
                        </button>
                      )}
                      {sh.status === 'COLLECTED' && (
                        <button
                          type="button"
                          onClick={() => advanceShipment(sh.id, 'IN_TRANSIT')}
                          className="h-8 rounded-lg bg-sky-700 px-3 font-bold text-white"
                        >
                          Mark In Transit
                        </button>
                      )}
                      {sh.status === 'IN_TRANSIT' && (
                        <button
                          type="button"
                          onClick={() => advanceShipment(sh.id, 'OUT_FOR_DELIVERY')}
                          className="h-8 rounded-lg bg-sky-700 px-3 font-bold text-white"
                        >
                          Out for Delivery
                        </button>
                      )}
                      {sh.status === 'OUT_FOR_DELIVERY' && (
                        <button
                          type="button"
                          onClick={() => advanceShipment(sh.id, 'DELIVERED')}
                          className="h-8 rounded-lg bg-emerald-700 px-3 font-bold text-white"
                        >
                          Verify Delivery OTP &amp; Complete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Customer Delivery Requests */}
      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">My Delivery Requests ({myRequests.length})</h2>
        {myRequests.length === 0 ? (
          <p className="text-xs text-ink-muted">No delivery requests submitted yet.</p>
        ) : (
          myRequests.map((req) => {
            const isIntl = req.scope === 'international';
            return (
              <div key={req.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-surface-border bg-surface p-4 text-xs">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        isIntl ? 'bg-indigo-50 text-indigo-800' : 'bg-sky-50 text-sky-800'
                      }`}
                    >
                      {isIntl ? `International (${req.originCountry} → NG)` : 'Within Nigeria'}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        req.coverageStatus === 'MATCHED'
                          ? 'bg-brand-50 text-brand-800'
                          : 'bg-amber-50 text-amber-900'
                      }`}
                    >
                      {req.coverageStatus === 'MATCHED'
                        ? `${req.matchingPartners?.length ?? 1} provider route match`
                        : 'Pending provider coverage'}
                    </span>
                  </div>
                  <p className="font-bold text-ink">
                    {isIntl ? `${req.pickupCity}, ${req.originCountry}` : `${req.pickupCity} (${req.pickupArea})`} →{' '}
                    {req.destinationCity}, {req.destinationState}
                  </p>
                  <p className="text-ink-muted">
                    {req.itemDescription ? `${req.itemDescription} • ` : ''}
                    {req.parcelCategory} • {req.weightKg}kg
                    {req.dimensionsCm ? ` (${req.dimensionsCm})` : ''} • Status: {req.status}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => inspectRequest(req.id)}
                  className="h-8 rounded-lg bg-brand-600 px-3 font-bold text-white"
                >
                  View Details &amp; Quotes
                </button>
              </div>
            );
          })
        )}
      </section>

      {selectedDetail && selectedReqId && (
        <section className="space-y-3 rounded-3xl border border-brand-200 bg-white p-6 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-ink">
              Quotes for {selectedDetail.request.originCountry !== 'Nigeria' ? `${selectedDetail.request.pickupCity}, ${selectedDetail.request.originCountry}` : selectedDetail.request.pickupCity} → {selectedDetail.request.destinationCity}
            </h2>
            <span className="rounded-full bg-surface px-2.5 py-0.5 text-xs font-bold uppercase text-ink">
              {selectedDetail.request.status}
            </span>
          </div>
          {selectedDetail.request.coverageStatus === 'AWAITING_PROVIDER' && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              No approved logistics provider covers this route yet. Your request remains open (`QUOTE_REQUESTED`) for review and incoming quotes.
            </div>
          )}
          {selectedDetail.quotes.length === 0 ? (
            <p className="text-xs text-ink-muted">No quotes submitted yet. Pending review or incoming partner quotation.</p>
          ) : (
            selectedDetail.quotes.map((q) => {
              const shippingFee = q.baseChargeNgn + q.distanceChargeNgn + q.weightChargeNgn;
              return (
                <div key={q.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface p-4 text-xs">
                  <div className="space-y-1">
                    <p className="font-bold text-ink">
                      {q.partnerName} — Total {formatNaira(q.totalCostNgn)}
                    </p>
                    <p className="text-ink-muted">
                      Shipping: {formatNaira(shippingFee)} • Handling: {formatNaira(q.handlingFeeNgn)}
                      {q.insuranceFeeNgn > 0 ? ` • Insurance: ${formatNaira(q.insuranceFeeNgn)}` : ''}
                      {selectedDetail.request.scope === 'international' || q.customsEstimateNgn > 0
                        ? ` • Est. Customs (${q.dutiesMode}): ${formatNaira(q.customsEstimateNgn)}`
                        : ''}
                    </p>
                    <p className="text-ink-muted">
                      ETA: {q.estimatedDelivery} • Status: {q.status}
                    </p>
                  </div>
                  {selectedDetail.request.customerId === user?.id &&
                    q.status === 'PENDING' &&
                    selectedDetail.request.status === 'QUOTE_REQUESTED' && (
                      <button
                        type="button"
                        onClick={() => acceptLogisticsQuote(selectedDetail.request.id, q.id)}
                        className="h-8 rounded-lg bg-brand-600 px-3 font-bold text-white"
                      >
                        Accept &amp; Appoint Partner
                      </button>
                    )}
                </div>
              );
            })
          )}
        </section>
      )}

      {/* Partner View */}
      {myPartners.length > 0 && (
        <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <h2 className="font-display text-lg font-bold text-ink">
            Partner Company Dashboard ({myPartners[0].companyName} — {myPartners[0].status})
          </h2>
          {approvedPartner ? (
            openForPartners.length === 0 ? (
              <p className="text-xs text-ink-muted">No open customer delivery requests right now.</p>
            ) : (
              openForPartners.map((req) => (
                <div key={req.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-surface-border bg-surface p-4 text-xs">
                  <div>
                    <p className="font-bold text-ink">
                      {req.pickupCity} ({req.pickupArea}) → {req.destinationCity} ({req.destinationArea})
                    </p>
                    <p className="text-ink-muted">
                      Exact address: {req.exactPickupAddress ? req.exactPickupAddress : 'Masked until appointed'}
                    </p>
                  </div>
                  {req.status === 'QUOTE_REQUESTED' && (
                    <button
                      type="button"
                      onClick={() => submitQuickQuote(req.id, approvedPartner.id)}
                      className="h-8 rounded-lg bg-brand-600 px-3 font-bold text-white"
                    >
                      Send Itemised Quote
                    </button>
                  )}
                </div>
              ))
            )
          ) : (
            <p className="text-xs text-amber-800">
              Your company registration is currently {myPartners[0].status}. Quotes unlock once approved by a Verification Officer.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
