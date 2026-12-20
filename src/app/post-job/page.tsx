'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Briefcase, CheckCircle2, PhoneCall, Save } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { NON_PAYMENT_AGREEMENT_NOTICE, SERVICE_CATEGORIES, type ServiceCategorySlug } from '@/lib/jobs-services';
import { NIGERIA_LOCATIONS } from '@/lib/nigeria';

const DRAFT_STORAGE_KEY = 'marketly_job_draft_v1';

export default function PostJobPage() {
  const router = useRouter();
  const { user, refreshSession } = useAuth();

  const [draftId, setDraftId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ServiceCategorySlug>('solar_inverter');
  const [description, setDescription] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [budgetType, setBudgetType] = useState<'fixed' | 'range' | 'quote'>('range');
  const [budgetMin, setBudgetMin] = useState('');
  const [budgetMax, setBudgetMax] = useState('');
  const [stateName, setStateName] = useState('Lagos');
  const [city, setCity] = useState('Ikeja');
  const [area, setArea] = useState('');
  const [workMode, setWorkMode] = useState<'on_site' | 'remote' | 'both'>('on_site');
  const [desiredStartDate, setDesiredStartDate] = useState('');
  const [quoteDeadline, setQuoteDeadline] = useState('');
  const [urgency, setUrgency] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');

  // Inline OTP verification (for on-site jobs without losing draft!)
  const [showPhoneOtpGate, setShowPhoneOtpGate] = useState(false);
  const [otpPhone, setOtpPhone] = useState('+234');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [devHintCode, setDevHintCode] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Hydrate unfinished draft on mount
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.draftId) setDraftId(parsed.draftId);
        if (parsed.title) setTitle(parsed.title);
        if (parsed.category) setCategory(parsed.category);
        if (parsed.description) setDescription(parsed.description);
        if (parsed.skillsText) setSkillsText(parsed.skillsText);
        if (parsed.budgetType) setBudgetType(parsed.budgetType);
        if (parsed.budgetMin) setBudgetMin(parsed.budgetMin);
        if (parsed.budgetMax) setBudgetMax(parsed.budgetMax);
        if (parsed.stateName) setStateName(parsed.stateName);
        if (parsed.city) setCity(parsed.city);
        if (parsed.area) setArea(parsed.area);
        if (parsed.workMode) setWorkMode(parsed.workMode);
        if (parsed.urgency) setUrgency(parsed.urgency);
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  // Auto-save unfinished job draft to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          draftId,
          title,
          category,
          description,
          skillsText,
          budgetType,
          budgetMin,
          budgetMax,
          stateName,
          city,
          area,
          workMode,
          urgency,
        })
      );
    } catch {
      // Ignore
    }
  }, [draftId, title, category, description, skillsText, budgetType, budgetMin, budgetMax, stateName, city, area, workMode, urgency]);

  const currentCities =
    NIGERIA_LOCATIONS.find((s) => s.state === stateName)?.cities ?? ['Ikeja', 'Lekki', 'Yaba'];

  async function saveJob(publish: boolean) {
    if (!user) {
      router.push('/account?next=/post-job');
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);

    try {
      const payload = {
        id: draftId,
        title: title.trim() || 'Untitled Job Draft',
        description: description.trim(),
        category,
        requiredSkills: skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        budgetType,
        budgetMinNgn: budgetType === 'quote' ? null : Number(budgetMin) || null,
        budgetMaxNgn: budgetType === 'range' ? Number(budgetMax) || null : null,
        state: stateName,
        city,
        area,
        workMode,
        desiredStartDate: desiredStartDate || null,
        quoteDeadline: quoteDeadline || null,
        urgency,
        publish,
      };

      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 403 && publish && !user.phoneVerified) {
          // Auto-save draft server-side AND trigger inline OTP verification!
          await fetch('/api/jobs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, publish: false }),
          });
          setShowPhoneOtpGate(true);
          setOtpPhone(user.phoneE164 || '+234');
        }
        throw new Error(data.error || 'Could not save job.');
      }

      setDraftId(data.job.id);
      if (publish) {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
        router.push(`/jobs/${data.job.id}`);
      } else {
        setMessage('Job draft saved automatically.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save job.');
    } finally {
      setSaving(false);
    }
  }

  async function requestInlinePhoneOtp() {
    setError(null);
    const res = await fetch('/api/profile/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        step: 'request',
        channel: 'phone',
        targetOverride: otpPhone,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not send +234 OTP.');
      return;
    }
    setChallengeId(data.challengeId);
    setDevHintCode(data.devHintCode ?? null);
    setMessage('Verification code sent. Enter it below to publish immediately without losing your draft.');
  }

  async function confirmInlinePhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!challengeId) return;
    setError(null);
    const res = await fetch('/api/profile/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        step: 'confirm',
        challengeId,
        code: otpCode,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Invalid OTP code.');
      return;
    }
    await refreshSession();
    setShowPhoneOtpGate(false);
    setChallengeId(null);
    setMessage('Phone number verified! Publishing your job now...');
    await saveJob(true);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
            <Briefcase className="h-3.5 w-3.5" />
            Rundjob Job Request
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold text-ink sm:text-3xl">
            Post a Job &amp; Collect Quotes
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Unfinished drafts are auto-saved locally so you never lose your progress.
          </p>
        </div>
        <Link href="/jobs" className="text-xs font-bold text-brand-700 hover:underline">
          Browse Open Jobs →
        </Link>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs font-semibold text-brand-800">
          {message}
        </div>
      )}

      {/* Inline Phone Verification Gate for On-site Jobs */}
      {showPhoneOtpGate && (
        <div className="space-y-3 rounded-3xl border border-accent-300 bg-accent-50 p-5 shadow-card">
          <div className="flex items-center gap-2">
            <PhoneCall className="h-5 w-5 text-accent-700" />
            <h2 className="font-display text-base font-bold text-ink">
              Verify Your +234 Phone Before Publishing On-Site Jobs
            </h2>
          </div>
          <p className="text-xs text-ink-muted">
            Your job draft is preserved. Complete quick OTP verification below to publish.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              type="tel"
              value={otpPhone}
              onChange={(e) => setOtpPhone(e.target.value)}
              placeholder="+2348012345678"
              className="h-10 flex-1 rounded-xl border border-surface-border bg-white px-3 text-sm"
            />
            <button
              type="button"
              onClick={requestInlinePhoneOtp}
              className="h-10 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white"
            >
              Send OTP
            </button>
          </div>
          {challengeId && (
            <form onSubmit={confirmInlinePhoneOtp} className="space-y-2 pt-2">
              {devHintCode && (
                <p className="text-xs font-semibold text-brand-800">
                  Sandbox OTP preview: <code className="rounded bg-white px-2 py-0.5">{devHintCode}</code>
                </p>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="Enter 6-digit OTP"
                  className="h-10 flex-1 rounded-xl border border-surface-border bg-white px-3 text-sm"
                />
                <button
                  type="submit"
                  className="inline-flex h-10 items-center gap-1 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Verify &amp; Publish Job
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      <div className="space-y-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-bold text-ink">Job Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Install 5kVA Solar Inverter & Lithium Battery in Lekki"
              className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ServiceCategorySlug)}
              className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            >
              {SERVICE_CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Work Arrangement</label>
            <select
              value={workMode}
              onChange={(e) => setWorkMode(e.target.value as 'on_site' | 'remote' | 'both')}
              className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            >
              <option value="on_site">On-site (Requires +234 Phone Verification)</option>
              <option value="remote">Remote / Digital</option>
              <option value="both">Hybrid / Flexible</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-ink">Job Scope &amp; Requirements</label>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe measurements, materials status (already bought vs provider to supply), access hours, and deliverables..."
            className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Budget Type</label>
            <select
              value={budgetType}
              onChange={(e) => setBudgetType(e.target.value as 'fixed' | 'range' | 'quote')}
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            >
              <option value="range">Budget Range (₦)</option>
              <option value="fixed">Fixed Budget (₦)</option>
              <option value="quote">Open to Provider Quotes</option>
            </select>
          </div>
          {budgetType !== 'quote' && (
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">
                {budgetType === 'fixed' ? 'Amount (₦)' : 'Min Budget (₦)'}
              </label>
              <input
                type="number"
                value={budgetMin}
                onChange={(e) => setBudgetMin(e.target.value)}
                placeholder="50000"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>
          )}
          {budgetType === 'range' && (
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Max Budget (₦)</label>
              <input
                type="number"
                value={budgetMax}
                onChange={(e) => setBudgetMax(e.target.value)}
                placeholder="120000"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">State</label>
            <select
              value={stateName}
              onChange={(e) => {
                const next = e.target.value;
                setStateName(next);
                const firstCity = NIGERIA_LOCATIONS.find((s) => s.state === next)?.cities[0] ?? 'City';
                setCity(firstCity);
              }}
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            >
              {NIGERIA_LOCATIONS.map((s) => (
                <option key={s.state} value={s.state}>
                  {s.state}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">City / LGA</label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            >
              {currentCities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Approximate Area</label>
            <input
              type="text"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              placeholder="e.g. Admiralty Way"
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-bold text-ink">Required Skills (comma separated)</label>
            <input
              type="text"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="Inverter sizing, MPPT wiring, Commissioning"
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Start Date</label>
            <input
              type="date"
              value={desiredStartDate}
              onChange={(e) => setDesiredStartDate(e.target.value)}
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Urgency</label>
            <select
              value={urgency}
              onChange={(e) => setUrgency(e.target.value as 'low' | 'medium' | 'high' | 'urgent')}
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-ink">Quote Deadline (optional)</label>
          <input
            type="date"
            value={quoteDeadline}
            onChange={(e) => setQuoteDeadline(e.target.value)}
            className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm sm:max-w-xs"
          />
        </div>

        <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{NON_PAYMENT_AGREEMENT_NOTICE}</p>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => saveJob(false)}
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-surface-border bg-white px-5 text-xs font-bold text-ink hover:bg-surface-muted"
          >
            <Save className="h-4 w-4" />
            Save Draft
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => saveJob(true)}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-6 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {saving ? 'Submitting...' : 'Publish Job'}
          </button>
        </div>
      </div>
    </div>
  );
}
