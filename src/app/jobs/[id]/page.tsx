'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  MapPin,
  MessageSquare,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import { getServiceCategoryLabel, NON_PAYMENT_AGREEMENT_NOTICE } from '@/lib/jobs-services';
import type { JobPost, JobQuote, JobStatusHistoryEntry, ServiceReview } from '@/lib/types';

export default function JobDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();

  const [job, setJob] = useState<JobPost | null>(null);
  const [quotes, setQuotes] = useState<JobQuote[]>([]);
  const [history, setHistory] = useState<JobStatusHistoryEntry[]>([]);
  const [reviews, setReviews] = useState<ServiceReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Provider quotation form
  const [quotePrice, setQuotePrice] = useState('');
  const [quoteDuration, setQuoteDuration] = useState('2-3 days');
  const [quoteStart, setQuoteStart] = useState('');
  const [quoteMessage, setQuoteMessage] = useState('');
  const [submittingQuote, setSubmittingQuote] = useState(false);

  // Review form (unlocked when COMPLETED)
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  const loadJob = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/jobs/${params.id}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Job post not found.');
      setJob(data.job);
      setQuotes(data.quotes ?? []);
      setHistory(data.history ?? []);
      setReviews(data.reviews ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load job.');
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    loadJob();
  }, [loadJob, user?.id]);

  async function handleSubmitQuote(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      router.push(`/account?next=/jobs/${params.id}`);
      return;
    }
    setSubmittingQuote(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/jobs/${params.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit_quote',
          priceNgn: Number(quotePrice),
          estimatedDuration: quoteDuration,
          proposedStartDate: quoteStart || null,
          message: quoteMessage,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit quotation.');
      setJob(data.job);
      setQuotes(data.quotes ?? []);
      setHistory(data.history ?? []);
      setNotice('Quotation submitted cleanly.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Quotation submission failed.');
    } finally {
      setSubmittingQuote(false);
    }
  }

  async function handleQuoteAction(
    quoteId: string,
    action: 'accept' | 'shortlist' | 'request_revision' | 'decline' | 'withdraw',
    note?: string
  ) {
    setNotice(null);
    const res = await fetch(`/api/jobs/quotes/${quoteId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, note }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Quotation action failed.');
      return;
    }
    setJob(data.job);
    setQuotes(data.quotes ?? []);
    setHistory(data.history ?? []);
    setNotice(
      action === 'accept'
        ? 'Quotation accepted atomically. Competing quotes declined and provider assigned.'
        : `Quotation updated (${action.replace(/_/g, ' ')}).`
    );
  }

  async function handleStatusTransition(nextStatus: string, note = '') {
    setNotice(null);
    const res = await fetch(`/api/jobs/${params.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'transition_status',
        nextStatus,
        note,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Status transition failed.');
      return;
    }
    setJob(data.job);
    setQuotes(data.quotes ?? []);
    setHistory(data.history ?? []);
    setNotice(`Job status updated to ${nextStatus}.`);
  }

  async function openJobChat(recipientId: string) {
    if (!job || !user) {
      router.push(`/account?next=/jobs/${params.id}`);
      return;
    }
    const res = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipientId,
        contextType: 'JOB_POST',
        contextId: job.id,
        contextTitle: job.title,
        initialMessage: `Discussing job: "${job.title}".`,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Could not open job conversation.');
      return;
    }
    router.push(`/inbox/${data.conversation.conversation.id}`);
  }

  async function handleSubmitReview(e: React.FormEvent, targetUserId: string) {
    e.preventDefault();
    if (!job) return;
    const res = await fetch('/api/service-reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contextType: 'JOB',
        jobId: job.id,
        targetUserId,
        rating: reviewRating,
        comment: reviewComment,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Could not save review.');
      return;
    }
    setReviewComment('');
    setNotice('Verified job review saved.');
    await loadJob();
  }

  if (loading) return <div className="h-64 animate-pulse rounded-3xl bg-white" />;
  if (error || !job) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-red-200 bg-white p-6 text-center">
        <p className="text-sm font-semibold text-red-700">{error || 'Job post not found.'}</p>
        <Link href="/jobs" className="mt-3 inline-block text-xs font-bold text-brand-700">
          ← Back to Open Jobs
        </Link>
      </div>
    );
  }

  const isCustomer = Boolean(user && user.id === job.customerId);
  const acceptedQuote = quotes.find((q) => q.id === job.acceptedQuoteId || q.status === 'ACCEPTED');
  const isAssignedProvider = Boolean(
    user && acceptedQuote && acceptedQuote.providerUserId === user.id
  );
  const myQuote = quotes.find((q) => user && q.providerUserId === user.id);
  const canSubmitOrRevise =
    !isCustomer &&
    ['OPEN', 'QUOTING'].includes(job.status) &&
    (!myQuote || myQuote.status === 'REVISION_REQUESTED' || myQuote.status === 'PENDING');
  const myAlreadyReviewed = Boolean(user && reviews.some((r) => r.reviewerId === user.id));
  const reviewTargetUserId = isCustomer
    ? acceptedQuote?.providerUserId
    : isAssignedProvider
      ? job.customerId
      : undefined;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link
        href="/jobs"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Open Jobs
      </Link>

      {notice && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs font-semibold text-brand-800">
          {notice}
        </div>
      )}

      {/* Job Header Card */}
      <div className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="rounded-full bg-brand-50 px-3 py-1 text-brand-800">
                {getServiceCategoryLabel(job.category)}
              </span>
              <span className="rounded-full bg-ink px-3 py-1 text-white">{job.status}</span>
              <span className="rounded-full bg-accent-50 px-3 py-1 uppercase text-accent-700">
                {job.urgency} urgency
              </span>
            </div>
            <h1 className="mt-3 font-display text-2xl font-bold text-ink sm:text-3xl">
              {job.title}
            </h1>
            <div className="mt-2 flex flex-wrap gap-4 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-brand-600" />
                {job.area ? `${job.area}, ` : ''}
                {job.city}, {job.state} ({job.workMode.replace('_', ' ')})
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                Posted {formatRelativeTime(job.createdAt)}
              </span>
            </div>
          </div>

          <div className="rounded-2xl bg-surface p-4 text-right text-xs">
            <p className="text-ink-subtle">Customer Budget</p>
            <p className="mt-1 text-base font-extrabold text-brand-700">
              {job.budgetType === 'quote'
                ? 'Request Quotes'
                : job.budgetType === 'fixed' && job.budgetMinNgn
                  ? formatNaira(job.budgetMinNgn)
                  : `${formatNaira(job.budgetMinNgn || 0)} – ${formatNaira(job.budgetMaxNgn || 0)}`}
            </p>
          </div>
        </div>

        <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-ink-muted">
          {job.description}
        </p>

        {job.requiredSkills.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {job.requiredSkills.map((sk) => (
              <span key={sk} className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs text-ink">
                {sk}
              </span>
            ))}
          </div>
        )}

        {/* Lifecycle Controls */}
        {(isCustomer || isAssignedProvider) && (
          <div className="mt-5 flex flex-wrap gap-2 border-t border-surface-border pt-4">
            {isAssignedProvider && job.status === 'ASSIGNED' && (
              <button
                type="button"
                onClick={() => handleStatusTransition('IN_PROGRESS', 'Provider started work')}
                className="inline-flex h-9 items-center rounded-xl bg-brand-600 px-4 text-xs font-bold text-white"
              >
                Start Work (Mark In Progress)
              </button>
            )}
            {isAssignedProvider && job.status === 'IN_PROGRESS' && (
              <button
                type="button"
                onClick={() =>
                  handleStatusTransition('COMPLETION_REQUESTED', 'Provider requested completion sign-off')
                }
                className="inline-flex h-9 items-center rounded-xl bg-brand-600 px-4 text-xs font-bold text-white"
              >
                Request Completion Sign-off
              </button>
            )}
            {isCustomer && ['COMPLETION_REQUESTED', 'IN_PROGRESS'].includes(job.status) && (
              <button
                type="button"
                onClick={() => handleStatusTransition('COMPLETED', 'Customer confirmed completion')}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white"
              >
                <CheckCircle2 className="h-4 w-4" />
                Confirm Job Completed
              </button>
            )}
            {isCustomer && ['OPEN', 'QUOTING', 'ASSIGNED'].includes(job.status) && (
              <button
                type="button"
                onClick={() => handleStatusTransition('CANCELLED', 'Cancelled by customer')}
                className="inline-flex h-9 items-center rounded-xl border border-red-200 bg-white px-4 text-xs font-bold text-red-700"
              >
                Cancel Job
              </button>
            )}
            {(isCustomer || isAssignedProvider) &&
              ['ASSIGNED', 'IN_PROGRESS', 'COMPLETION_REQUESTED'].includes(job.status) && (
                <button
                  type="button"
                  onClick={() => handleStatusTransition('DISPUTED', 'Dispute raised in job workflow')}
                  className="inline-flex h-9 items-center rounded-xl border border-amber-300 bg-amber-50 px-4 text-xs font-bold text-amber-800"
                >
                  Flag Dispute
                </button>
              )}
          </div>
        )}
      </div>

      {/* Explicit Non-Payment Notice */}
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-950">
        {NON_PAYMENT_AGREEMENT_NOTICE}
      </div>

      {/* Quotes List (Customer compares / Provider views own quote) */}
      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">
          {isCustomer ? `Submitted Quotations (${quotes.length})` : 'Your Quotation Status'}
        </h2>
        {quotes.length === 0 ? (
          <p className="text-xs text-ink-muted">
            {isCustomer
              ? 'No quotations submitted yet. Verified providers in this category will see your open job.'
              : 'You have not submitted a quotation for this job yet.'}
          </p>
        ) : (
          <div className="space-y-3">
            {quotes.map((qt) => (
              <div
                key={qt.id}
                className={`space-y-2.5 rounded-2xl border p-4 text-xs ${
                  qt.status === 'ACCEPTED'
                    ? 'border-brand-400 bg-brand-50/40'
                    : 'border-surface-border bg-surface'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-ink">
                      {qt.provider?.user?.fullName || qt.provider?.headline || 'Service Provider'} —{' '}
                      <span className="text-brand-700">{formatNaira(qt.priceNgn)}</span>
                    </p>
                    <p className="text-ink-muted">
                      Est. Duration: {qt.estimatedDuration}{' '}
                      {qt.proposedStartDate ? `• Start: ${qt.proposedStartDate}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {qt.provider?.user?.verifiedProvider && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                        <ShieldCheck className="h-3 w-3" />
                        Verified Provider
                      </span>
                    )}
                    <span className="rounded-full bg-white px-2.5 py-0.5 font-bold uppercase ring-1 ring-surface-border">
                      {qt.status}
                    </span>
                  </div>
                </div>

                <p className="text-ink">{qt.message}</p>
                {qt.revisionNote && (
                  <p className="rounded-lg bg-amber-50 px-3 py-1.5 text-amber-900">
                    Revision note: {qt.revisionNote}
                  </p>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {isCustomer && ['PENDING', 'SHORTLISTED', 'REVISION_REQUESTED'].includes(qt.status) && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleQuoteAction(qt.id, 'accept')}
                        className="h-8 rounded-lg bg-brand-600 px-3 font-bold text-white"
                      >
                        Accept Quote &amp; Assign
                      </button>
                      {qt.status !== 'SHORTLISTED' && (
                        <button
                          type="button"
                          onClick={() => handleQuoteAction(qt.id, 'shortlist')}
                          className="h-8 rounded-lg border border-brand-200 bg-white px-3 font-semibold text-brand-800"
                        >
                          Shortlist
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          handleQuoteAction(
                            qt.id,
                            'request_revision',
                            'Please clarify material breakdown and start schedule.'
                          )
                        }
                        className="h-8 rounded-lg border border-surface-border bg-white px-3 font-semibold text-ink"
                      >
                        Request Revision
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuoteAction(qt.id, 'decline')}
                        className="h-8 rounded-lg border border-red-200 bg-white px-3 font-semibold text-red-700"
                      >
                        Decline
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      openJobChat(isCustomer ? qt.providerUserId : job.customerId)
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-surface-border bg-white px-3 font-semibold text-ink hover:bg-surface-muted"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-brand-600" />
                    Discuss in Inbox
                  </button>
                  {!isCustomer &&
                    user?.id === qt.providerUserId &&
                    ['PENDING', 'SHORTLISTED', 'REVISION_REQUESTED'].includes(qt.status) && (
                      <button
                        type="button"
                        onClick={() => handleQuoteAction(qt.id, 'withdraw')}
                        className="h-8 rounded-lg border border-red-200 bg-white px-3 font-semibold text-red-700"
                      >
                        Withdraw Quote
                      </button>
                    )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Provider Quote Form */}
      {canSubmitOrRevise && (
        <form
          onSubmit={handleSubmitQuote}
          className="space-y-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-ink">
              {myQuote ? 'Update Your Quotation' : 'Submit a Quotation'}
            </h2>
            <Link href="/account/provider" className="text-xs font-semibold text-brand-700 hover:underline">
              Configure Provider Profile →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Quote Amount (₦)</label>
              <input
                type="number"
                required
                min={500}
                value={quotePrice}
                onChange={(e) => setQuotePrice(e.target.value)}
                placeholder="45000"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Estimated Duration</label>
              <input
                type="text"
                required
                value={quoteDuration}
                onChange={(e) => setQuoteDuration(e.target.value)}
                placeholder="e.g. 2 days"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Proposed Start Date</label>
              <input
                type="date"
                value={quoteStart}
                onChange={(e) => setQuoteStart(e.target.value)}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-ink">
              Scope Proposal &amp; Inclusions
            </label>
            <textarea
              required
              rows={3}
              minLength={10}
              value={quoteMessage}
              onChange={(e) => setQuoteMessage(e.target.value)}
              placeholder="Explain what is included, materials/labour breakdown, and warranty terms..."
              className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submittingQuote}
            className="inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {submittingQuote ? 'Sending...' : myQuote ? 'Submit Revised Quote' : 'Send Quotation'}
          </button>
        </form>
      )}

      {/* Post-Completion Verified Review */}
      {job.status === 'COMPLETED' && (
        <section className="space-y-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <h2 className="font-display text-lg font-bold text-ink">
            Verified Completed-Job Reviews ({reviews.length})
          </h2>
          {reviewTargetUserId && !myAlreadyReviewed && (
            <form
              onSubmit={(e) => handleSubmitReview(e, reviewTargetUserId)}
              className="space-y-3 rounded-2xl border border-brand-200 bg-brand-50/40 p-4"
            >
              <div className="flex items-center gap-3 text-xs">
                <label className="font-bold text-ink">Rating:</label>
                <select
                  value={reviewRating}
                  onChange={(e) => setReviewRating(Number(e.target.value))}
                  className="h-8 rounded-lg border border-surface-border bg-white px-2"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} Star{n > 1 ? 's' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={2}
                required
                minLength={5}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Share an honest review of workmanship, communication, and punctuality..."
                className="w-full rounded-xl border border-surface-border bg-white p-3 text-xs"
              />
              <button
                type="submit"
                className="inline-flex h-9 items-center rounded-xl bg-brand-600 px-4 text-xs font-bold text-white"
              >
                Submit Verified Job Review
              </button>
            </form>
          )}

          {reviews.map((r) => (
            <div key={r.id} className="rounded-2xl border border-surface-border bg-surface p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-ink">
                  {r.reviewerName || 'Verified Party'} ({r.reviewerRole})
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-amber-600">
                  <Star className="h-3.5 w-3.5 fill-amber-400" />
                  {r.rating}/5
                </span>
              </div>
              <p className="mt-1 text-ink-muted">{r.comment}</p>
            </div>
          ))}
        </section>
      )}

      {/* Status History */}
      {history.length > 0 && (
        <section className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
          <h2 className="font-display text-base font-bold text-ink">Job Status Timeline</h2>
          <div className="mt-3 space-y-2 text-xs">
            {history.map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-border pb-2 last:border-0">
                <span>
                  <strong className="text-ink">{h.toStatus}</strong>
                  {h.fromStatus ? ` (from ${h.fromStatus})` : ''} — {h.note}
                </span>
                <span className="text-ink-subtle">{formatRelativeTime(h.createdAt)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
