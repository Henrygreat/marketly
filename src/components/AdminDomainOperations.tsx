'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PROTECTED_PAYMENT_BRANDING, PROTECTED_PAYMENT_NOTICE } from '@/lib/feature-flags';
import { formatNaira } from '@/lib/format';
import type { LogisticsPartner, Permission } from '@/lib/types';

export function AdminDomainOperations({
  tab,
  permissions,
  reasonNote,
}: {
  tab: 'services' | 'jobs' | 'logistics' | 'shipments' | 'abroad' | 'payments' | 'disputes';
  permissions: Permission[];
  reasonNote: string;
}) {
  const [partners, setPartners] = useState<LogisticsPartner[]>([]);
  const [paymentOrders, setPaymentOrders] = useState<
    Array<{ id: string; referenceType: string; totalAmountNgn: number; status: string }>
  >([]);
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const canVerifyLogistics = permissions.includes('logistics.verify');
  const canViewPayments = permissions.includes('payments.view');

  const loadLogistics = useCallback(async () => {
    if (!canVerifyLogistics) return;
    const res = await fetch('/api/logistics/partners?scope=admin', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      setPartners(data.partners ?? []);
    }
  }, [canVerifyLogistics]);

  const loadPayments = useCallback(async () => {
    if (!canViewPayments) return;
    const res = await fetch('/api/payments/orders', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      setPaymentsEnabled(Boolean(data.featureEnabled));
      setPaymentOrders(data.orders ?? []);
    }
  }, [canViewPayments]);

  useEffect(() => {
    if (tab === 'logistics') loadLogistics();
    if (tab === 'payments') loadPayments();
  }, [loadLogistics, loadPayments, tab]);

  async function runReconcile() {
    setNotice(null);
    const res = await fetch('/api/payments/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reconcile' }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Reconciliation failed.');
      return;
    }
    setNotice(
      `Reconciliation ${data.reconciliation.status}: checked ${data.reconciliation.ordersChecked} orders.`
    );
    await loadPayments();
  }

  async function decidePartner(partnerId: string, decision: 'APPROVED' | 'REJECTED') {
    setNotice(null);
    const res = await fetch('/api/logistics/partners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'verify_decision',
        partnerId,
        decision,
        reason: reasonNote.trim() || `Partner ${decision.toLowerCase()} after CAC/insurance check.`,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Partner verification update failed.');
      return;
    }
    setNotice(`Logistics partner "${data.partner.companyName}" updated to ${decision}.`);
    await loadLogistics();
  }

  return (
    <section className="space-y-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-bold capitalize text-ink">
          {tab === 'abroad'
            ? 'Marketly Abroad Operations'
            : tab === 'logistics'
              ? 'Logistics Partner Verification Queue'
              : `${tab} Operations`}
        </h2>
        {tab === 'logistics' && (
          <Link href="/logistics/partners" className="text-xs font-bold text-brand-700 hover:underline">
            Public Partner Directory →
          </Link>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800">
          {notice}
        </div>
      )}

      {tab === 'payments' && canViewPayments ? (
        <div className="space-y-3 text-xs">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
            <p className="font-bold">
              {PROTECTED_PAYMENT_BRANDING} — Flag: {paymentsEnabled ? 'ENABLED (Sandbox)' : 'DISABLED (Safe Default)'}
            </p>
            <p className="mt-1">{PROTECTED_PAYMENT_NOTICE}</p>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink">Tracked Orders: {paymentOrders.length}</span>
            <button
              type="button"
              onClick={runReconcile}
              className="h-8 rounded-lg bg-ink px-3 font-bold text-white"
            >
              Run Daily Reconciliation
            </button>
          </div>
          {paymentOrders.map((o) => (
            <div key={o.id} className="flex items-center justify-between rounded-xl border border-surface-border bg-surface p-3">
              <span>
                <strong className="text-ink">{o.id}</strong> ({o.referenceType}) — {formatNaira(o.totalAmountNgn)}
              </span>
              <span className="rounded-full bg-white px-2.5 py-0.5 font-bold uppercase ring-1 ring-surface-border">
                {o.status}
              </span>
            </div>
          ))}
        </div>
      ) : tab === 'logistics' && canVerifyLogistics ? (
        partners.length === 0 ? (
          <p className="text-xs text-ink-muted">No logistics partner registrations submitted yet.</p>
        ) : (
          <div className="space-y-2.5">
            {partners.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface p-4 text-xs"
              >
                <div>
                  <p className="font-bold text-ink">
                    {p.companyName} ({p.status})
                  </p>
                  <p className="text-ink-muted">
                    CAC: {p.cacNumber} • Rep: {p.representativeName} • Insurance: {p.insurancePolicy}
                  </p>
                </div>
                <div className="flex gap-2">
                  {p.status !== 'APPROVED' && (
                    <button
                      type="button"
                      onClick={() => decidePartner(p.id, 'APPROVED')}
                      className="h-8 rounded-lg bg-brand-600 px-3 font-bold text-white"
                    >
                      Approve Partner
                    </button>
                  )}
                  {p.status !== 'REJECTED' && (
                    <button
                      type="button"
                      onClick={() => decidePartner(p.id, 'REJECTED')}
                      className="h-8 rounded-lg border border-red-200 bg-white px-3 font-bold text-red-700"
                    >
                      Reject
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <p className="text-xs text-ink-muted">
          Role permissions enforced server-side. Navigate to dedicated operational portals from the navigation bar when working live records.
        </p>
      )}
    </section>
  );
}
