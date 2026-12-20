'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Briefcase, PlusCircle } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import type { JobPost, JobPostStatus, JobQuote } from '@/lib/types';

type QuoteWithJob = JobQuote & { jobTitle: string; jobStatus: JobPostStatus };

export default function AccountJobsPage() {
  const { user, loading: authLoading } = useAuth();
  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [quotes, setQuotes] = useState<QuoteWithJob[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading || !user) return;
    fetch('/api/jobs?mine=1', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { jobs: [], quotes: [] }))
      .then((data) => {
        setJobs(data.jobs ?? []);
        setQuotes(data.quotes ?? []);
      })
      .finally(() => setLoading(false));
  }, [authLoading, user]);

  if (!authLoading && !user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-surface-border bg-white p-6 text-center shadow-card">
        <p className="font-display text-lg font-bold text-ink">Sign in to view your Jobs &amp; Quotes</p>
        <Link
          href="/account?next=/account/jobs"
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-bold text-white"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
            <Briefcase className="h-3.5 w-3.5" />
            Jobs &amp; Quotations Dashboard
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold text-ink">My Jobs &amp; Quotes</h1>
        </div>
        <div className="flex gap-2">
          <Link
            href="/post-job"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-accent-500 px-4 text-xs font-bold text-white"
          >
            <PlusCircle className="h-4 w-4" />
            Post a Job
          </Link>
          <Link
            href="/jobs"
            className="inline-flex h-10 items-center rounded-xl border border-surface-border bg-white px-4 text-xs font-bold text-ink"
          >
            Browse Open Jobs
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="h-40 animate-pulse rounded-3xl bg-white" />
      ) : (
        <>
          <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
            <h2 className="font-display text-lg font-bold text-ink">
              Posted &amp; Assigned Jobs ({jobs.length})
            </h2>
            {jobs.length === 0 ? (
              <p className="text-xs text-ink-muted">No posted or assigned jobs yet.</p>
            ) : (
              <div className="space-y-2.5">
                {jobs.map((j) => (
                  <Link
                    key={j.id}
                    href={`/jobs/${j.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface p-4 text-xs hover:border-brand-300"
                  >
                    <div>
                      <p className="font-bold text-ink">{j.title}</p>
                      <p className="text-ink-muted">
                        {j.city}, {j.state} • {j.quoteCount ?? 0} quote(s) • Updated{' '}
                        {formatRelativeTime(j.updatedAt)}
                      </p>
                    </div>
                    <span className="rounded-full bg-white px-2.5 py-0.5 font-bold uppercase ring-1 ring-surface-border">
                      {j.status}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
            <h2 className="font-display text-lg font-bold text-ink">
              Submitted Quotations ({quotes.length})
            </h2>
            {quotes.length === 0 ? (
              <p className="text-xs text-ink-muted">You have not quoted on any jobs yet.</p>
            ) : (
              <div className="space-y-2.5">
                {quotes.map((qt) => (
                  <Link
                    key={qt.id}
                    href={`/jobs/${qt.jobId}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface p-4 text-xs hover:border-brand-300"
                  >
                    <div>
                      <p className="font-bold text-ink">
                        {qt.jobTitle} — {formatNaira(qt.priceNgn)}
                      </p>
                      <p className="text-ink-muted">
                        Job status: {qt.jobStatus} • Duration: {qt.estimatedDuration}
                      </p>
                    </div>
                    <span className="rounded-full bg-brand-50 px-2.5 py-0.5 font-bold uppercase text-brand-800">
                      {qt.status}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
