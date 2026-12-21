'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Film,
  ImagePlus,
  Megaphone,
  Monitor,
  PauseCircle,
  PlayCircle,
  Share2,
  Sliders,
  Smartphone,
  Sparkles,
  Tag,
} from 'lucide-react';
import {
  AD_PLACEMENT_SLUGS,
  type AdCampaign,
  type AdCampaignStatus,
  type AdPlacement,
  type AdPlacementSlug,
  type BoostPackage,
  type BoostRequest,
} from '@/lib/advertising';
import { CATEGORIES } from '@/lib/categories';
import { formatNaira, formatRelativeTime } from '@/lib/format';
import { ALL_STATES } from '@/lib/nigeria';

type AdSection = 'placements' | 'campaigns' | 'boosts' | 'packages';

export function AdminAdvertisingPanel() {
  const [section, setSection] = useState<AdSection>('placements');
  const [canManageAds, setCanManageAds] = useState(false);
  const [canReviewBoosts, setCanReviewBoosts] = useState(false);
  const [placements, setPlacements] = useState<AdPlacement[]>([]);
  const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
  const [packages, setPackages] = useState<BoostPackage[]>([]);
  const [boosts, setBoosts] = useState<BoostRequest[]>([]);
  const [shareSummary, setShareSummary] = useState<
    Array<{ event_kind: string; channel: string; cnt: number }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');

  // Campaign creation form state
  const [advertiserName, setAdvertiserName] = useState('');
  const [campPlacement, setCampPlacement] = useState<AdPlacementSlug>('homepage_sponsor_banner');
  const [mediaType, setMediaType] = useState<'IMAGE' | 'VIDEO'>('IMAGE');
  const [mediaUrl, setMediaUrl] = useState('/seed/iphone-14-pro.svg');
  const [mobileMediaUrl, setMobileMediaUrl] = useState('');
  const [posterUrl, setPosterUrl] = useState('/seed/iphone-14-pro.svg');
  const [altText, setAltText] = useState('');
  const [headline, setHeadline] = useState('');
  const [ctaLabel, setCtaLabel] = useState('Learn More');
  const [destinationUrl, setDestinationUrl] = useState('https://marketly.ng');
  const [targetCategory, setTargetCategory] = useState('');
  const [targetState, setTargetState] = useState('');
  const [targetOriginCountry, setTargetOriginCountry] = useState('');
  const [campStatus, setCampStatus] = useState<AdCampaignStatus>('ACTIVE');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');

  // Boost review state
  const [reviewNote, setReviewNote] = useState('Approved per advertising guidelines.');

  // Package edit state
  const [editingPkgId, setEditingPkgId] = useState<string | null>(null);
  const [pkgPrice, setPkgPrice] = useState('');
  const [pkgDuration, setPkgDuration] = useState('');
  const [pkgCarouselDays, setPkgCarouselDays] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/advertising/boosts?scope=admin', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load advertising console.');
      setCanManageAds(Boolean(data.permissions?.canManageAds));
      setCanReviewBoosts(Boolean(data.permissions?.canReviewBoosts));
      setPlacements(data.placements ?? []);
      setCampaigns(data.campaigns ?? []);
      setPackages(data.packages ?? []);
      setBoosts(data.boosts ?? []);
      setShareSummary(data.shareSummary ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Load error.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function handleSavePlacement(plc: AdPlacement) {
    setNotice(null);
    setError(null);
    const res = await fetch('/api/advertising/placements', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: plc.slug,
        isEnabled: plc.isEnabled,
        maxVisibleAds: plc.maxVisibleAds,
        rotationMode: plc.rotationMode,
        frequencyEveryN: plc.frequencyEveryN,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Failed to update placement.');
      return;
    }
    setNotice(`Placement "${plc.name}" updated.`);
    await loadDashboard();
  }

  async function handleUploadCampaignMedia(
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'mediaUrl' | 'mobileMediaUrl' | 'posterUrl'
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/uploads', { method: 'POST', body: fd });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Upload failed.');
      return;
    }
    if (field === 'mediaUrl') setMediaUrl(d.url);
    else if (field === 'mobileMediaUrl') setMobileMediaUrl(d.url);
    else setPosterUrl(d.url);
  }

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    const res = await fetch('/api/advertising/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        advertiserName,
        placementSlug: campPlacement,
        mediaType,
        mediaUrl,
        mobileMediaUrl,
        posterUrl: mediaType === 'VIDEO' ? posterUrl : '',
        altText,
        headline,
        ctaLabel,
        destinationUrl,
        targetCategory,
        targetState,
        targetOriginCountry,
        status: campStatus,
        startsAt: startsAt ? new Date(startsAt).toISOString() : null,
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Could not save campaign.');
      return;
    }
    setAdvertiserName('');
    setAltText('');
    setHeadline('');
    setNotice(`Campaign "${d.campaign.advertiserName}" saved (${d.campaign.status}).`);
    await loadDashboard();
  }

  async function handleCampaignStatus(campaignId: string, status: AdCampaignStatus) {
    setNotice(null);
    setError(null);
    const res = await fetch('/api/advertising/campaigns', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campaignId, status }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Status update failed.');
      return;
    }
    setNotice(`Campaign updated to ${status}.`);
    await loadDashboard();
  }

  async function handleReviewBoost(
    boostId: string,
    decision: 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT'
  ) {
    setNotice(null);
    setError(null);
    const res = await fetch('/api/advertising/boosts', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'review',
        boostId,
        decision,
        reason: reviewNote.trim() || `Boost ${decision.toLowerCase()} by reviewer.`,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Review action failed.');
      return;
    }
    setNotice(`Boost updated cleanly (${d.boost.status}).`);
    await loadDashboard();
  }

  async function handleSavePackage(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPkgId) return;
    setNotice(null);
    setError(null);
    const res = await fetch('/api/advertising/packages', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        packageId: editingPkgId,
        priceNgn: Number(pkgPrice),
        durationDays: Number(pkgDuration),
        carouselDays: Number(pkgCarouselDays) || 0,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Failed to update package.');
      return;
    }
    setEditingPkgId(null);
    setNotice(`Package "${d.package.name}" updated (applies to future purchases).`);
    await loadDashboard();
  }

  if (loading) return <div className="h-48 animate-pulse rounded-3xl bg-white" />;

  const totalShareTaps = shareSummary
    .filter((r) => r.event_kind === 'SHARE_TAP')
    .reduce((sum, r) => sum + Number(r.cnt), 0);
  const totalSharedVisits = shareSummary
    .filter((r) => r.event_kind === 'SHARED_VISIT')
    .reduce((sum, r) => sum + Number(r.cnt), 0);

  return (
    <section className="space-y-5 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <Megaphone className="h-5 w-5 text-accent-500" />
            Advertising, Placements &amp; Paid Boosts
          </h2>
          <p className="text-xs text-ink-muted">
            Share tracking across marketplace posts: <strong>{totalShareTaps}</strong> share taps •{' '}
            <strong>{totalSharedVisits}</strong> visits via shared links
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {(
            [
              { id: 'placements', label: 'Placements', icon: Sliders },
              { id: 'campaigns', label: 'Display Campaigns', icon: Film },
              { id: 'boosts', label: `Boost Requests (${boosts.length})`, icon: Sparkles },
              { id: 'packages', label: 'Boost Packages', icon: Tag },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-semibold ${
                  section === item.id
                    ? 'bg-brand-600 text-white'
                    : 'border border-surface-border bg-surface text-ink-muted hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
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

      {/* 1. PLACEMENTS */}
      {section === 'placements' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className="text-ink-muted">
              Configure placement visibility, rotation, caps, and preview desktop/mobile ad slots. Empty placements collapse automatically.
            </p>
            <div className="inline-flex rounded-xl border border-surface-border bg-surface p-0.5">
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                  previewDevice === 'desktop' ? 'bg-white text-ink shadow-sm' : 'text-ink-muted'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                Desktop Preview
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                  previewDevice === 'mobile' ? 'bg-white text-ink shadow-sm' : 'text-ink-muted'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                Mobile Preview
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {placements.map((plc) => {
              const linkedPkgs = packages
                .filter((p) => p.eligiblePlacements.includes(plc.slug))
                .map((p) => p.name);
              const scheduledOrLiveCamps = campaigns.filter(
                (c) =>
                  c.placementSlug === plc.slug &&
                  (c.status === 'ACTIVE' || c.status === 'SCHEDULED')
              ).length;

              return (
                <div
                  key={plc.slug}
                  className="space-y-3 rounded-2xl border border-surface-border bg-surface p-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-ink">
                        {plc.name}{' '}
                        <span className="ml-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold ring-1 ring-surface-border">
                          {plc.placementKind}
                        </span>
                      </p>
                      <p className="mt-0.5 text-ink-muted">{plc.description}</p>
                      <p className="mt-1 text-[11px] text-ink-subtle">
                        Packages: {linkedPkgs.length > 0 ? linkedPkgs.join(', ') : 'Display campaigns only'} • Active/Scheduled campaigns: {scheduledOrLiveCamps}
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 font-bold text-ink">
                      <input
                        type="checkbox"
                        disabled={!canManageAds}
                        checked={plc.isEnabled}
                        onChange={(e) => {
                          const next = { ...plc, isEnabled: e.target.checked };
                          setPlacements((prev) => prev.map((x) => (x.slug === plc.slug ? next : x)));
                        }}
                      />
                      Enabled
                    </label>
                  </div>

                  {/* Layout Preview Bar */}
                  <div
                    className={`rounded-xl border border-dashed border-surface-border bg-white p-2.5 text-[11px] text-ink-muted ${
                      previewDevice === 'mobile' ? 'max-w-[260px]' : 'w-full'
                    }`}
                  >
                    Preview ({previewDevice}): {plc.isEnabled ? `Up to ${plc.maxVisibleAds} ${plc.placementKind.toLowerCase()} slot(s) • ${plc.rotationMode}` : 'Collapsed (Disabled)'}
                  </div>

                  {canManageAds && (
                    <div className="flex flex-wrap items-end gap-3">
                      <div>
                        <label className="mb-1 block font-semibold">Max Visible Ads</label>
                        <input
                          type="number"
                          min={0}
                          max={20}
                          value={plc.maxVisibleAds}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setPlacements((prev) =>
                              prev.map((x) => (x.slug === plc.slug ? { ...x, maxVisibleAds: val } : x))
                            );
                          }}
                          className="h-8 w-20 rounded-lg border border-surface-border bg-white px-2"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-semibold">Rotation</label>
                        <select
                          value={plc.rotationMode}
                          onChange={(e) => {
                            const val = e.target.value as AdPlacement['rotationMode'];
                            setPlacements((prev) =>
                              prev.map((x) => (x.slug === plc.slug ? { ...x, rotationMode: val } : x))
                            );
                          }}
                          className="h-8 rounded-lg border border-surface-border bg-white px-2"
                        >
                          <option value="ROTATE">Rotate</option>
                          <option value="FIXED">Fixed</option>
                          <option value="RECENCY">Recency</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSavePlacement(plc)}
                        className="h-8 rounded-lg bg-ink px-3 font-bold text-white"
                      >
                        Save Placement
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. DISPLAY CAMPAIGNS */}
      {section === 'campaigns' && (
        <div className="space-y-5">
          {canManageAds ? (
            <form
              onSubmit={handleCreateCampaign}
              className="space-y-3 rounded-2xl border border-surface-border bg-surface p-4 text-xs"
            >
              <h3 className="font-display text-sm font-bold text-ink">
                Create Directly Sold Banner / Video Campaign
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  type="text"
                  required
                  value={advertiserName}
                  onChange={(e) => setAdvertiserName(e.target.value)}
                  placeholder="Advertiser Name (e.g. Slot Nigeria)"
                  className="h-9 rounded-xl border border-surface-border bg-white px-3"
                />
                <select
                  value={campPlacement}
                  onChange={(e) => {
                    const next = e.target.value as AdPlacementSlug;
                    setCampPlacement(next);
                    if (next === 'video_sponsor') setMediaType('VIDEO');
                    else setMediaType('IMAGE');
                  }}
                  className="h-9 rounded-xl border border-surface-border bg-white px-3"
                >
                  {AD_PLACEMENT_SLUGS.filter((slug) =>
                    placements.find((p) => p.slug === slug)?.supportsCampaign !== false
                  ).map((slug) => (
                    <option key={slug} value={slug}>
                      {placements.find((p) => p.slug === slug)?.name || slug}
                    </option>
                  ))}
                </select>
                <select
                  value={campStatus}
                  onChange={(e) => setCampStatus(e.target.value as AdCampaignStatus)}
                  className="h-9 rounded-xl border border-surface-border bg-white px-3"
                >
                  <option value="DRAFT">Draft</option>
                  <option value="SCHEDULED">Scheduled</option>
                  <option value="ACTIVE">Active (Live Immediately)</option>
                  <option value="PAUSED">Paused</option>
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  type="text"
                  required
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="Campaign Headline"
                  className="h-9 rounded-xl border border-surface-border bg-white px-3"
                />
                <input
                  type="text"
                  required
                  value={altText}
                  onChange={(e) => setAltText(e.target.value)}
                  placeholder="Accessible Alt Text *"
                  className="h-9 rounded-xl border border-surface-border bg-white px-3"
                />
                <input
                  type="text"
                  required
                  value={ctaLabel}
                  onChange={(e) => setCtaLabel(e.target.value)}
                  placeholder="CTA Label (e.g. Shop Now)"
                  className="h-9 rounded-xl border border-surface-border bg-white px-3"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={mediaUrl}
                    onChange={(e) => setMediaUrl(e.target.value)}
                    placeholder={
                      mediaType === 'VIDEO'
                        ? 'Video MP4/WebM URL (/api/uploads/...)'
                        : 'Desktop Image URL (/api/uploads/...)'
                    }
                    className="h-9 flex-1 rounded-xl border border-surface-border bg-white px-3"
                  />
                  <label className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl border border-surface-border bg-white px-2.5 font-semibold text-ink">
                    <ImagePlus className="h-3.5 w-3.5" />
                    Upload
                    <input
                      type="file"
                      accept={mediaType === 'VIDEO' ? 'video/mp4,video/webm' : 'image/jpeg,image/png,image/webp'}
                      onChange={(e) => handleUploadCampaignMedia(e, 'mediaUrl')}
                      className="sr-only"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  required
                  value={destinationUrl}
                  onChange={(e) => setDestinationUrl(e.target.value)}
                  placeholder="Destination URL (https://... or /path)"
                  className="h-9 rounded-xl border border-surface-border bg-white px-3"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={mobileMediaUrl}
                  onChange={(e) => setMobileMediaUrl(e.target.value)}
                  placeholder="Optional Mobile Artwork URL"
                  className="h-9 rounded-xl border border-surface-border bg-white px-3"
                />
                {mediaType === 'VIDEO' && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={posterUrl}
                      onChange={(e) => setPosterUrl(e.target.value)}
                      placeholder="Lightweight Video Poster Image URL *"
                      className="h-9 flex-1 rounded-xl border border-surface-border bg-white px-3"
                    />
                    <label className="inline-flex h-9 cursor-pointer items-center rounded-xl border border-surface-border bg-white px-2.5 font-semibold">
                      Poster
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => handleUploadCampaignMedia(e, 'posterUrl')}
                        className="sr-only"
                      />
                    </label>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                <select
                  value={targetCategory}
                  onChange={(e) => setTargetCategory(e.target.value)}
                  className="h-9 rounded-xl border border-surface-border bg-white px-2"
                >
                  <option value="">All Categories</option>
                  {CATEGORIES.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.shortLabel}
                    </option>
                  ))}
                </select>
                <select
                  value={targetState}
                  onChange={(e) => setTargetState(e.target.value)}
                  className="h-9 rounded-xl border border-surface-border bg-white px-2"
                >
                  <option value="">All States</option>
                  {ALL_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <select
                  value={targetOriginCountry}
                  onChange={(e) => setTargetOriginCountry(e.target.value)}
                  className="h-9 rounded-xl border border-surface-border bg-white px-2"
                >
                  <option value="">All Abroad Routes</option>
                  <option value="United Kingdom">UK → Nigeria</option>
                  <option value="United States">USA → Nigeria</option>
                  <option value="China">China → Nigeria</option>
                </select>
                <input
                  type="datetime-local"
                  aria-label="Start date time"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="h-9 rounded-xl border border-surface-border bg-white px-2"
                />
                <input
                  type="datetime-local"
                  aria-label="End date time"
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="h-9 rounded-xl border border-surface-border bg-white px-2"
                />
              </div>

              <button type="submit" className="h-9 rounded-xl bg-brand-600 px-4 font-bold text-white">
                Save &amp; Publish Campaign
              </button>
            </form>
          ) : (
            <p className="rounded-2xl bg-surface p-4 text-xs text-ink-muted">
              Display campaign creation and publishing is restricted to Super Admins (`settings.manage`).
            </p>
          )}

          <div className="space-y-2.5">
            {campaigns.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface p-3.5 text-xs"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-ink">{c.advertiserName}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase ring-1 ring-surface-border">
                      {c.status}
                    </span>
                    <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-800">
                      {c.placementSlug}
                    </span>
                  </div>
                  <p className="mt-0.5 text-ink-muted">
                    {c.headline || c.altText} • Views: <strong>{c.impressionsCount}</strong> • Clicks:{' '}
                    <strong>{c.clicksCount}</strong>
                    {c.mediaType === 'VIDEO' ? ` • Plays: ${c.videoPlaysCount}` : ''}
                  </p>
                </div>
                {canManageAds && (
                  <div className="flex gap-1.5">
                    {c.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => handleCampaignStatus(c.id, 'PAUSED')}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-200 bg-white px-2.5 font-semibold text-amber-800"
                      >
                        <PauseCircle className="h-3.5 w-3.5" />
                        Pause Now
                      </button>
                    )}
                    {c.status !== 'ACTIVE' && c.status !== 'ENDED' && (
                      <button
                        type="button"
                        onClick={() => handleCampaignStatus(c.id, 'ACTIVE')}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-2.5 font-semibold text-white"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        Activate
                      </button>
                    )}
                    {c.status !== 'ENDED' && (
                      <button
                        type="button"
                        onClick={() => handleCampaignStatus(c.id, 'ENDED')}
                        className="h-8 rounded-lg border border-surface-border bg-white px-2.5 font-semibold text-ink-muted"
                      >
                        End
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. BOOST REQUESTS REVIEW QUEUE */}
      {section === 'boosts' && (
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-bold text-ink">Reviewer Note (for audit trail &amp; owner alert)</label>
            <input
              type="text"
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              className="h-9 w-full rounded-xl border border-surface-border bg-surface px-3"
            />
          </div>

          {boosts.length === 0 ? (
            <p className="rounded-2xl bg-surface p-5 text-center text-ink-muted">
              No boost requests submitted yet.
            </p>
          ) : (
            boosts.map((b) => (
              <div
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface p-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-ink">
                      {b.packageNameSnapshot} ({formatNaira(b.agreedPriceNgn)})
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase ring-1 ring-surface-border">
                      {b.status}
                    </span>
                    <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-800">
                      {b.targetType}: {b.targetId}
                    </span>
                  </div>
                  <p className="text-ink-muted">
                    Owner: {b.ownerName || b.ownerUserId} • {b.agreedDurationDays}d •{' '}
                    <Eye className="inline h-3 w-3" /> {b.impressionsCount} imp / {b.opensCount} opens /{' '}
                    {b.enquiriesCount} enq • {formatRelativeTime(b.createdAt)}
                  </p>
                  {b.adminNote && <p className="text-accent-700">Note: {b.adminNote}</p>}
                </div>

                {canReviewBoosts && ['PENDING_REVIEW', 'CHANGES_REQUESTED'].includes(b.status) && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleReviewBoost(b.id, 'APPROVE')}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-3 font-bold text-white"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewBoost(b.id, 'REQUEST_CHANGES')}
                      className="h-8 rounded-lg border border-amber-200 bg-white px-3 font-semibold text-amber-800"
                    >
                      Request Changes
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewBoost(b.id, 'REJECT')}
                      className="h-8 rounded-lg border border-red-200 bg-white px-3 font-semibold text-red-700"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* 4. BOOST PACKAGES */}
      {section === 'packages' && (
        <div className="space-y-3 text-xs">
          <p className="text-ink-muted">
            Editing package pricing applies strictly to future boost submissions; approved or active requests retain their locked agreed snapshot price.
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {packages.map((pkg) => (
              <div key={pkg.id} className="space-y-2 rounded-2xl border border-surface-border bg-surface p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-ink">{pkg.name}</span>
                  <span className="text-sm font-extrabold text-brand-700">
                    {formatNaira(pkg.priceNgn)}
                  </span>
                </div>
                <p className="text-ink-muted">{pkg.description}</p>
                <p className="text-[11px] text-ink-subtle">
                  Duration: {pkg.durationDays}d
                  {pkg.carouselDays > 0 ? ` (+${pkg.carouselDays}d carousel)` : ''} • Targets:{' '}
                  {pkg.compatibleTargetTypes.join(', ')}
                </p>
                <p className="text-[11px] text-ink-subtle">
                  Placements: {pkg.eligiblePlacements.join(', ')}
                </p>
                {canManageAds && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPkgId(pkg.id);
                      setPkgPrice(String(pkg.priceNgn));
                      setPkgDuration(String(pkg.durationDays));
                      setPkgCarouselDays(String(pkg.carouselDays));
                    }}
                    className="h-8 rounded-lg border border-surface-border bg-white px-3 font-semibold text-ink"
                  >
                    Edit Package Pricing
                  </button>
                )}
              </div>
            ))}
          </div>

          {canManageAds && editingPkgId && (
            <form
              onSubmit={handleSavePackage}
              className="flex flex-wrap items-end gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-4"
            >
              <div>
                <label className="mb-1 block font-bold text-ink">Price (₦)</label>
                <input
                  type="number"
                  min={100}
                  required
                  value={pkgPrice}
                  onChange={(e) => setPkgPrice(e.target.value)}
                  className="h-9 w-28 rounded-lg border border-surface-border bg-white px-2.5"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-ink">Duration (days)</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  required
                  value={pkgDuration}
                  onChange={(e) => setPkgDuration(e.target.value)}
                  className="h-9 w-24 rounded-lg border border-surface-border bg-white px-2.5"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-ink">Carousel (days)</label>
                <input
                  type="number"
                  min={0}
                  max={90}
                  value={pkgCarouselDays}
                  onChange={(e) => setPkgCarouselDays(e.target.value)}
                  className="h-9 w-24 rounded-lg border border-surface-border bg-white px-2.5"
                />
              </div>
              <button type="submit" className="h-9 rounded-lg bg-brand-600 px-4 font-bold text-white">
                Save Package
              </button>
              <button
                type="button"
                onClick={() => setEditingPkgId(null)}
                className="h-9 rounded-lg border border-surface-border bg-white px-3 font-semibold"
              >
                Cancel
              </button>
            </form>
          )}
        </div>
      )}

      {shareSummary.length > 0 && (
        <div className="rounded-2xl border border-surface-border bg-surface p-3.5 text-xs">
          <p className="mb-1.5 flex items-center gap-1.5 font-bold text-ink">
            <Share2 className="h-3.5 w-3.5 text-brand-600" />
            Free Social Share Funnel
          </p>
          <div className="flex flex-wrap gap-3 text-ink-muted">
            {shareSummary.map((r, i) => (
              <span key={i}>
                {r.event_kind} ({r.channel || 'direct'}): <strong className="text-ink">{r.cnt}</strong>
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
