'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  KeyRound,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { formatRelativeTime } from '@/lib/format';
import { ADMIN_ROLES, getRoleLabel, USER_ROLES } from '@/lib/rbac';
import type {
  AdminUserSummary,
  ModerationAuditLog,
  SystemSettingsConfig,
  UserRole,
} from '@/lib/types';
import { useAuth } from '@/components/AuthProvider';

type AdminWithActions = AdminUserSummary & {
  recentActions: ModerationAuditLog[];
};

export default function AdministratorsManagementPage() {
  const { user, loading: authLoading, refreshSession } = useAuth();
  const [administrators, setAdministrators] = useState<AdminWithActions[]>([]);
  const [candidateUsers, setCandidateUsers] = useState<AdminUserSummary[]>([]);
  const [settings, setSettings] = useState<SystemSettingsConfig>({
    maxSponsoredSlots: 2,
    requirePhoneForHighRisk: true,
    maintenanceBanner: '',
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Re-authentication state
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthStatus, setReauthStatus] = useState<string | null>(null);

  // Role change form state
  const [selectedUserId, setSelectedUserId] = useState('');
  const [targetNewRole, setTargetNewRole] = useState<UserRole>('MODERATOR');
  const [roleReason, setRoleReason] = useState('');
  const [roleConfirmed, setRoleConfirmed] = useState(false);

  // Settings form state
  const [settingsReason, setSettingsReason] = useState('Updated platform trust thresholds');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/administrators', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Super Admin privileges required.');
      setAdministrators(data.administrators ?? []);
      setCandidateUsers(data.candidateUsers ?? []);
      if (data.settings) setSettings(data.settings);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load administrators.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading) loadData();
  }, [authLoading, loadData, user?.id]);

  async function handleReauthenticate(e: React.FormEvent) {
    e.preventDefault();
    setReauthStatus(null);
    setActionError(null);
    const res = await fetch('/api/auth/reauthenticate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: reauthPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setActionError(data.error || 'Password re-authentication failed.');
      return;
    }
    setReauthPassword('');
    setReauthStatus('Password verified cleanly (valid for 5 minutes).');
    await refreshSession();
  }

  async function handleRoleChange(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);
    const res = await fetch('/api/admin/administrators', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUserId: selectedUserId,
        newRole: targetNewRole,
        confirmed: roleConfirmed,
        reason: roleReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setActionError(data.error || 'Unable to change role.');
      return;
    }
    setAdministrators(data.administrators ?? []);
    setCandidateUsers(data.candidateUsers ?? []);
    setRoleReason('');
    setRoleConfirmed(false);
    setActionSuccess('Role updated cleanly and recorded in audit trail.');
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);
    const res = await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...settings,
        reason: settingsReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setActionError(data.error || 'Unable to update settings.');
      return;
    }
    if (data.settings) setSettings(data.settings);
    setActionSuccess('System settings updated cleanly and logged.');
  }

  if (loading || authLoading) {
    return <div className="h-48 animate-pulse rounded-3xl bg-white" />;
  }

  if (error) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-red-200 bg-white p-6 text-center shadow-card">
        <ShieldAlert className="mx-auto h-10 w-10 text-red-600" />
        <h1 className="mt-3 font-display text-xl font-bold text-ink">
          Super Admin Access Required
        </h1>
        <p className="mt-1 text-sm text-red-700">{error}</p>
        <Link
          href={user ? '/admin' : '/account?next=/admin/administrators'}
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white"
        >
          {user ? 'Return to Operations Console' : 'Sign In as Super Admin'}
        </Link>
      </div>
    );
  }

  const manageableTargets = [
    ...administrators.filter((a) => a.id !== user?.id && a.role !== 'SUPER_ADMIN'),
    ...candidateUsers,
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/admin"
            className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Operations Console
          </Link>
          <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">
            Administrators &amp; Access Control
          </h1>
          <p className="text-sm text-ink-muted">
            Super Admin management of administrative roles, re-authentication, and platform
            settings.
          </p>
        </div>
      </div>

      {actionError && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          {actionError}
        </div>
      )}
      {actionSuccess && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs font-semibold text-brand-800">
          {actionSuccess}
        </div>
      )}

      {/* Administrative Accounts Overview */}
      <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
          <ShieldCheck className="h-5 w-5 text-brand-600" />
          Administrative Accounts ({administrators.length})
        </h2>
        <div className="space-y-3">
          {administrators.map((adm) => (
            <div
              key={adm.id}
              className="space-y-2 rounded-2xl border border-surface-border bg-surface p-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-bold text-ink">{adm.fullName}</span>{' '}
                  <span className="text-ink-muted">({adm.email})</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-brand-50 px-2.5 py-0.5 font-bold text-brand-800">
                    {getRoleLabel(adm.role)} ({adm.role})
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-bold ${
                      adm.isSuspended ? 'bg-red-50 text-red-700' : 'bg-white text-ink'
                    }`}
                  >
                    {adm.isSuspended ? 'Suspended' : 'Active'}
                  </span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-ink-muted">
                    MFA: {adm.mfaEnabled ? 'Enabled' : 'Not enrolled'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 text-ink-muted">
                <span>
                  Last login:{' '}
                  <strong className="text-ink">
                    {adm.lastLoginAt ? formatRelativeTime(adm.lastLoginAt) : 'Never logged in'}
                  </strong>
                </span>
                <span>
                  Last active:{' '}
                  <strong className="text-ink">{formatRelativeTime(adm.lastActiveAt)}</strong>
                </span>
              </div>

              <div className="rounded-xl bg-white p-3">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-ink-muted">
                  Recent Actions ({adm.recentActions.length})
                </p>
                {adm.recentActions.length === 0 ? (
                  <p className="text-ink-subtle">No recorded administrative actions yet.</p>
                ) : (
                  <ul className="space-y-1">
                    {adm.recentActions.map((act) => (
                      <li key={act.id} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px]">
                            {act.action}
                          </code>{' '}
                          <span className="text-ink-muted">{act.reason}</span>
                        </span>
                        <span className="text-ink-subtle">{formatRelativeTime(act.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Role Management + Re-authentication */}
        <section className="space-y-4 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <UserCheck className="h-5 w-5 text-brand-600" />
            Assign or Change Administrative Role
          </h2>

          {/* Step 1: Recent Password Re-authentication */}
          <form
            onSubmit={handleReauthenticate}
            className="space-y-2 rounded-2xl border border-accent-200 bg-accent-50/40 p-3.5"
          >
            <p className="flex items-center gap-1.5 text-xs font-bold text-ink">
              <KeyRound className="h-4 w-4 text-accent-600" />
              Step 1: Re-authenticate Password (Required within 5 mins)
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                required
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                placeholder="Enter your Super Admin password"
                className="h-9 flex-1 rounded-xl border border-surface-border bg-white px-3 text-xs"
              />
              <button
                type="submit"
                className="h-9 rounded-xl bg-ink px-3.5 text-xs font-semibold text-white"
              >
                Verify Password
              </button>
            </div>
            {reauthStatus && <p className="text-xs font-semibold text-brand-700">{reauthStatus}</p>}
          </form>

          {/* Step 2: Assign Role with Confirmation & Audit Reason */}
          <form onSubmit={handleRoleChange} className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-bold text-ink">Target Account</label>
              <select
                required
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3"
              >
                <option value="">Select user or lower-rank staff...</option>
                {manageableTargets.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.email}) — {u.role}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-bold text-ink">New Role</label>
              <select
                value={targetNewRole}
                onChange={(e) => setTargetNewRole(e.target.value as UserRole)}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3"
              >
                {USER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {getRoleLabel(r)} ({r})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-ink-subtle">
                Available admin roles: {ADMIN_ROLES.join(', ')}
              </p>
            </div>

            <div>
              <label className="mb-1 block font-bold text-ink">Audit Reason *</label>
              <input
                type="text"
                required
                minLength={5}
                value={roleReason}
                onChange={(e) => setRoleReason(e.target.value)}
                placeholder="e.g. Promoted support specialist to Verification Officer"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3"
              />
            </div>

            <label className="flex items-start gap-2 rounded-xl bg-surface p-3">
              <input
                type="checkbox"
                checked={roleConfirmed}
                onChange={(e) => setRoleConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-brand-600"
              />
              <span className="text-ink-muted">
                I confirm this role assignment and understand existing tokens for the target user
                will rotate immediately.
              </span>
            </label>

            <button
              type="submit"
              className="h-10 w-full rounded-xl bg-brand-600 text-xs font-semibold text-white hover:bg-brand-700"
            >
              Apply Role Change
            </button>
          </form>
        </section>

        {/* Super Admin System Settings */}
        <section className="space-y-4 rounded-3xl border border-surface-border bg-white p-5 shadow-card">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <Settings className="h-5 w-5 text-brand-600" />
            Platform Settings (Super Admin Only)
          </h2>
          <form onSubmit={handleSaveSettings} className="space-y-3.5 text-xs">
            <div>
              <label className="mb-1 block font-bold text-ink">Max Top Sponsored Slots</label>
              <input
                type="number"
                min={0}
                max={6}
                value={settings.maxSponsoredSlots}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    maxSponsoredSlots: Number(e.target.value) || 0,
                  }))
                }
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3"
              />
            </div>

            <label className="flex items-center gap-2.5 rounded-xl bg-surface p-3">
              <input
                type="checkbox"
                checked={settings.requirePhoneForHighRisk}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    requirePhoneForHighRisk: e.target.checked,
                  }))
                }
                className="h-4 w-4 accent-brand-600"
              />
              <span className="font-medium text-ink">
                Require +234 Phone or Partner verification for high-risk categories
              </span>
            </label>

            <div>
              <label className="mb-1 block font-bold text-ink">Maintenance Notice Banner</label>
              <input
                type="text"
                value={settings.maintenanceBanner}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, maintenanceBanner: e.target.value }))
                }
                placeholder="Optional site-wide notice"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3"
              />
            </div>

            <div>
              <label className="mb-1 block font-bold text-ink">Settings Change Reason *</label>
              <input
                type="text"
                required
                minLength={5}
                value={settingsReason}
                onChange={(e) => setSettingsReason(e.target.value)}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3"
              />
            </div>

            <button
              type="submit"
              className="h-10 w-full rounded-xl bg-ink text-xs font-semibold text-white hover:opacity-90"
            >
              Save System Settings
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
