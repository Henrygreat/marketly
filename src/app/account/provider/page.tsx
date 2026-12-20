'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Briefcase, ExternalLink } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { SERVICE_CATEGORIES, type ServiceCategorySlug } from '@/lib/jobs-services';

export default function AccountProviderPage() {
  const { user, loading: authLoading } = useAuth();
  const [slug, setSlug] = useState('');
  const [headline, setHeadline] = useState('');
  const [description, setDescription] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [categories, setCategories] = useState<ServiceCategorySlug[]>(['electrical']);
  const [yearsExperience, setYearsExperience] = useState(3);
  const [locationsText, setLocationsText] = useState('Ikeja, Lagos');
  const [workMode, setWorkMode] = useState<'on_site' | 'remote' | 'both'>('both');
  const [availability, setAvailability] = useState('Mon–Sat, 8:00 AM – 6:00 PM');
  const [startingPrice, setStartingPrice] = useState('');
  const [emergencyAvailable, setEmergencyAvailable] = useState(false);
  const [qualificationsText, setQualificationsText] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading || !user) return;
    fetch('/api/providers', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { provider: null }))
      .then((data) => {
        const p = data.provider;
        if (p) {
          setSlug(p.slug || '');
          setHeadline(p.headline || '');
          setDescription(p.description || '');
          setSkillsText((p.skills || []).join(', '));
          setCategories(p.categories?.length ? p.categories : ['electrical']);
          setYearsExperience(p.yearsExperience ?? 1);
          setLocationsText((p.locationsCovered || []).join(', '));
          setWorkMode(p.workMode || 'both');
          setAvailability(p.availability || 'Mon–Sat');
          setStartingPrice(p.startingPriceNgn != null ? String(p.startingPriceNgn) : '');
          setEmergencyAvailable(Boolean(p.emergencyAvailable));
          setQualificationsText((p.qualifications || []).join(', '));
        }
        setLoaded(true);
      });
  }, [authLoading, user]);

  function toggleCategory(cat: ServiceCategorySlug) {
    setCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    const res = await fetch('/api/providers', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: slug.trim() || undefined,
        headline,
        description,
        skills: skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        categories,
        yearsExperience: Number(yearsExperience) || 1,
        locationsCovered: locationsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        workMode,
        availability,
        startingPriceNgn: startingPrice ? Number(startingPrice) : null,
        emergencyAvailable,
        qualifications: qualificationsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not save provider profile.');
      return;
    }
    setSlug(data.provider.slug);
    setNotice('Provider profile saved cleanly.');
  }

  if (!authLoading && !user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-surface-border bg-white p-6 text-center shadow-card">
        <p className="font-display text-lg font-bold text-ink">Sign in to create your Provider Profile</p>
        <Link
          href="/account?next=/account/provider"
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-xs font-bold text-white"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
            <Briefcase className="h-3.5 w-3.5" />
            Rundjob Provider Setup
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold text-ink">
            Professional &amp; Trade Provider Profile
          </h1>
        </div>
        <div className="flex gap-2">
          {loaded && slug && (
            <Link
              href={`/providers/${slug}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-surface-border bg-white px-3 text-xs font-bold text-brand-700"
            >
              View Public Profile
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          )}
          <Link
            href="/account/services"
            className="inline-flex h-9 items-center rounded-xl bg-brand-600 px-3 text-xs font-bold text-white"
          >
            Manage Services →
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs font-semibold text-brand-800">
          {notice}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Professional Headline</label>
            <input
              type="text"
              required
              minLength={5}
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="COREN-Certified Solar & Electrical Engineer"
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Public Profile Slug</label>
            <input
              type="text"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="auto-generated if blank"
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-ink">About Your Practice &amp; Experience</label>
          <textarea
            rows={4}
            required
            minLength={20}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe tools, certifications, typical turnaround, and warranty coverage..."
            className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm"
          />
        </div>

        <div>
          <label className="mb-2 block text-xs font-bold text-ink">Service Categories Covered</label>
          <div className="flex flex-wrap gap-1.5">
            {SERVICE_CATEGORIES.map((c) => {
              const selected = categories.includes(c.slug);
              return (
                <button
                  key={c.slug}
                  type="button"
                  onClick={() => toggleCategory(c.slug)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    selected
                      ? 'bg-brand-600 text-white'
                      : 'border border-surface-border bg-surface text-ink-muted'
                  }`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Years of Experience</label>
            <input
              type="number"
              min={0}
              max={60}
              value={yearsExperience}
              onChange={(e) => setYearsExperience(Number(e.target.value))}
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Work Mode</label>
            <select
              value={workMode}
              onChange={(e) => setWorkMode(e.target.value as 'on_site' | 'remote' | 'both')}
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            >
              <option value="on_site">On-site Only</option>
              <option value="remote">Remote Only</option>
              <option value="both">On-site &amp; Remote</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Starting Price (₦)</label>
            <input
              type="number"
              value={startingPrice}
              onChange={(e) => setStartingPrice(e.target.value)}
              placeholder="15000"
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Skills (comma separated)</label>
            <input
              type="text"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="Solar sizing, Battery banks, Troubleshooting"
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Locations Covered (comma separated)</label>
            <input
              type="text"
              value={locationsText}
              onChange={(e) => setLocationsText(e.target.value)}
              placeholder="Ikeja, Lekki, VI, Lagos"
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Availability</label>
            <input
              type="text"
              value={availability}
              onChange={(e) => setAvailability(e.target.value)}
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Qualifications (comma separated)</label>
            <input
              type="text"
              value={qualificationsText}
              onChange={(e) => setQualificationsText(e.target.value)}
              placeholder="Trade Test Grade 1, COREN, NABTEB"
              className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-ink">
          <input
            type="checkbox"
            checked={emergencyAvailable}
            onChange={(e) => setEmergencyAvailable(e.target.checked)}
          />
          Available for emergency call-outs
        </label>

        <button
          type="submit"
          className="inline-flex h-11 items-center rounded-xl bg-brand-600 px-6 text-xs font-bold text-white hover:bg-brand-700"
        >
          Save Provider Profile
        </button>
      </form>
    </div>
  );
}
