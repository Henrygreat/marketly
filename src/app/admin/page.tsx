'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Award,
  CheckCircle2,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  UserX,
} from 'lucide-react';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import { getRoleLabel } from '@/lib/rbac';
import type {
  AdminUserSummary,
  Listing,
  ModerationAppeal,
  ModerationAuditLog,
  ModerationReport,
  Permission,
  UserRole,
  VerificationBadgeType,
} from '@/lib/types';
import { useAuth } from '@/components/AuthProvider';
import { AdminDomainOperations } from '@/components/AdminDomainOperations';
import { AdminTeamPanel } from '@/components/AdminTeamPanel';
import { AdminAdvertisingPanel } from '@/components/AdminAdvertisingPanel';

type AdminTabId =
  | 'overview'
  | 'verification'
  | 'listings'
  | 'advertising'
  | 'services'
  | 'jobs'
  | 'logistics'
  | 'shipments'
  | 'abroad'
  | 'payments'
  | 'disputes'
  | 'reports'
  | 'appeals'
  | 'audit'
  | 'team';

const ADMIN_TABS: Array<{ id: AdminTabId | 'users_link'; label: string; href?: string; perm?: Permission }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'users_link', label: 'Users', href: '/admin/users' },
  { id: 'verification', label: 'Verification' },
  { id: 'listings', label: 'Product Listings' },
  { id: 'advertising', label: 'Advertising', perm: 'promotions.manage' },
  { id: 'services', label: 'Services' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'logistics', label: 'Logistics Partners' },
  { id: 'shipments', label: 'Shipments' },
  { id: 'abroad', label: 'Marketly Abroad' },
  { id: 'payments', label: 'Payments' },
  { id: 'disputes', label: 'Disputes' },
  { id: 'reports', label: 'Reports' },
  { id: 'appeals', label: 'Appeals' },
  { id: 'audit', label: 'Audit Log' },
  { id: 'team', label: 'Team & Permissions', perm: 'admins.manage' },
];

type HydratedReport = ModerationReport & {
  reporterName: string;
  targetListingTitle: string | null;
  targetUserName: string | null;
  targetUserSuspended: boolean;
};

type HydratedPendingListing = Listing & {
  sellerName: string;
};

type HydratedAudit = ModerationAuditLog & {
  actorName: string;
};

export default function AdminModerationPage() {
  const { user, loading: authLoading } = useAuth();
  const [actorRole, setActorRole] = useState<UserRole>('USER');
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [verificationQueue, setVerificationQueue] = useState<AdminUserSummary[]>([]);
  const [reports, setReports] = useState<HydratedReport[]>([]);
  const [pendingListings, setPendingListings] = useState<HydratedPendingListing[]>([]);
  const [appeals, setAppeals] = useState<ModerationAppeal[]>([]);
  const [auditLogs, setAuditLogs] = useState<HydratedAudit[]>([]);
  const [stats, setStats] = useState({
    openReports: 0,
    pendingReviews: 0,
    openAppeals: 0,
    totalListings: 0,
    removedListings: 0,
    suspendedAccounts: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reasonNote, setReasonNote] = useState('Confirmed policy review.');
  const [activeTab, setActiveTab] = useState<AdminTabId>('overview');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    if (tabParam === 'team' || window.location.hash === '#settings') {
      setActiveTab('team');
    } else if (
      tabParam &&
      ADMIN_TABS.some((t) => !t.href && t.id === tabParam)
    ) {
      setActiveTab(tabParam as AdminTabId);
    }
  }, []);

  const showSection = (tab: AdminTabId) => activeTab === 'overview' || activeTab === tab;

  const can = useCallback(
    (perm: Permission) => permissions.includes(perm),
    [permissions]
  );

  const applyResponseData = useCallback((data: Record<string, unknown>) => {
    setActorRole((data.actorRole as UserRole) ?? 'USER');
    setPermissions((data.permissions as Permission[]) ?? []);
    setUsers((data.users as AdminUserSummary[]) ?? []);
    setVerificationQueue((data.verificationQueue as AdminUserSummary[]) ?? []);
    setReports((data.reports as HydratedReport[]) ?? []);
    setPendingListings((data.pendingListings as HydratedPendingListing[]) ?? []);
    setAppeals((data.appeals as ModerationAppeal[]) ?? []);
    setAuditLogs((data.auditLogs as HydratedAudit[]) ?? []);
    if (data.stats) {
      setStats(
        data.stats as {
          openReports: number;
          pendingReviews: number;
          openAppeals: number;
          totalListings: number;
          removedListings: number;
          suspendedAccounts: number;
        }
      );
    }
  }, []);

  const loadModeration = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Administrative access required.');
      applyResponseData(data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load administration console.');
    } finally {
      setLoading(false);
    }
  }, [applyResponseData]);

  useEffect(() => {
    if (!authLoading) loadModeration();
  }, [authLoading, loadModeration, user?.id]);

  async function runAction(payload: {
    action:
      | 'remove_listing'
      | 'restore_listing'
      | 'approve_listing'
      | 'suspend_account'
      | 'unsuspend_account'
      | 'resolve_report'
      | 'dismiss_report'
      | 'promote_listing'
      | 'unpromote_listing'
      | 'external_verify'
      | 'external_revoke'
      | 'review_verification'
      | 'resolve_appeal';
    reportId?: string | null;
    appealId?: string | null;
    appealDecision?: 'approved' | 'rejected';
    targetListingId?: string | null;
    targetUserId?: string | null;
  }) {
    setActionError(null);
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        reason: reasonNote.trim() || 'Administrative action taken',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setActionError(data.error || 'Administrative action failed.');
      return;
    }
    applyResponseData(data);
  }

  async function runBadgeDecision(targetUserId: string, badgeType: VerificationBadgeType, grant: boolean) {
    setActionError(null);
    const res = await fetch('/api/admin/verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUserId,
        badgeType,
        grant,
        reason: reasonNote.trim() || 'Administrative verification review.',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setActionError(data.error || 'Verification update failed.');
      return;
    }
    await loadModeration();
  }

  if (loading || authLoading) {
    return <div className="h-48 animate-pulse rounded-3xl bg-white" />;
  }

  if (error) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-red-200 bg-white p-6 text-center shadow-card">
        <ShieldAlert className="mx-auto h-10 w-10 text-red-600" />
        <h1 className="mt-3 font-display text-xl font-bold text-ink">Staff Access Only</h1>
        <p className="mt-1 text-sm text-red-700">{error}</p>
        <Link
          href="/account?next=/admin"
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white"
        >
          {user ? 'Switch Account' : 'Sign In as Administrator'}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">
              Trust, Moderation &amp; Operations Console
            </h1>
            <span className="rounded-full bg-brand-50 px-3 py-0.5 text-xs font-bold text-brand-800 ring-1 ring-brand-200">
              {getRoleLabel(actorRole)}
            </span>
          </div>
          <p className="mt-1 text-sm text-ink-muted">
            Role-based access enforced server-side across users, verification, listings, reports, and
            appeals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/users"
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-surface-border bg-white px-4 text-xs font-semibold text-ink hover:bg-surface-muted"
          >
            <Users className="h-4 w-4 text-brand-600" />
            Users Directory
          </Link>
          {can('admins.manage') && (
            <button
              type="button"
              onClick={() => setActiveTab('team')}
              className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold transition ${
                activeTab === 'team'
                  ? 'bg-brand-600 text-white'
                  : 'bg-ink text-white hover:opacity-90'
              }`}
            >
              <Users className="h-4 w-4" />
              Team &amp; Permissions
            </button>
          )}
        </div>
      </div>

      {/* Domain Navigation Tabs */}
      <nav
        aria-label="Admin domains"
        className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-surface-border bg-white p-2 shadow-card"
      >
        {ADMIN_TABS.filter((tab) => !tab.perm || can(tab.perm)).map((tab) =>
          tab.href ? (
            <Link
              key={tab.id}
              href={tab.href}
              className="rounded-xl px-3 py-1.5 text-xs font-semibold text-ink-muted hover:bg-surface-muted hover:text-ink"
            >
              {tab.label}
            </Link>
          ) : (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as AdminTabId)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === tab.id
                  ? 'bg-brand-600 text-white'
                  : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          )
        )}
      </nav>

      {actionError && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          {actionError}
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-2xl border border-surface-border bg-white p-4 shadow-card">
          <p className="text-xs font-medium text-ink-muted">Open Reports</p>
          <p className="mt-1 text-2xl font-extrabold text-accent-600">{stats.openReports}</p>
        </div>
        <div className="rounded-2xl border border-surface-border bg-white p-4 shadow-card">
          <p className="text-xs font-medium text-ink-muted">Pending Price Checks</p>
          <p className="mt-1 text-2xl font-extrabold text-accent-600">{stats.pendingReviews}</p>
        </div>
        <div className="rounded-2xl border border-surface-border bg-white p-4 shadow-card">
          <p className="text-xs font-medium text-ink-muted">Open Appeals</p>
          <p className="mt-1 text-2xl font-extrabold text-brand-700">{stats.openAppeals}</p>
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
          Action Reason (recorded in audit trail)
        </label>
        <input
          type="text"
          value={reasonNote}
          onChange={(e) => setReasonNote(e.target.value)}
          className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
        />
      </div>

      {/* Verification Review & Badge Granting */}
      {can('verification.review') && showSection('verification') && (
        <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
              <Award className="h-5 w-5 text-brand-600" />
              Verification Review Queue ({verificationQueue.length})
            </h2>
            <Link href="/admin/users" className="text-xs font-semibold text-brand-700 hover:underline">
              Full Verification Directory →
            </Link>
          </div>
          <div className="space-y-2.5">
            {verificationQueue.map((u) => (
              <div
                key={u.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface p-4 text-xs"
              >
                <div>
                  <p className="text-sm font-bold text-ink">
                    {u.fullName} ({u.email})
                  </p>
                  <p className="text-ink-muted">
                    {u.city}, {u.state} • Role: {u.role} • Phone:{' '}
                    {u.phoneVerified ? 'Verified' : 'Unverified'} • Email:{' '}
                    {u.emailVerified ? 'Verified' : 'Unverified'} • ID:{' '}
                    {u.idVerified ? 'Verified' : 'Pending'} • Business:{' '}
                    {u.businessVerified ? 'Verified' : 'None'} • Partner:{' '}
                    {u.externalVerified ? `Verified (${u.externalVerificationRef || 'Active'})` : 'None'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => runAction({ action: 'review_verification', targetUserId: u.id })}
                    className="h-8 rounded-lg border border-surface-border bg-white px-3 font-semibold text-ink"
                  >
                    Log Review
                  </button>
                  {can('verification.grant') && u.role === 'USER' && !u.externalVerified && (
                    <button
                      type="button"
                      onClick={() => runAction({ action: 'external_verify', targetUserId: u.id })}
                      className="h-8 rounded-lg bg-brand-600 px-3 font-semibold text-white"
                    >
                      Grant Seller Badge
                    </button>
                  )}
                  {can('verification.revoke') && u.role === 'USER' && u.externalVerified && (
                    <button
                      type="button"
                      onClick={() => runAction({ action: 'external_revoke', targetUserId: u.id })}
                      className="h-8 rounded-lg bg-red-600 px-3 font-semibold text-white"
                    >
                      Revoke Seller Badge
                    </button>
                  )}
                  {can('verification.grant') && u.role === 'USER' && !u.idVerified && (
                    <button
                      type="button"
                      onClick={() => runBadgeDecision(u.id, 'id_verified', true)}
                      className="h-8 rounded-lg border border-accent-200 bg-accent-50 px-3 font-semibold text-accent-800"
                    >
                      Approve ID
                    </button>
                  )}
                  {can('verification.grant') && u.role === 'USER' && !u.businessVerified && (
                    <button
                      type="button"
                      onClick={() => runBadgeDecision(u.id, 'business_verified', true)}
                      className="h-8 rounded-lg border border-amber-200 bg-amber-50 px-3 font-semibold text-amber-800"
                    >
                      Approve Business
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* User Directory & Support Assistance */}
      {showSection('overview') && (
      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">
          Marketplace Accounts ({users.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-surface-border text-ink-muted">
                <th className="py-2 pr-3 font-semibold">User</th>
                <th className="py-2 pr-3 font-semibold">Role</th>
                <th className="py-2 pr-3 font-semibold">Location</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2 pr-3 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-ink">{u.fullName}</p>
                    <p className="text-ink-subtle">{u.email}</p>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[11px]">{u.role}</td>
                  <td className="py-2.5 pr-3 text-ink-muted">
                    {u.city}, {u.state}
                  </td>
                  <td className="py-2.5 pr-3">
                    {u.isSuspended ? (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700">
                        Suspended
                      </span>
                    ) : (
                      <span className="rounded-full bg-brand-50 px-2 py-0.5 font-semibold text-brand-700">
                        Active
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    {can('users.suspend') && u.role === 'USER' && !u.isSuspended && (
                      <button
                        type="button"
                        onClick={() => runAction({ action: 'suspend_account', targetUserId: u.id })}
                        className="rounded-lg bg-ink px-2.5 py-1 font-semibold text-white"
                      >
                        Suspend
                      </button>
                    )}
                    {can('users.suspend') && u.role === 'USER' && u.isSuspended && (
                      <button
                        type="button"
                        onClick={() =>
                          runAction({ action: 'unsuspend_account', targetUserId: u.id })
                        }
                        className="rounded-lg bg-brand-600 px-2.5 py-1 font-semibold text-white"
                      >
                        Unsuspend
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {/* Pending Anomaly Queue */}
      {showSection('listings') && (
      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
        <h2 className="font-display text-lg font-bold text-ink">
          Pending Review Queue ({pendingListings.length})
        </h2>
        {pendingListings.length === 0 ? (
          <p className="rounded-2xl bg-surface p-4 text-center text-xs text-ink-muted">
            No listings held for price or quality review.
          </p>
        ) : (
          <div className="space-y-2.5">
            {pendingListings.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent-200 bg-accent-50/40 p-4 text-xs"
              >
                <div>
                  <p className="text-sm font-bold text-ink">
                    {item.title} — {formatNaira(item.priceNgn)}
                  </p>
                  <p className="text-ink-muted">
                    Seller: {item.sellerName} • {item.city}, {item.state}
                  </p>
                  {item.moderationNote && (
                    <p className="mt-1 font-semibold text-accent-700">{item.moderationNote}</p>
                  )}
                </div>
                {can('listings.moderate') && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        runAction({ action: 'approve_listing', targetListingId: item.id })
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-3 font-semibold text-white"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runAction({ action: 'remove_listing', targetListingId: item.id })
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-red-600 px-3 font-semibold text-white"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
      )}

      {/* Appeals Queue */}
      {showSection('appeals') && (
      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
          <Scale className="h-5 w-5 text-brand-600" />
          Moderation Appeals ({appeals.filter((a) => a.status === 'open').length} open)
        </h2>
        {appeals.length === 0 ? (
          <p className="rounded-2xl bg-surface p-4 text-center text-xs text-ink-muted">
            No user appeals submitted.
          </p>
        ) : (
          <div className="space-y-2.5">
            {appeals.map((apl) => (
              <div
                key={apl.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface p-4 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-ink">{apl.userName}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase">
                      {apl.status}
                    </span>
                  </div>
                  <p className="mt-1 font-semibold text-ink">{apl.reason}</p>
                  <p className="text-ink-muted">{apl.message}</p>
                </div>
                {apl.status === 'open' && can('appeals.manage') && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        runAction({
                          action: 'resolve_appeal',
                          appealId: apl.id,
                          appealDecision: 'approved',
                          targetUserId: apl.userId,
                          targetListingId: apl.listingId,
                        })
                      }
                      className="h-8 rounded-lg bg-brand-600 px-3 font-semibold text-white"
                    >
                      Approve &amp; Restore
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runAction({
                          action: 'resolve_appeal',
                          appealId: apl.id,
                          appealDecision: 'rejected',
                        })
                      }
                      className="h-8 rounded-lg border border-red-200 bg-white px-3 font-semibold text-red-700"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
      )}

      {/* Reports Queue */}
      {showSection('reports') && (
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
                  {rep.targetListingId && can('listings.moderate') && (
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
                  {rep.targetListingId && can('promotions.manage') && (
                    <button
                      type="button"
                      onClick={() =>
                        runAction({
                          action: 'promote_listing',
                          targetListingId: rep.targetListingId,
                        })
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-3 text-xs font-semibold text-brand-800"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Promote
                    </button>
                  )}

                  {rep.targetUserId && !rep.targetUserSuspended && can('users.suspend') && (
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

                  {rep.targetUserId && rep.targetUserSuspended && can('users.suspend') && (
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

                  {rep.targetUserId && can('verification.grant') && (
                    <button
                      type="button"
                      onClick={() =>
                        runAction({
                          action: 'external_verify',
                          targetUserId: rep.targetUserId,
                        })
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-200 bg-white px-3 text-xs font-semibold text-brand-700"
                    >
                      <Award className="h-3.5 w-3.5" />
                      Grant Partner Badge
                    </button>
                  )}

                  {can('reports.manage') && (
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
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      )}

      {/* Operations Module Views */}
      {(activeTab === 'services' ||
        activeTab === 'jobs' ||
        activeTab === 'logistics' ||
        activeTab === 'shipments' ||
        activeTab === 'abroad' ||
        activeTab === 'payments' ||
        activeTab === 'disputes') && (
        <AdminDomainOperations
          tab={activeTab}
          permissions={permissions}
          reasonNote={reasonNote}
        />
      )}

      {/* Advertising, Placements, Campaigns & Boost Packages */}
      {activeTab === 'advertising' && (can('promotions.manage') || can('settings.manage')) && (
        <AdminAdvertisingPanel />
      )}

      {/* Team & Permissions (Super Admin role management & settings consolidated inside Admin) */}
      {activeTab === 'team' && (
        <AdminTeamPanel
          canManageAdmins={can('admins.manage')}
          canManageSettings={can('settings.manage')}
        />
      )}

      {/* Audit Trail */}
      {can('audit.view') && showSection('audit') && (
        <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
          <h2 className="font-display text-lg font-bold text-ink">Administrative Audit Trail</h2>
          {auditLogs.length === 0 ? (
            <p className="rounded-2xl bg-surface p-6 text-center text-sm text-ink-muted">
              No administrative actions recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-surface-border text-ink-muted">
                    <th className="py-2 pr-3 font-semibold">When</th>
                    <th className="py-2 pr-3 font-semibold">Actor</th>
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
      )}
    </div>
  );
}
