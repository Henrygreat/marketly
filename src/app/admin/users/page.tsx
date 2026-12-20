'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { formatRelativeTime } from '@/lib/format';
import { getRoleLabel } from '@/lib/rbac';
import type {
  AdminUserSummary,
  Permission,
  UserRole,
  VerificationBadgeType,
} from '@/lib/types';

const BADGE_OPTIONS: Array<{ type: VerificationBadgeType; label: string }> = [
  { type: 'id_verified', label: 'ID Verified' },
  { type: 'business_verified', label: 'Business Verified' },
  { type: 'verified_seller', label: 'Verified Seller' },
  { type: 'verified_provider', label: 'Verified Provider' },
  { type: 'verified_logistics_partner', label: 'Verified Logistics Partner' },
  { type: 'verified_overseas_agent', label: 'Verified Overseas Agent' },
];

export default function AdminUsersDirectoryPage() {
  const { user, loading: authLoading } = useAuth();
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [actorRole, setActorRole] = useState<UserRole>('USER');
  const [items, setItems] = useState<AdminUserSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('all');
  const [reason, setReason] = useState('Reviewed customer verification record.');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const can = useCallback((perm: Permission) => permissions.includes(perm), [permissions]);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (roleFilter !== 'ALL') qs.set('role', roleFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      qs.set('page', String(page));
      qs.set('pageSize', '20');

      const [usersRes, metaRes] = await Promise.all([
        fetch(`/api/admin/users?${qs.toString()}`, { cache: 'no-store' }),
        fetch('/api/admin', { cache: 'no-store' }),
      ]);
      const usersData = await usersRes.json();
      if (!usersRes.ok) {
        throw new Error(usersData.error || 'Users directory requires staff access.');
      }
      setItems(usersData.items ?? []);
      setTotal(usersData.total ?? 0);
      setTotalPages(usersData.totalPages ?? 1);

      if (metaRes.ok) {
        const meta = await metaRes.json();
        setActorRole((meta.actorRole as UserRole) ?? 'USER');
        setPermissions((meta.permissions as Permission[]) ?? []);
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load user directory.');
    } finally {
      setLoading(false);
    }
  }, [page, q, roleFilter, statusFilter]);

  useEffect(() => {
    if (!authLoading) loadDirectory();
  }, [authLoading, loadDirectory, user?.id]);

  async function toggleBadge(target: AdminUserSummary, badgeType: VerificationBadgeType, grant: boolean) {
    setNotice(null);
    const res = await fetch('/api/admin/verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUserId: target.id,
        badgeType,
        grant,
        reason: reason.trim() || 'Administrative verification decision.',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Verification update failed.');
      return;
    }
    setNotice(
      `${grant ? 'Granted' : 'Revoked'} ${badgeType.replace(/_/g, ' ')} for ${target.fullName}.`
    );
    await loadDirectory();
  }

  async function toggleSuspend(target: AdminUserSummary, suspend: boolean) {
    setNotice(null);
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: suspend ? 'suspend_account' : 'unsuspend_account',
        targetUserId: target.id,
        reason: reason.trim() || 'Administrative user moderation action.',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Account status update failed.');
      return;
    }
    setNotice(`${suspend ? 'Suspended' : 'Unsuspended'} ${target.fullName}.`);
    await loadDirectory();
  }

  if (authLoading || loading) {
    return <div className="h-56 animate-pulse rounded-3xl bg-white" />;
  }

  if (error) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-red-200 bg-white p-6 text-center shadow-card">
        <ShieldAlert className="mx-auto h-10 w-10 text-red-600" />
        <h1 className="mt-3 font-display text-xl font-bold text-ink">Staff Access Required</h1>
        <p className="mt-1 text-sm text-red-700">{error}</p>
        <Link
          href="/account?next=/admin/users"
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white"
        >
          Sign In with Staff Account
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Operations Console
          </Link>
          <div className="mt-1 flex items-center gap-2">
            <Users className="h-6 w-6 text-brand-600" />
            <h1 className="font-display text-2xl font-bold text-ink">User Profiles &amp; Verification Directory</h1>
            <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-800 ring-1 ring-brand-200">
              {getRoleLabel(actorRole)}
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Ordered newest first • Contact emails and +234 numbers masked server-side • {total} account(s) matched.
          </p>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-xs font-semibold text-brand-800">
          {notice}
        </div>
      )}

      {/* Search & Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-3xl border border-surface-border bg-white p-4 shadow-card sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-subtle" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            placeholder="Search name, business, city..."
            className="h-10 w-full rounded-xl border border-surface-border bg-surface pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => {
            setPage(1);
            setRoleFilter(e.target.value);
          }}
          className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
        >
          <option value="ALL">All Roles</option>
          <option value="USER">Member (USER)</option>
          <option value="SUPPORT">Support Agent</option>
          <option value="VERIFICATION_OFFICER">Verification Officer</option>
          <option value="MODERATOR">Moderator</option>
          <option value="SUPER_ADMIN">Super Admin</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="verified_id">ID / Business Verified</option>
          <option value="verified_badge">Has Public Trust Badge</option>
          <option value="unverified">Unverified Contact</option>
          <option value="suspended">Suspended Accounts</option>
        </select>
        <input
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Audit reason for actions..."
          className="h-10 rounded-xl border border-surface-border bg-surface px-3 text-sm"
        />
      </div>

      {/* Directory Table */}
      <div className="overflow-x-auto rounded-3xl border border-surface-border bg-white p-4 shadow-card">
        <table className="w-full min-w-[1050px] text-left text-xs">
          <thead>
            <tr className="border-b border-surface-border text-ink-muted">
              <th className="py-2.5 pr-3 font-semibold">Name &amp; Masked Contact</th>
              <th className="py-2.5 pr-3 font-semibold">Account / Business</th>
              <th className="py-2.5 pr-3 font-semibold">Registered / Last Active</th>
              <th className="py-2.5 pr-3 font-semibold">OTP Checks</th>
              <th className="py-2.5 pr-3 font-semibold">ID / Business</th>
              <th className="py-2.5 pr-3 font-semibold">Public Badges</th>
              <th className="py-2.5 pr-3 font-semibold">Status</th>
              <th className="py-2.5 font-semibold">Controls</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border">
            {items.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-sm text-ink-muted">
                  No profiles match your search criteria.
                </td>
              </tr>
            ) : (
              items.map((u) => {
                const publicBadges: Array<{ key: VerificationBadgeType; label: string; active: boolean }> = [
                  { key: 'verified_seller', label: 'Verified Seller', active: u.verifiedSeller || u.externalVerified },
                  { key: 'verified_provider', label: 'Verified Provider', active: u.verifiedProvider },
                  {
                    key: 'verified_logistics_partner',
                    label: 'Verified Logistics',
                    active: u.verifiedLogisticsPartner,
                  },
                  {
                    key: 'verified_overseas_agent',
                    label: 'Verified Agent',
                    active: u.verifiedOverseasAgent,
                  },
                ];
                return (
                  <tr key={u.id} className="align-top">
                    <td className="py-3 pr-3">
                      <p className="font-bold text-ink">{u.fullName}</p>
                      <p className="font-mono text-[11px] text-ink-muted">{u.email}</p>
                      <p className="font-mono text-[11px] text-ink-subtle">
                        {u.phoneE164 ?? 'No phone'} • {u.city}, {u.state}
                      </p>
                    </td>
                    <td className="py-3 pr-3">
                      <span className="inline-block rounded-md bg-surface-muted px-2 py-0.5 font-semibold uppercase text-ink">
                        {u.accountType}
                      </span>
                      <p className="mt-1 font-medium text-ink">{u.businessName ?? '—'}</p>
                      <p className="text-[11px] text-ink-subtle">Role: {u.role}</p>
                    </td>
                    <td className="py-3 pr-3 text-ink-muted">
                      <p>Joined: {new Date(u.createdAt).toLocaleDateString('en-NG')}</p>
                      <p>Active: {formatRelativeTime(u.lastActiveAt)}</p>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="space-y-1">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 font-semibold ${
                            u.emailVerified ? 'bg-brand-50 text-brand-700' : 'bg-surface-muted text-ink-subtle'
                          }`}
                        >
                          Email: {u.emailVerified ? 'Verified' : 'Pending'}
                        </span>
                        <br />
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 font-semibold ${
                            u.phoneVerified ? 'bg-brand-50 text-brand-700' : 'bg-surface-muted text-ink-subtle'
                          }`}
                        >
                          Phone: {u.phoneVerified ? 'Verified' : 'Pending'}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="space-y-1">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 font-semibold ${
                            u.idVerified ? 'bg-accent-50 text-accent-700' : 'bg-surface-muted text-ink-subtle'
                          }`}
                        >
                          ID: {u.idVerified ? 'Verified' : 'Pending'}
                        </span>
                        <br />
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 font-semibold ${
                            u.businessVerified
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-surface-muted text-ink-subtle'
                          }`}
                        >
                          Business: {u.businessVerified ? 'Verified' : 'None'}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="flex flex-wrap gap-1">
                        {publicBadges.some((b) => b.active) ? (
                          publicBadges
                            .filter((b) => b.active)
                            .map((b) => (
                              <span
                                key={b.key}
                                className="inline-flex items-center gap-1 rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                              >
                                <UserCheck className="h-3 w-3" />
                                {b.label}
                              </span>
                            ))
                        ) : (
                          <span className="text-ink-subtle">None awarded</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      {u.isSuspended ? (
                        <span className="rounded-full bg-red-50 px-2.5 py-0.5 font-semibold text-red-700">
                          Suspended
                        </span>
                      ) : (
                        <span className="rounded-full bg-brand-50 px-2.5 py-0.5 font-semibold text-brand-700">
                          Active
                        </span>
                      )}
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {u.role === 'USER' &&
                          BADGE_OPTIONS.map((opt) => {
                            const hasIt =
                              (opt.type === 'id_verified' && u.idVerified) ||
                              (opt.type === 'business_verified' && u.businessVerified) ||
                              (opt.type === 'verified_seller' && (u.verifiedSeller || u.externalVerified)) ||
                              (opt.type === 'verified_provider' && u.verifiedProvider) ||
                              (opt.type === 'verified_logistics_partner' && u.verifiedLogisticsPartner) ||
                              (opt.type === 'verified_overseas_agent' && u.verifiedOverseasAgent);
                            if (hasIt && can('verification.revoke')) {
                              return (
                                <button
                                  key={opt.type}
                                  type="button"
                                  onClick={() => toggleBadge(u, opt.type, false)}
                                  className="rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                >
                                  Revoke {opt.label}
                                </button>
                              );
                            }
                            if (!hasIt && can('verification.grant')) {
                              return (
                                <button
                                  key={opt.type}
                                  type="button"
                                  onClick={() => toggleBadge(u, opt.type, true)}
                                  className="rounded-lg border border-brand-200 bg-brand-50 px-2 py-1 text-[11px] font-semibold text-brand-800 hover:bg-brand-100"
                                >
                                  + {opt.label}
                                </button>
                              );
                            }
                            return null;
                          })}
                        {u.role === 'USER' && can('users.suspend') && (
                          <button
                            type="button"
                            onClick={() => toggleSuspend(u, !u.isSuspended)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                              u.isSuspended
                                ? 'bg-brand-600 text-white'
                                : 'bg-ink text-white'
                            }`}
                          >
                            <ShieldCheck className="h-3 w-3" />
                            {u.isSuspended ? 'Unsuspend' : 'Suspend'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-ink-muted">
        <span>
          Page {page} of {totalPages} ({total} total users)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-surface-border bg-white px-3 font-semibold text-ink disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Previous
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-surface-border bg-white px-3 font-semibold text-ink disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
