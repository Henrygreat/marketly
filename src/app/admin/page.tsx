'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ShieldAlert, ShieldCheck, Trash2, UserX } from 'lucide-react';
import { formatRelativeTime } from '@/lib/format';
import type { ModerationAuditLog, ModerationReport } from '@/lib/types';
import { useAuth } from '@/components/AuthProvider';

type HydratedReport = ModerationReport & {
  reporterName: string;
  targetListingTitle: string | null;
  targetUserName: string | null;
  targetUserSuspended: boolean;
};

type HydratedAudit = ModerationAuditLog & {
  actorName: string;
};

export default function AdminModerationPage() {
  const { user, loading: authLoading } = useAuth();
  const [reports, setReports] = useState<HydratedReport[]>([]);
  const [auditLogs, setAuditLogs] = useState<HydratedAudit[]>([]);
  const [stats, setStats] = useState({
    openReports: 0,
    totalListings: 0,
    removedListings: 0,
    suspendedAccounts: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reasonNote, setReasonNote] = useState('Confirmed policy violation during review.');

  const loadModeration = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Moderator access required.');
      setReports(data.reports ?? []);
      setAuditLogs(data.auditLogs ?? []);
      setStats(data.stats);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load moderation dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading) loadModeration();
  }, [authLoading, loadModeration, user?.id]);

  async function runAction(payload: {
    action:
      | 'remove_listing'
      | 'restore_listing'
      | 'suspend_account'
      | 'unsuspend_account'
      | 'resolve_report'
      | 'dismiss_report';
    reportId?: string | null;
    targetListingId?: string | null;
    targetUserId?: string | null;
  }) {
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        reason: reasonNote.trim() || 'Moderator action taken',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Moderation action failed.');
      return;
    }
    setReports(data.reports ?? []);
    setAuditLogs(data.auditLogs ?? []);
    setStats(data.stats);
  }

  if (loading || authLoading) {
    return <div className="h-48 animate-pulse rounded-3xl bg-white" />;
  }

  if (error) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-red-200 bg-white p-6 text-center shadow-card">
        <ShieldAlert className="mx-auto h-10 w-10 text-red-600" />
        <h1 className="mt-3 font-display text-xl font-bold text-ink">Moderator Access Only</h1>
        <p className="mt-1 text-sm text-red-700">{error}</p>
        <Link
          href="/account"
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white"
        >
          Switch Account
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">
            Trust &amp; Moderation Dashboard
          </h1>
          <p className="text-sm text-ink-muted">
            Review reports, remove unsafe listings, suspend accounts, and inspect the audit trail.
          </p>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-surface-border bg-white p-4 shadow-card">
          <p className="text-xs font-medium text-ink-muted">Open Reports</p>
          <p className="mt-1 text-2xl font-extrabold text-accent-600">{stats.openReports}</p>
        </div>
        <div className="rounded-2xl border border-surface-border bg-white p-4 shadow-card">
          <p className="text-xs font-medium text-ink-muted">Total Listings</p>
          <p className="mt-1 text-2xl font-extrabold text-ink">{stats.totalListings}</p>
        </div>
        <div className="rounded-2xl border border-surface-border bg-white p-4 shadow-card">
          <p className="text-xs font-medium text-ink-muted">Removed Listings</p>
          <p className="mt-1 text-2xl font-extrabold text-red-700">{stats.removedListings}</p>
        </div>
        <div className="rounded-2xl border border-surface-border bg-white p-4 shadow-card">
          <p className="text-xs font-medium text-ink-muted">Suspended Accounts</p>
          <p className="mt-1 text-2xl font-extrabold text-red-700">{stats.suspendedAccounts}</p>
        </div>
      </div>

      {/* Audit Reason Input */}
      <div className="rounded-2xl border border-surface-border bg-white p-4 shadow-card">
        <label className="mb-1 block text-xs font-bold text-ink">
          Moderation Reason (logged in audit trail)
        </label>
        <input
          type="text"
          value={reasonNote}
          onChange={(e) => setReasonNote(e.target.value)}
          className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
        />
      </div>

      {/* Reports Queue */}
      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">Submitted Reports</h2>
        {reports.length === 0 ? (
          <p className="rounded-2xl bg-surface p-6 text-center text-sm text-ink-muted">
            No reports submitted yet.
          </p>
        ) : (
          <div className="space-y-3">
            {reports.map((rep) => (
              <div
                key={rep.id}
                className="space-y-2.5 rounded-2xl border border-surface-border bg-surface p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-accent-50 px-2.5 py-0.5 text-[11px] font-bold uppercase text-accent-700">
                      {rep.targetType}
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold uppercase text-ink">
                      {rep.status}
                    </span>
                  </div>
                  <span className="text-xs text-ink-subtle">
                    Reported by {rep.reporterName} • {formatRelativeTime(rep.createdAt)}
                  </span>
                </div>

                <p className="text-sm font-bold text-ink">{rep.reason}</p>
                {rep.details && <p className="text-xs text-ink-muted">{rep.details}</p>}

                <div className="flex flex-wrap gap-3 text-xs text-ink-muted">
                  {rep.targetListingTitle && (
                    <span>
                      Listing: <strong className="text-ink">{rep.targetListingTitle}</strong>
                    </span>
                  )}
                  {rep.targetUserName && (
                    <span>
                      Account: <strong className="text-ink">{rep.targetUserName}</strong>{' '}
                      {rep.targetUserSuspended ? '(Suspended)' : ''}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {rep.targetListingId && (
                    <button
                      type="button"
                      onClick={() =>
                        runAction({
                          action: 'remove_listing',
                          reportId: rep.id,
                          targetListingId: rep.targetListingId,
                          targetUserId: rep.targetUserId,
                        })
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove Listing
                    </button>
                  )}

                  {rep.targetUserId && !rep.targetUserSuspended && (
                    <button
                      type="button"
                      onClick={() =>
                        runAction({
                          action: 'suspend_account',
                          reportId: rep.id,
                          targetUserId: rep.targetUserId,
                        })
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-ink px-3 text-xs font-semibold text-white"
                    >
                      <UserX className="h-3.5 w-3.5" />
                      Suspend Account
                    </button>
                  )}

                  {rep.targetUserId && rep.targetUserSuspended && (
                    <button
                      type="button"
                      onClick={() =>
                        runAction({
                          action: 'unsuspend_account',
                          reportId: rep.id,
                          targetUserId: rep.targetUserId,
                        })
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Unsuspend Account
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      runAction({
                        action: 'dismiss_report',
                        reportId: rep.id,
                      })
                    }
                    className="h-8 rounded-lg border border-surface-border bg-white px-3 text-xs font-semibold text-ink-muted"
                  >
                    Dismiss Report
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Audit Trail */}
      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">Moderation Audit Trail</h2>
        {auditLogs.length === 0 ? (
          <p className="rounded-2xl bg-surface p-6 text-center text-sm text-ink-muted">
            No moderation actions recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-surface-border text-ink-muted">
                  <th className="py-2 pr-3 font-semibold">When</th>
                  <th className="py-2 pr-3 font-semibold">Moderator</th>
                  <th className="py-2 pr-3 font-semibold">Action</th>
                  <th className="py-2 pr-3 font-semibold">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-3 text-ink-subtle">
                      {formatRelativeTime(log.createdAt)}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-ink">{log.actorName}</td>
                    <td className="py-2.5 pr-3">
                      <span className="rounded-md bg-surface-muted px-2 py-0.5 font-mono text-[11px] text-ink">
                        {log.action}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-ink-muted">{log.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
