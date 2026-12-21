'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Share2, ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { BoostPostModal } from '@/components/BoostPostModal';
import { SharedVisitTracker, ShareSheetModal } from '@/components/ShareSheetModal';
import { ABROAD_CUSTOMS_DISCLAIMER } from '@/lib/abroad';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import type {
  AbroadQuote,
  AbroadRequest,
  AbroadStatusEntry,
  InspectionReport,
  PurchaseEvidence,
} from '@/lib/server/domains/abroad';

export default function AbroadRequestDetailPage() {
  const params = useParams<{ id: string }>();
  const { user } = useAuth();
  const [request, setRequest] = useState<AbroadRequest | null>(null);
  const [quotes, setQuotes] = useState<AbroadQuote[]>([]);
  const [evidence, setEvidence] = useState<PurchaseEvidence[]>([]);
  const [inspections, setInspections] = useState<InspectionReport[]>([]);
  const [history, setHistory] = useState<AbroadStatusEntry[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const [productPrice, setProductPrice] = useState('');
  const [agentFee, setAgentFee] = useState('35000');
  const [shippingFee, setShippingFee] = useState('55000');
  const [customsEst, setCustomsEst] = useState('40000');
  const [deliveryEst, setDeliveryEst] = useState('7–12 business days');
  const [showShareModal, setShowShareModal] = useState(false);
  const [showBoostModal, setShowBoostModal] = useState(false);
  const [fromBoostId, setFromBoostId] = useState<string | null>(null);
  const boostOpenSentRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bid = new URLSearchParams(window.location.search).get('from_boost');
    if (bid) {
      setFromBoostId(bid);
      if (!boostOpenSentRef.current) {
        boostOpenSentRef.current = true;
        fetch('/api/advertising/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventKind: 'BOOST_OPEN', entityType: 'BOOST', entityId: bid }),
        }).catch(() => {});
      }
    }
  }, []);

  const load = useCallback(async () => {
    const res = await fetch(`/api/abroad/requests/${params.id}`, { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      setRequest(d.request);
      setQuotes(d.quotes ?? []);
      setEvidence(d.evidence ?? []);
      setInspections(d.inspections ?? []);
      setHistory(d.history ?? []);
    }
  }, [params.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function submitQuote(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    const res = await fetch(`/api/abroad/requests/${params.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'submit_quote',
        productPriceNgn: Number(productPrice),
        agentFeeNgn: Number(agentFee) || 0,
        internationalShippingNgn: Number(shippingFee) || 0,
        estimatedCustomsNgn: Number(customsEst) || 0,
        customsPayer: 'BUYER_PAYS_ADJUSTMENT',
        deliveryEstimate: deliveryEst,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setNotice(d.error || 'Could not submit quote.');
      return;
    }
      setNotice(`Itemised ${request?.purchaseCountry || 'Abroad'}-to-Nigeria quote submitted.`);
    if (fromBoostId) {
      fetch('/api/advertising/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventKind: 'BOOST_ENQUIRY', entityType: 'BOOST', entityId: fromBoostId }),
      }).catch(() => {});
    }
    await load();
  }

  async function acceptQuote(quoteId: string) {
    const res = await fetch(`/api/abroad/requests/${params.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'accept_quote', quoteId }),
    });
    const d = await res.json();
    if (!res.ok) {
      setNotice(d.error || 'Could not accept quote.');
      return;
    }
    setNotice('Purchasing agent selected.');
    await load();
  }

  if (!request) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-surface-border bg-white p-6 text-center">
        <p className="text-sm font-semibold text-ink">Loading abroad request...</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/abroad/requests" className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 hover:underline">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Abroad Requests
      </Link>

      {notice && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs font-semibold text-brand-800">
          {notice}
        </div>
      )}

      <div className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold uppercase text-indigo-800">
              {request.purchaseCountry} → {request.destinationCity}, {request.destinationState}
            </span>
            <h1 className="mt-2 font-display text-2xl font-bold text-ink">{request.productName}</h1>
            <p className="mt-1 text-xs text-ink-muted">
              {request.brand} {request.model} • Qty: {request.quantity ?? 1} • Condition: {request.condition} • Budget: {formatNaira(request.maxBudgetNgn)}
            </p>
            {request.productUrl && (
              <p className="mt-1 text-xs">
                <a
                  href={request.productUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-brand-700 hover:underline"
                >
                  View Reference Product Link →
                </a>
              </p>
            )}
          </div>
          <span className="rounded-full bg-ink px-3 py-1 text-xs font-bold text-white">{request.status}</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-surface-border bg-surface px-3.5 text-xs font-semibold text-ink hover:bg-surface-muted"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share
          </button>
          {user?.id === request.buyerId && ['OPEN', 'QUOTING'].includes(request.status) && (
            <button
              type="button"
              onClick={() => setShowBoostModal(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-accent-200 bg-accent-50 px-3.5 text-xs font-semibold text-accent-800 hover:bg-accent-100"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Boost this request
            </button>
          )}
        </div>
        {request.photos && request.photos.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {request.photos.map((url) => (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                key={url}
                src={url}
                alt={request.productName}
                className="h-20 w-20 rounded-xl border border-surface-border object-cover"
              />
            ))}
          </div>
        )}
        {request.specifications && (
          <p className="mt-3 text-sm text-ink-muted">{request.specifications}</p>
        )}
      </div>

      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-950">
        {ABROAD_CUSTOMS_DISCLAIMER}
      </div>

      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">
          Landed Cost Quotations ({quotes.length})
        </h2>
        {quotes.length === 0 ? (
          <p className="text-xs text-ink-muted">No purchasing agent quotes yet.</p>
        ) : (
          quotes.map((q) => (
            <div key={q.id} className="space-y-2 rounded-2xl border border-surface-border bg-surface p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-ink">
                  {q.agentName} — Total Estimate: {formatNaira(q.totalLandedCostNgn)}
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 font-bold uppercase ring-1 ring-surface-border">
                  {q.status}
                </span>
              </div>
              <p className="text-ink-muted">
                Item: {formatNaira(q.productPriceNgn)} • Shipping: {formatNaira(q.internationalShippingNgn)} • Est. Customs (non-guaranteed): {formatNaira(q.estimatedCustomsNgn)} • Adjustment: {q.customsPayer}
              </p>
              {user?.id === request.buyerId && q.status === 'PENDING' && request.status === 'QUOTING' && (
                <button
                  type="button"
                  onClick={() => acceptQuote(q.id)}
                  className="h-8 rounded-lg bg-brand-600 px-3 font-bold text-white"
                >
                  Select Purchasing Agent
                </button>
              )}
            </div>
          ))
        )}
      </section>

      {inspections.length > 0 && (
        <section className="space-y-2 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <h2 className="flex items-center gap-1.5 font-display text-lg font-bold text-ink">
            <ShieldCheck className="h-5 w-5 text-brand-600" />
            Electronics / Product Inspection Evidence ({inspections.length})
          </h2>
          {inspections.map((insp) => (
            <div key={insp.id} className="rounded-2xl border border-surface-border bg-surface p-4 text-xs">
              <p className="font-bold text-ink">
                IMEI/Serial: {insp.imeiOrSerial} • Battery: {insp.batteryHealthPct ?? 'N/A'}%
              </p>
              <p className="text-ink-muted">
                Network Lock: {insp.networkLockStatus} • Activation Lock: {insp.activationLockStatus} • Condition: {insp.packageCondition}
              </p>
            </div>
          ))}
        </section>
      )}

      {evidence.length > 0 && (
        <section className="space-y-2 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <h2 className="font-display text-lg font-bold text-ink">Overseas Merchant Receipts ({evidence.length})</h2>
          {evidence.map((ev) => (
            <div key={ev.id} className="rounded-2xl border border-surface-border bg-surface p-4 text-xs">
              Receipt #{ev.receiptNumber} • £{ev.amountPaidGbp} GBP • Date: {ev.purchaseDate}
            </div>
          ))}
        </section>
      )}

      {user && user.id !== request.buyerId && ['OPEN', 'QUOTING'].includes(request.status) && (
        <form onSubmit={submitQuote} className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <h2 className="font-display text-base font-bold text-ink">Approved Agent Quotation</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
            <input type="number" required value={productPrice} onChange={(e) => setProductPrice(e.target.value)} placeholder="Item (₦)" className="h-9 rounded-xl border border-surface-border bg-surface px-3" />
            <input type="number" value={agentFee} onChange={(e) => setAgentFee(e.target.value)} placeholder="Agent Fee (₦)" className="h-9 rounded-xl border border-surface-border bg-surface px-3" />
            <input type="number" value={shippingFee} onChange={(e) => setShippingFee(e.target.value)} placeholder="Intl Air Freight (₦)" className="h-9 rounded-xl border border-surface-border bg-surface px-3" />
            <input type="number" value={customsEst} onChange={(e) => setCustomsEst(e.target.value)} placeholder="Est. Customs (₦)" className="h-9 rounded-xl border border-surface-border bg-surface px-3" />
          </div>
          <input type="text" value={deliveryEst} onChange={(e) => setDeliveryEst(e.target.value)} className="h-9 w-full rounded-xl border border-surface-border bg-surface px-3 text-xs" />
          <button type="submit" className="h-9 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white">
            Submit Itemised Quote
          </button>
        </form>
      )}

      {history.length > 0 && (
        <section className="rounded-3xl border border-surface-border bg-white p-5 shadow-card text-xs">
          <h2 className="font-display text-base font-bold text-ink">Status History</h2>
          <div className="mt-2 space-y-1.5">
            {history.map((h) => (
              <div key={h.id} className="flex justify-between text-ink-muted">
                <span>
                  <strong className="text-ink">{h.toStatus}</strong> — {h.note}
                </span>
                <span>{formatRelativeTime(h.createdAt)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <SharedVisitTracker entityType="ABROAD_REQUEST" entityId={request.id} />

      <ShareSheetModal
        open={showShareModal}
        onClose={() => setShowShareModal(false)}
        entityType="ABROAD_REQUEST"
        entityId={request.id}
        title={request.productName}
        priceText={`Budget ${formatNaira(request.maxBudgetNgn)}`}
        locationText={`${request.purchaseCountry} → ${request.destinationCity}, ${request.destinationState}`}
        imageUrl={request.photos?.[0]}
        shareUrl={
          typeof window !== 'undefined'
            ? `${window.location.origin}/abroad/requests/${request.id}`
            : `/abroad/requests/${request.id}`
        }
        kindLabel={`${request.purchaseCountry} Sourcing`}
      />

      <BoostPostModal
        open={showBoostModal}
        onClose={() => setShowBoostModal(false)}
        targetType="ABROAD_REQUEST"
        targetId={request.id}
        targetTitle={request.productName}
      />
    </div>
  );
}
