'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Briefcase, Clock, MapPin, PlusCircle, Search } from 'lucide-react';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import { getServiceCategoryLabel, SERVICE_CATEGORIES } from '@/lib/jobs-services';
import { NIGERIA_LOCATIONS } from '@/lib/nigeria';
import type { JobPost } from '@/lib/types';

export default function OpenJobsPage() {
  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [urgency, setUrgency] = useState('');

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (category) qs.set('category', category);
      if (stateFilter) qs.set('state', stateFilter);
      if (urgency) qs.set('urgency', urgency);
      const res = await fetch(`/api/jobs?${qs.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setJobs(data.jobs ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [category, q, stateFilter, urgency]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
            <Briefcase className="h-3.5 w-3.5" />
            Rundjob Open Jobs Marketplace
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold text-ink sm:text-3xl">
            Open Jobs &amp; Project Leads
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Verified professionals can compare requirements and submit structured ₦ quotations.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/post-job"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent-500 px-4 text-xs font-bold text-white hover:bg-accent-600"
          >
            <PlusCircle className="h-4 w-4" />
            Post a Job
          </Link>
          <Link
            href="/account/jobs"
            className="inline-flex h-10 items-center rounded-xl border border-surface-border bg-white px-4 text-xs font-bold text-ink"
          >
            My Jobs &amp; Quotes
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-3xl border border-surface-border bg-white p-4 shadow-card sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-subtle" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search job title, skill, city..."
            className="h-10 w-full rounded-xl border border-surface-border bg-surface pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
        >
          <option value="">All Job Categories</option>
          {SERVICE_CATEGORIES.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.label}
            </option>
          ))}
        </select>
        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
        >
          <option value="">All Nigerian States</option>
          {NIGERIA_LOCATIONS.map((st) => (
            <option key={st.state} value={st.state}>
              {st.state}
            </option>
          ))}
        </select>
        <select
          value={urgency}
          onChange={(e) => setUrgency(e.target.value)}
          className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
        >
          <option value="">Any Urgency</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Flexible / Low</option>
        </select>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-3xl bg-white" />
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center">
          <p className="font-display text-lg font-bold text-ink">No matching open jobs</p>
          <p className="mt-1 text-sm text-ink-muted">
            Check back soon or create a job post to invite quotations from nearby specialists.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => (
            <Link
              key={job.id}
              href={`/jobs/${job.id}`}
              className="block rounded-3xl border border-surface-border bg-white p-5 shadow-card transition hover:border-brand-300"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                    <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-brand-800">
                      {getServiceCategoryLabel(job.category)}
                    </span>
                    <span className="rounded-full bg-surface-muted px-2.5 py-0.5 uppercase text-ink-muted">
                      {job.status}
                    </span>
                    <span className="rounded-full bg-accent-50 px-2.5 py-0.5 uppercase text-accent-700">
                      {job.urgency} urgency
                    </span>
                  </div>
                  <h2 className="mt-2 font-display text-lg font-bold text-ink">{job.title}</h2>
                  <p className="mt-1 line-clamp-2 text-xs text-ink-muted">{job.description}</p>
                </div>

                <div className="text-right text-xs">
                  <p className="text-sm font-extrabold text-brand-700">
                    {job.budgetType === 'quote'
                      ? 'Open to Quotes'
                      : job.budgetType === 'fixed' && job.budgetMinNgn
                        ? formatNaira(job.budgetMinNgn)
                        : `${formatNaira(job.budgetMinNgn || 0)} – ${formatNaira(job.budgetMaxNgn || 0)}`}
                  </p>
                  <p className="mt-1 text-ink-muted">{job.quoteCount ?? 0} quote(s)</p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-surface-border pt-3 text-xs text-ink-muted">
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
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
