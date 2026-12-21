'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Award,
  BadgeCheck,
  Bookmark,
  CheckCircle2,
  Edit3,
  Eye,
  LogOut,
  MessageSquare,
  PhoneCall,
  PlusCircle,
  RefreshCw,
  Scale,
  ShieldCheck,
  Store,
  Trash2,
} from 'lucide-react';
import { formatMemberSince, formatNaira, formatRelativeTime } from '@/lib/format';
import { ALL_STATES, formatNigerianPhoneDisplay, getCitiesForState } from '@/lib/nigeria';
import { getRoleLabel, hasAnyAdminAccess } from '@/lib/rbac';
import type {
  CallbackRequest,
  ListingStatus,
  ListingWithSeller,
  ModerationAppeal,
} from '@/lib/types';
import { useAuth } from '@/components/AuthProvider';
import { BoostPostModal } from '@/components/BoostPostModal';
import { OwnerBoostPanel } from '@/components/OwnerBoostPanel';
import { VerificationBadges } from '@/components/VerificationBadges';

export default function AccountPage() {
  const router = useRouter();
  const {
    user,
    loading: authLoading,
    backend,
    demoAccounts,
    refreshSession,
    switchDemoAccount,
    logout,
  } = useAuth();

  // Auth forms
  const [authTab, setAuthTab] = useState<'login' | 'register' | 'forgot'>('login');
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [password, setPassword] = useState('');
  const [resetEmailOrPhone, setResetEmailOrPhone] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetDevHint, setResetDevHint] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('+234');
  const [regState, setRegState] = useState('Lagos');
  const [regCity, setRegCity] = useState('Ikeja');
  const [regAccountType, setRegAccountType] = useState<'individual' | 'business'>('individual');
  const [regBusinessName, setRegBusinessName] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Seller Dashboard listings, callbacks & appeals
  const [myListings, setMyListings] = useState<ListingWithSeller[]>([]);
  const [callbacks, setCallbacks] = useState<Array<CallbackRequest & { listingTitle: string }>>([]);
  const [appeals, setAppeals] = useState<ModerationAppeal[]>([]);
  const [loadingListings, setLoadingListings] = useState(false);

  // Profile editing
  const [profilePhone, setProfilePhone] = useState('');
  const [profileBio, setProfileBio] = useState('');
  const [profileHours, setProfileHours] = useState('');
  const [profileBusinessName, setProfileBusinessName] = useState('');
  const [profileWebsiteUrl, setProfileWebsiteUrl] = useState('');
  const [profileInstagram, setProfileInstagram] = useState('');
  const [profileAccountType, setProfileAccountType] = useState<'individual' | 'business'>(
    'individual'
  );
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [boostTarget, setBoostTarget] = useState<{ id: string; title: string } | null>(null);
  const [boostRefreshKey, setBoostRefreshKey] = useState(0);

  // Appeals form
  const [appealReason, setAppealReason] = useState('Account suspension or listing hold review');
  const [appealMessage, setAppealMessage] = useState('');
  const [appealStatus, setAppealStatus] = useState<string | null>(null);

  // Verification OTP flow
  const [challenge, setChallenge] = useState<{
    challengeId: string;
    channel: 'phone' | 'email' | 'id';
    target: string;
    devHintCode: string;
  } | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);

  const loadMyListings = useCallback(async () => {
    if (!user) return;
    setLoadingListings(true);
    try {
      const [listRes, cbRes, aplRes] = await Promise.all([
        fetch('/api/listings?mine=1', { cache: 'no-store' }),
        fetch('/api/callbacks', { cache: 'no-store' }),
        fetch('/api/appeals', { cache: 'no-store' }),
      ]);
      if (listRes.ok) {
        const data = await listRes.json();
        setMyListings(data.listings ?? []);
      }
      if (cbRes.ok) {
        const cbData = await cbRes.json();
        setCallbacks(cbData.callbacks ?? []);
      }
      if (aplRes.ok) {
        const aplData = await aplRes.json();
        setAppeals(aplData.appeals ?? []);
      }
    } finally {
      setLoadingListings(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      setProfilePhone(user.phoneE164 ?? '');
      setProfileBio(user.businessBio ?? '');
      setProfileHours(user.openingHours ?? '');
      setProfileBusinessName(user.businessName ?? '');
      setProfileWebsiteUrl(user.websiteUrl ?? '');
      setProfileInstagram(user.instagramHandle ?? '');
      setProfileAccountType(user.accountType);
      loadMyListings();
    }
  }, [user, loadMyListings]);

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'login', emailOrPhone, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sign-in failed.');
      await refreshSession();
      const nextParam =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('next')
          : null;
      if (nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//')) {
        router.push(nextParam);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'register',
          fullName,
          email: regEmail,
          phone: regPhone,
          password,
          state: regState,
          city: regCity,
          accountType: regAccountType,
          businessName: regBusinessName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed.');
      await refreshSession();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleForgotRequest(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setResetMessage(null);
    setResetDevHint(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailOrPhone: resetEmailOrPhone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not request password reset.');
      setResetStep('confirm');
      setResetMessage(data.message);
      if (data.devHintCode) {
        setResetDevHint(String(data.devHintCode));
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Password reset request failed.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleResetConfirm(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setResetMessage(null);
    if (resetNewPassword !== resetConfirmPassword) {
      setAuthError('New password and confirmation do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailOrPhone: resetEmailOrPhone,
          code: resetCode,
          newPassword: resetNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Password reset failed.');
      setEmailOrPhone(resetEmailOrPhone);
      setPassword('');
      setResetCode('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      setResetStep('request');
      setResetDevHint(null);
      setAuthTab('login');
      setResetMessage(data.message);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleListingUpdate(
    listingId: string,
    patch: { status?: ListingStatus; renew?: boolean }
  ) {
    const res = await fetch(`/api/listings/${listingId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      await loadMyListings();
    }
  }

  async function handleDeleteDraft(listingId: string) {
    const res = await fetch(`/api/listings/${listingId}`, { method: 'DELETE' });
    if (res.ok) {
      await loadMyListings();
    }
  }

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const [avatarMsg, setAvatarMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function handleSelectAvatarFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarMsg(null);
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      setAvatarMsg({ type: 'err', text: 'Profile pictures must be JPG or PNG images.' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarMsg({ type: 'err', text: 'Profile picture must be 2MB or smaller.' });
      return;
    }
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
    setPendingAvatarFile(file);
    setAvatarPreviewUrl(URL.createObjectURL(file));
  }

  async function handleUploadAvatar() {
    if (!pendingAvatarFile) return;
    setAvatarBusy(true);
    setAvatarMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', pendingAvatarFile);
      const res = await fetch('/api/profile/avatar', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not upload profile picture.');
      if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
      setAvatarPreviewUrl(null);
      setPendingAvatarFile(null);
      await refreshSession();
      setAvatarMsg({ type: 'ok', text: 'Profile picture updated and resized on server.' });
    } catch (err) {
      setAvatarMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save profile picture.',
      });
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleRemoveAvatar() {
    setAvatarBusy(true);
    setAvatarMsg(null);
    try {
      const res = await fetch('/api/profile/avatar', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove profile picture.');
      if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
      setAvatarPreviewUrl(null);
      setPendingAvatarFile(null);
      await refreshSession();
      setAvatarMsg({ type: 'ok', text: 'Profile picture removed. Initials fallback restored.' });
    } catch (err) {
      setAvatarMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to remove profile picture.',
      });
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileMsg(null);
    const res = await fetch('/api/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: profilePhone,
        accountType: profileAccountType,
        businessName: profileBusinessName || null,
        businessBio: profileBio || null,
        openingHours: profileHours || null,
        websiteUrl: profileWebsiteUrl || null,
        instagramHandle: profileInstagram || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setProfileMsg(data.error || 'Failed to save profile.');
      return;
    }
    setProfileMsg('Profile saved.');
    await refreshSession();
  }

  async function handleRequestVerification(channel: 'phone' | 'email' | 'id') {
    setVerifyMsg(null);
    const res = await fetch('/api/profile/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        step: 'request',
        channel,
        targetOverride: channel === 'phone' ? profilePhone : undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setVerifyMsg(data.error || 'Could not start verification.');
      return;
    }
    setChallenge(data);
    setOtpInput('');
  }

  async function handleConfirmVerification(e: React.FormEvent) {
    e.preventDefault();
    if (!challenge) return;
    setVerifyMsg(null);
    const res = await fetch('/api/profile/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        step: 'confirm',
        challengeId: challenge.challengeId,
        code: otpInput,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setVerifyMsg(data.error || 'Incorrect code.');
      return;
    }
    setChallenge(null);
    setOtpInput('');
    setVerifyMsg('Verification passed! Badge awarded to your profile.');
    await refreshSession();
  }

  async function handleUpdateCallback(callbackId: string, status: 'called' | 'dismissed') {
    const res = await fetch('/api/callbacks', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callbackId, status }),
    });
    if (res.ok) await loadMyListings();
  }

  async function handleSubmitAppeal(e: React.FormEvent, includeCredentials = false) {
    e.preventDefault();
    setAppealStatus(null);
    const res = await fetch('/api/appeals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(includeCredentials ? { emailOrPhone, password } : {}),
        reason: appealReason,
        message: appealMessage,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAppealStatus(data.error || 'Could not submit appeal.');
      return;
    }
    setAppealMessage('');
    setAppealStatus('Appeal submitted to Marketly moderators.');
    if (user) await loadMyListings();
  }

  if (authLoading) {
    return <div className="h-48 animate-pulse rounded-3xl bg-white" />;
  }

  // LOGGED OUT VIEW
  if (!user) {
    return (
      <div className="mx-auto grid max-w-4xl grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-3xl border border-surface-border bg-white p-6 shadow-card lg:col-span-7">
          <div className="flex gap-2 rounded-2xl bg-surface p-1">
            <button
              type="button"
              onClick={() => {
                setAuthTab('login');
                setAuthError(null);
              }}
              className={`flex-1 rounded-xl py-2 text-sm font-semibold ${
                authTab === 'login' ? 'bg-white text-ink shadow-sm' : 'text-ink-muted'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('register');
                setAuthError(null);
                setResetMessage(null);
              }}
              className={`flex-1 rounded-xl py-2 text-sm font-semibold ${
                authTab === 'register' ? 'bg-white text-ink shadow-sm' : 'text-ink-muted'
              }`}
            >
              Create Account
            </button>
          </div>

          {resetMessage && authTab === 'login' && (
            <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50 p-3 text-xs font-semibold text-brand-800">
              {resetMessage}
            </div>
          )}

          {authError && (
            <div className="mt-4 space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
              <p>{authError}</p>
              {authError.toLowerCase().includes('suspended') && (
                <form
                  onSubmit={(e) => handleSubmitAppeal(e, true)}
                  className="mt-2 space-y-2 border-t border-red-200 pt-2 text-ink"
                >
                  <p className="font-bold">Appeal Suspension</p>
                  <textarea
                    rows={2}
                    required
                    value={appealMessage}
                    onChange={(e) => setAppealMessage(e.target.value)}
                    placeholder="Explain why your account should be reinstated..."
                    className="w-full rounded-xl border border-red-200 bg-white p-2 text-xs font-normal"
                  />
                  {appealStatus && <p className="text-brand-700">{appealStatus}</p>}
                  <button
                    type="submit"
                    className="rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Submit Suspension Appeal
                  </button>
                </form>
              )}
            </div>
          )}

          {authTab === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-bold text-ink">
                  Email or +234 Phone Number
                </label>
                <input
                  type="text"
                  required
                  value={emailOrPhone}
                  onChange={(e) => setEmailOrPhone(e.target.value)}
                  placeholder="amina.bello@example.ng or +234809..."
                  className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-xs font-bold text-ink">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmailOrPhone(emailOrPhone);
                      setResetStep('request');
                      setResetMessage(null);
                      setResetDevHint(null);
                      setAuthError(null);
                      setAuthTab('forgot');
                    }}
                    className="text-xs font-semibold text-brand-700 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="h-11 w-full rounded-xl bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {authBusy ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          ) : authTab === 'forgot' ? (
            <div className="mt-5 space-y-4">
              <div>
                <h2 className="font-display text-lg font-bold text-ink">Reset Your Password</h2>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Enter your registered email or +234 phone number to receive a 6-digit reset code.
                  Staff &amp; admin accounts must reset via their Super Admin or CLI recovery.
                </p>
              </div>

              {resetMessage && (
                <div className="rounded-xl border border-brand-200 bg-brand-50 p-3 text-xs font-semibold text-brand-800">
                  <p>{resetMessage}</p>
                  {resetDevHint && (
                    <p className="mt-1">
                      Sandbox reset code: <code className="font-bold">{resetDevHint}</code>
                    </p>
                  )}
                </div>
              )}

              {resetStep === 'request' ? (
                <form onSubmit={handleForgotRequest} className="space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-ink">
                      Email or +234 Phone Number
                    </label>
                    <input
                      type="text"
                      required
                      value={resetEmailOrPhone}
                      onChange={(e) => setResetEmailOrPhone(e.target.value)}
                      placeholder="amina.bello@example.ng or +234809..."
                      className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="h-11 w-full rounded-xl bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                  >
                    {authBusy ? 'Sending code...' : 'Send Reset Code'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetConfirm} className="space-y-3.5">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-ink">
                      Account Email or +234 Phone
                    </label>
                    <input
                      type="text"
                      required
                      value={resetEmailOrPhone}
                      onChange={(e) => setResetEmailOrPhone(e.target.value)}
                      className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-ink">6-Digit Code</label>
                    <input
                      type="text"
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      placeholder="e.g. 482910"
                      className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-ink">
                      New Password (min 8 chars)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-ink">
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                      className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="h-11 w-full rounded-xl bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                  >
                    {authBusy ? 'Updating password...' : 'Reset Password'}
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setAuthError(null);
                }}
                className="text-xs font-semibold text-ink-muted hover:text-ink"
              >
                ← Back to Sign In
              </button>
            </div>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="mt-5 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-bold text-ink">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Emeka Nwosu"
                  className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-ink">Email *</label>
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="emeka@example.ng"
                    className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-ink">
                    +234 Phone (Optional)
                  </label>
                  <input
                    type="tel"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="+2348031234567"
                    className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-ink">State</label>
                  <select
                    value={regState}
                    onChange={(e) => {
                      setRegState(e.target.value);
                      setRegCity(getCitiesForState(e.target.value)[0] ?? '');
                    }}
                    className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                  >
                    {ALL_STATES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-ink">City</label>
                  <select
                    value={regCity}
                    onChange={(e) => setRegCity(e.target.value)}
                    className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                  >
                    {getCitiesForState(regState).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-ink">Account Type</label>
                  <select
                    value={regAccountType}
                    onChange={(e) =>
                      setRegAccountType(e.target.value as 'individual' | 'business')
                    }
                    className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                  >
                    <option value="individual">Individual</option>
                    <option value="business">Business Storefront</option>
                  </select>
                </div>
                {regAccountType === 'business' && (
                  <div>
                    <label className="mb-1 block text-xs font-bold text-ink">Business Name</label>
                    <input
                      type="text"
                      value={regBusinessName}
                      onChange={(e) => setRegBusinessName(e.target.value)}
                      placeholder="e.g. Naija Gadgets"
                      className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                    />
                  </div>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-ink">Password *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="h-11 w-full rounded-xl bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {authBusy ? 'Creating account...' : 'Create Marketly Account'}
              </button>
            </form>
          )}
        </div>

        {/* Sandbox Quick Account Switcher */}
        {demoAccounts.length > 0 && (
          <div className="rounded-3xl border border-brand-200 bg-brand-50/50 p-5 lg:col-span-5">
            <h2 className="font-display text-lg font-bold text-ink">
              Quick Demo Accounts (Sandbox)
            </h2>
            <p className="mt-1 text-xs text-ink-muted">
              Switch between local sandbox buyer and seller accounts for development testing.
            </p>
            <div className="mt-4 space-y-2.5">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => switchDemoAccount(acc.id)}
                  className="flex w-full items-center justify-between rounded-2xl border border-surface-border bg-white p-3 text-left transition hover:border-brand-400"
                >
                  <div>
                    <p className="text-sm font-bold text-ink">{acc.fullName}</p>
                    <p className="text-xs text-ink-muted">{acc.roleLabel}</p>
                  </div>
                  <span className="rounded-lg bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                    Use
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // LOGGED IN SELLER & ACCOUNT DASHBOARD
  return (
    <div className="space-y-6">
      {/* Header Profile Summary */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
        <div className="flex items-start gap-4">
          {user.avatarUrl ? (
            <span className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-brand-100 ring-1 ring-surface-border">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={user.avatarUrl}
                alt={user.businessName || user.fullName}
                className="h-full w-full object-cover"
              />
            </span>
          ) : (
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-100 text-xl font-bold text-brand-700">
              {(user.businessName || user.fullName).charAt(0).toUpperCase()}
            </span>
          )}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold text-ink">
                {user.businessName || user.fullName}
              </h1>
              {hasAnyAdminAccess(user.role) && (
                <Link
                  href="/admin"
                  className="rounded-full bg-accent-50 px-3 py-0.5 text-xs font-bold text-accent-700 ring-1 ring-accent-200"
                >
                  {getRoleLabel(user.role)} Console →
                </Link>
              )}
            </div>
            <p className="text-xs text-ink-muted">
              {user.email} • {user.city}, {user.state} • Member since{' '}
              {formatMemberSince(user.createdAt)}
            </p>
            <VerificationBadges
              phoneVerified={user.phoneVerified}
              emailVerified={user.emailVerified}
              idVerified={user.idVerified}
              externalVerified={user.externalVerified}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {user.businessSlug && (
            <Link
              href={`/store/${user.businessSlug}`}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-4 text-xs font-semibold text-brand-800"
            >
              <Store className="h-4 w-4" />
              My Storefront
            </Link>
          )}
          <Link
            href="/sell"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-accent-500 px-4 text-xs font-semibold text-white"
          >
            <PlusCircle className="h-4 w-4" />
            New Listing
          </Link>
          <button
            type="button"
            onClick={logout}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-surface-border bg-white px-4 text-xs font-semibold text-ink-muted hover:text-ink"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </section>

      {/* Owner Paid Boosts & Performance */}
      <OwnerBoostPanel refreshKey={boostRefreshKey} />

      {/* Seller Listings Dashboard */}
      <section className="space-y-4 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-ink">My Listings Dashboard</h2>
            <p className="text-xs text-ink-muted">
              Track views, saves, and enquiries. Edit, renew, or mark items as reserved/sold.
            </p>
          </div>
        </div>

        {loadingListings ? (
          <div className="h-28 animate-pulse rounded-2xl bg-surface-muted" />
        ) : myListings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-surface-border bg-surface p-8 text-center">
            <p className="font-semibold text-ink">You haven&apos;t posted any listings yet</p>
            <Link
              href="/sell"
              className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white"
            >
              Post Your First Listing
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {myListings.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-surface-border bg-surface/60 p-4 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.photos[0]?.url || '/seed/iphone-14-pro.svg'}
                    alt={item.title}
                    className="h-16 w-20 shrink-0 rounded-xl object-cover bg-white"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          item.status === 'active'
                            ? 'bg-brand-100 text-brand-800'
                            : item.status === 'sold'
                              ? 'bg-ink text-white'
                              : item.status === 'reserved'
                                ? 'bg-accent-100 text-accent-700'
                                : 'bg-surface-muted text-ink-muted'
                        }`}
                      >
                        {item.status}
                      </span>
                      <span className="text-xs text-ink-subtle">
                        Updated {formatRelativeTime(item.renewedAt)}
                      </span>
                    </div>
                    <Link
                      href={`/listings/${item.id}`}
                      className="mt-1 block truncate text-sm font-bold text-ink hover:underline"
                    >
                      {item.title}
                    </Link>
                    <p className="text-sm font-extrabold text-brand-700">
                      {formatNaira(item.priceNgn)}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-ink-muted">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="h-3.5 w-3.5" /> {item.viewsCount} views
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Bookmark className="h-3.5 w-3.5" /> {item.savesCount} saves
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare className="h-3.5 w-3.5" /> {item.enquiriesCount} enquiries
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/sell/${item.id}`}
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-surface-border bg-white px-3 text-xs font-semibold text-ink hover:bg-surface-muted"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </Link>

                  {item.status === 'draft' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleListingUpdate(item.id, { status: 'active' })}
                        className="h-9 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white"
                      >
                        Publish
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDraft(item.id)}
                        className="inline-flex h-9 items-center gap-1 rounded-xl border border-red-200 bg-white px-3 text-xs font-semibold text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </>
                  )}

                  {item.status === 'active' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setBoostTarget({ id: item.id, title: item.title })}
                        className="inline-flex h-9 items-center gap-1 rounded-xl border border-accent-200 bg-accent-50 px-3 text-xs font-semibold text-accent-800 hover:bg-accent-100"
                      >
                        Boost this listing
                      </button>
                      <button
                        type="button"
                        onClick={() => handleListingUpdate(item.id, { renew: true })}
                        className="inline-flex h-9 items-center gap-1 rounded-xl border border-surface-border bg-white px-3 text-xs font-semibold text-ink hover:bg-surface-muted"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Renew
                      </button>
                      <button
                        type="button"
                        onClick={() => handleListingUpdate(item.id, { status: 'reserved' })}
                        className="h-9 rounded-xl bg-accent-50 px-3 text-xs font-semibold text-accent-700 hover:bg-accent-100"
                      >
                        Mark Reserved
                      </button>
                      <button
                        type="button"
                        onClick={() => handleListingUpdate(item.id, { status: 'sold' })}
                        className="inline-flex h-9 items-center gap-1 rounded-xl bg-ink px-3 text-xs font-semibold text-white hover:opacity-90"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Mark Sold
                      </button>
                    </>
                  )}

                  {(item.status === 'reserved' || item.status === 'sold') && (
                    <>
                      {item.status === 'reserved' && (
                        <button
                          type="button"
                          onClick={() => handleListingUpdate(item.id, { status: 'sold' })}
                          className="h-9 rounded-xl bg-ink px-3 text-xs font-semibold text-white"
                        >
                          Mark Sold
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleListingUpdate(item.id, { status: 'active' })}
                        className="h-9 rounded-xl border border-brand-300 bg-brand-50 px-3 text-xs font-semibold text-brand-800"
                      >
                        Relist as Active
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Trust & Verification Center + Profile Settings */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="space-y-4 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-brand-600" />
            <h2 className="font-display text-lg font-bold text-ink">
              Trust &amp; Verification Checks
            </h2>
          </div>
          <p className="text-xs text-ink-muted">
            Verification badges are awarded only after passing the corresponding check.
          </p>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between rounded-2xl border border-surface-border bg-surface p-3.5">
              <div>
                <p className="text-sm font-bold text-ink">+234 Phone Verification</p>
                <p className="text-xs text-ink-muted">
                  {user.phoneE164 ? formatNigerianPhoneDisplay(user.phoneE164) : 'No phone saved'}
                </p>
              </div>
              {user.phoneVerified ? (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-brand-700">
                  <BadgeCheck className="h-4 w-4" /> Verified
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => handleRequestVerification('phone')}
                  className="rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Verify +234
                </button>
              )}
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-surface-border bg-surface p-3.5">
              <div>
                <p className="text-sm font-bold text-ink">Email Verification</p>
                <p className="text-xs text-ink-muted">{user.email}</p>
              </div>
              {user.emailVerified ? (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-brand-700">
                  <BadgeCheck className="h-4 w-4" /> Verified
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => handleRequestVerification('email')}
                  className="rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Verify Email
                </button>
              )}
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-surface-border bg-surface p-3.5">
              <div>
                <p className="text-sm font-bold text-ink">ID / Business Verification</p>
                <p className="text-xs text-ink-muted">NIN / CAC seller identity check</p>
              </div>
              {user.idVerified ? (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-accent-700">
                  <BadgeCheck className="h-4 w-4" /> Verified
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => handleRequestVerification('id')}
                  className="rounded-xl bg-accent-500 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Run ID Check
                </button>
              )}
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-brand-200 bg-brand-50/50 p-3.5">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-bold text-ink">
                  <Award className="h-4 w-4 text-brand-600" />
                  Verified Partner Badge (External App)
                </p>
                <p className="text-xs text-ink-muted">
                  Awarded automatically when you complete verification on our companion verification
                  app.
                </p>
              </div>
              {user.externalVerified ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-600 px-2.5 py-1 text-xs font-bold text-white">
                  Verified
                </span>
              ) : (
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-ink-muted ring-1 ring-surface-border">
                  Pending External Check
                </span>
              )}
            </div>
          </div>

          {challenge && (
            <form
              onSubmit={handleConfirmVerification}
              className="space-y-2.5 rounded-2xl border border-brand-300 bg-brand-50 p-4"
            >
              <p className="text-xs font-bold text-brand-900">
                Enter 6-digit code sent to {challenge.target}
              </p>
              {challenge.devHintCode ? (
                <p className="text-xs text-brand-800">
                  Sandbox OTP preview code: <strong>{challenge.devHintCode}</strong>
                </p>
              ) : (
                <p className="text-xs text-brand-800">
                  Check your {challenge.channel} for the 6-digit verification code.
                </p>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  placeholder="6-digit code"
                  className="h-10 flex-1 rounded-xl border border-brand-200 bg-white px-3 text-sm font-bold"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white"
                >
                  Confirm
                </button>
              </div>
            </form>
          )}

          {verifyMsg && (
            <p className="rounded-xl bg-brand-50 p-2.5 text-xs font-semibold text-brand-800">
              {verifyMsg}
            </p>
          )}
        </section>

        {/* Profile & Business Storefront Settings */}
        <section className="space-y-4 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
          <h2 className="font-display text-lg font-bold text-ink">
            Profile &amp; Business Storefront Settings
          </h2>

          {/* Profile Picture Upload / Preview / Replace / Remove */}
          <div className="space-y-3 rounded-2xl border border-surface-border bg-surface p-4">
            <div className="flex flex-wrap items-center gap-4">
              {avatarPreviewUrl || user.avatarUrl ? (
                <span className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-brand-100 ring-1 ring-surface-border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={avatarPreviewUrl || user.avatarUrl || ''}
                    alt={user.fullName}
                    className="h-full w-full object-cover"
                  />
                </span>
              ) : (
                <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-brand-100 text-2xl font-bold text-brand-700">
                  {user.fullName.charAt(0).toUpperCase()}
                </span>
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs font-bold text-ink">Profile Picture</p>
                <p className="text-[11px] text-ink-muted">
                  JPG or PNG up to 2MB. Resized securely on our server. Profile photos do not change verification badges.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <label className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-surface-border bg-white px-3 text-xs font-semibold text-ink hover:bg-surface-muted">
                    {user.avatarUrl ? 'Replace Photo' : 'Choose Photo'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png"
                      onChange={handleSelectAvatarFile}
                      className="sr-only"
                    />
                  </label>
                  {pendingAvatarFile && (
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={handleUploadAvatar}
                      className="inline-flex h-8 items-center rounded-lg bg-brand-600 px-3 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-60"
                    >
                      {avatarBusy ? 'Saving...' : 'Save Photo'}
                    </button>
                  )}
                  {(user.avatarUrl || avatarPreviewUrl) && (
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={() => {
                        if (avatarPreviewUrl && !user.avatarUrl) {
                          URL.revokeObjectURL(avatarPreviewUrl);
                          setAvatarPreviewUrl(null);
                          setPendingAvatarFile(null);
                        } else {
                          handleRemoveAvatar();
                        }
                      }}
                      className="inline-flex h-8 items-center rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                    >
                      Remove Photo
                    </button>
                  )}
                </div>
              </div>
            </div>
            {avatarMsg && (
              <p
                className={`text-xs font-semibold ${
                  avatarMsg.type === 'ok' ? 'text-brand-700' : 'text-red-700'
                }`}
              >
                {avatarMsg.text}
              </p>
            )}
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">+234 Phone Number</label>
              <input
                type="tel"
                value={profilePhone}
                onChange={(e) => setProfilePhone(e.target.value)}
                placeholder="+2348031234567"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Account Mode</label>
              <select
                value={profileAccountType}
                onChange={(e) =>
                  setProfileAccountType(e.target.value as 'individual' | 'business')
                }
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              >
                <option value="individual">Individual Seller</option>
                <option value="business">Business Storefront</option>
              </select>
            </div>

            {profileAccountType === 'business' && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-bold text-ink">Business Name</label>
                  <input
                    type="text"
                    value={profileBusinessName}
                    onChange={(e) => setProfileBusinessName(e.target.value)}
                    className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-ink">Opening Hours</label>
                  <input
                    type="text"
                    value={profileHours}
                    onChange={(e) => setProfileHours(e.target.value)}
                    placeholder="Mon–Sat: 9:00 AM – 6:00 PM"
                    className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-ink">Storefront Bio</label>
                  <textarea
                    rows={2}
                    value={profileBio}
                    onChange={(e) => setProfileBio(e.target.value)}
                    className="w-full rounded-xl border border-surface-border bg-surface p-2.5 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-ink">
                      Website URL (optional)
                    </label>
                    <input
                      type="url"
                      value={profileWebsiteUrl}
                      onChange={(e) => setProfileWebsiteUrl(e.target.value)}
                      placeholder="https://yourstore.ng"
                      className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-ink">
                      Instagram Handle (optional)
                    </label>
                    <input
                      type="text"
                      value={profileInstagram}
                      onChange={(e) => setProfileInstagram(e.target.value)}
                      placeholder="@yourstore"
                      className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
                    />
                  </div>
                </div>
              </>
            )}

            {profileMsg && (
              <p className="text-xs font-semibold text-brand-700">{profileMsg}</p>
            )}

            <button
              type="submit"
              className="h-10 rounded-xl bg-brand-600 px-5 text-xs font-semibold text-white hover:bg-brand-700"
            >
              Save Profile Settings
            </button>
          </form>

          {demoAccounts.length > 0 && (
            <div className="border-t border-surface-border pt-4">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">
                Switch Sandbox Account
              </p>
              <div className="flex flex-wrap gap-1.5">
                {demoAccounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    disabled={acc.id === user.id}
                    onClick={() => switchDemoAccount(acc.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      acc.id === user.id
                        ? 'bg-brand-600 text-white'
                        : 'border border-surface-border bg-surface text-ink hover:bg-surface-muted'
                    }`}
                  >
                    {acc.fullName.split(' ')[0]}
                    {acc.role !== 'USER' ? ` (${getRoleLabel(acc.role)})` : ''}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Callback Requests & Support Appeals */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <PhoneCall className="h-5 w-5 text-brand-600" />
            Buyer Callback Requests ({callbacks.filter((c) => c.status === 'pending').length} pending)
          </h2>
          {callbacks.length === 0 ? (
            <p className="rounded-2xl bg-surface p-4 text-center text-xs text-ink-muted">
              No callback requests yet. Buyers can ask for a +234 call back on your active listings.
            </p>
          ) : (
            <div className="space-y-2.5">
              {callbacks.map((cb) => (
                <div
                  key={cb.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-surface-border bg-surface p-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-ink">
                      {cb.requesterName} • {formatNigerianPhoneDisplay(cb.phoneE164)}
                    </p>
                    <p className="text-ink-muted">
                      {cb.listingTitle}
                      {cb.preferredTime ? ` • ${cb.preferredTime}` : ''}
                    </p>
                  </div>
                  {cb.status === 'pending' ? (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleUpdateCallback(cb.id, 'called')}
                        className="rounded-lg bg-brand-600 px-2.5 py-1 font-semibold text-white"
                      >
                        Mark Called
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateCallback(cb.id, 'dismissed')}
                        className="rounded-lg border border-surface-border bg-white px-2.5 py-1 font-semibold text-ink-muted"
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : (
                    <span className="rounded-full bg-white px-2.5 py-0.5 font-bold uppercase text-ink-muted">
                      {cb.status}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <Scale className="h-5 w-5 text-accent-500" />
            Support &amp; Moderation Appeals
          </h2>
          <form onSubmit={(e) => handleSubmitAppeal(e, false)} className="space-y-2.5">
            <input
              type="text"
              value={appealReason}
              onChange={(e) => setAppealReason(e.target.value)}
              placeholder="Subject / listing ID"
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-xs"
            />
            <textarea
              rows={2}
              required
              value={appealMessage}
              onChange={(e) => setAppealMessage(e.target.value)}
              placeholder="Explain an issue, held listing, or moderation decision to appeal..."
              className="w-full rounded-xl border border-surface-border bg-surface p-2.5 text-xs"
            />
            {appealStatus && (
              <p className="text-xs font-semibold text-brand-700">{appealStatus}</p>
            )}
            <button
              type="submit"
              className="h-9 rounded-xl bg-ink px-4 text-xs font-semibold text-white"
            >
              Submit Appeal to Moderators
            </button>
          </form>

          {appeals.length > 0 && (
            <div className="space-y-2 border-t border-surface-border pt-3">
              {appeals.map((apl) => (
                <div
                  key={apl.id}
                  className="rounded-xl border border-surface-border bg-surface p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-ink">{apl.reason}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase">
                      {apl.status}
                    </span>
                  </div>
                  <p className="mt-0.5 text-ink-muted">{apl.message}</p>
                  {apl.adminNote && (
                    <p className="mt-1 font-semibold text-brand-700">Moderator: {apl.adminNote}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      {boostTarget && (
        <BoostPostModal
          open={Boolean(boostTarget)}
          onClose={() => setBoostTarget(null)}
          targetType="LISTING"
          targetId={boostTarget.id}
          targetTitle={boostTarget.title}
          onSubmitted={() => setBoostRefreshKey((k) => k + 1)}
        />
      )}
    </div>
  );
}
