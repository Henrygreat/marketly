'use client';

import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Eye, MessageSquare, MousePointerClick, Share2, Sparkles } from 'lucide-react';
import type { BoostRequest } from '@/lib/advertising';
import { formatNaira, formatRelativeTime } from '@/lib/format';

export function OwnerBoostPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const [boosts, setBoosts] = useState<BoostRequest[]>([]);
  const [shareStats, setShareStats] = useState<
    Record<string, { shareTaps: number; sharedVisits: number }>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadBoosts = useCallback(async () => {
    const res = await fetch('/api/advertising/boosts?scope=mine', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      setBoosts(data.boosts ?? []);
      setShareStats(data.shareStats ?? {});
    }
  }, []);

  useEffect(() => {
    loadBoosts();
  }, [loadBoosts, refreshKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const boostPaidId = params.get('boost_paid');
    const sessionId = params.get('session_id');
    const boostCancelled = params.get('boost_cancelled');

    if (boostPaidId && sessionId) {
      setBusyId(boostPaidId);
      fetch(`/api/advertising/boosts/${encodeURIComponent(boostPaidId)}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify_stripe_session', sessionId }),
      })
        .then(async (res) => {
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not confirm Stripe payment.');
          setNotice(`Stripe payment confirmed! Boost is now ${data.boost.status}.`);
          await loadBoosts();
        })
        .catch((err) => {
          setNotice(err instanceof Error ? err.message : 'Unable to verify Stripe payment.');
        })
        .finally(() => {
          setBusyId(null);
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete('boost_paid');
          cleanUrl.searchParams.delete('session_id');
          window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search);
        });
    } else if (boostCancelled) {
      setNotice('Stripe checkout was cancelled. You can resume payment below anytime.');
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('boost_cancelled');
      window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search);
    }
  }, [loadBoosts]);

  async function handlePayAndVerify(boost: BoostRequest) {
    setBusyId(boost.id);
    setNotice(null);
    try {
      const initRes = await fetch(`/api/advertising/boosts/${boost.id}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'initiate' }),
      });
      const session = await initRes.json();
      if (!initRes.ok) throw new Error(session.error || 'Could not initiate payment.');

      if (session.provider === 'stripe' && session.checkoutUrl) {
        window.location.assign(session.checkoutUrl);
        return;
      }

      const verifyRes = await fetch(`/api/advertising/boosts/${boost.id}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          orderRef: session.orderRef,
          amountNgn: session.amountNgn,
          currency: session.currency,
          idempotencyKey: `ui_${boost.id}_${session.orderRef}`,
          provider: session.provider,
          signature: session.sandboxSignature ?? undefined,
        }),
      });
      const verified = await verifyRes.json();
      if (!verifyRes.ok) throw new Error(verified.error || 'Payment verification failed.');
      setNotice(`Payment verified! Boost is now ${verified.boost.status}.`);
      await loadBoosts();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Payment error.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleResubmit(boostId: string) {
    setBusyId(boostId);
    setNotice(null);
    try {
      const res = await fetch('/api/advertising/boosts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resubmit', boostId }),
      });
      if (res.ok) {
        setNotice('Resubmitted boost request for review.');
        await loadBoosts();
      }
    } finally {
      setBusyId(null);
    }
  }

  if (boosts.length === 0) return null;

  return (
    <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <Sparkles className="h-5 w-5 text-accent-500" />
            Paid Boosts &amp; Promotion Performance ({boosts.length})
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Approved boosts are paid securely via Stripe Checkout (Marketly never stores card numbers).
          </p>
        </div>
      </div>
      {notice && (
        <div className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800">
          {notice}
        </div>
      )}
      <div className="space-y-3">
        {boosts.map((b) => {
          const share = shareStats[b.targetId] ?? { shareTaps: 0, sharedVisits: 0 };
          return (
            <div
              key={b.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface p-4 text-xs"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-ink">
                    {b.packageNameSnapshot} • {formatNaira(b.agreedPriceNgn)} ({b.agreedDurationDays}d)
                  </span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold uppercase ring-1 ring-surface-border">
                    {b.status}
                  </span>
                </div>
                <p className="text-ink-muted">
                  Target: {b.targetType} ({b.targetId}) • Submitted {formatRelativeTime(b.createdAt)}
                  {b.endsAt ? ` • Ends ${new Date(b.endsAt).toLocaleDateString('en-NG')}` : ''}
                </p>
                {b.pausedReason && (
                  <p className="font-medium text-amber-800">
                    Clock paused: {b.pausedReason}
                    {b.remainingSeconds ? ` (~${Math.ceil(b.remainingSeconds / 3600)}h saved)` : ''}
                  </p>
                )}
                {b.adminNote && (
                  <p className="font-medium text-ink">Reviewer: {b.adminNote}</p>
                )}
                <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <Eye className="h-3 w-3" /> {b.impressionsCount} impressions
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MousePointerClick className="h-3 w-3" /> {b.opensCount} post opens
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="h-3 w-3" /> {b.enquiriesCount} enquiries
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Share2 className="h-3 w-3" /> {share.shareTaps} shares / {share.sharedVisits} link visits
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {['APPROVED_AWAITING_PAYMENT', 'PAYMENT_PENDING'].includes(b.status) && (
                  <button
                    type="button"
                    disabled={busyId === b.id}
                    onClick={() => handlePayAndVerify(b)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 font-bold text-white hover:bg-brand-700 disabled:opacity-60"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    {busyId === b.id ? 'Processing...' : `Pay ${formatNaira(b.agreedPriceNgn)}`}
                  </button>
                )}
                {b.status === 'CHANGES_REQUESTED' && (
                  <button
                    type="button"
                    disabled={busyId === b.id}
                    onClick={() => handleResubmit(b.id)}
                    className="inline-flex h-9 items-center rounded-xl bg-ink px-3.5 font-bold text-white"
                  >
                    Resubmit for Review
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
