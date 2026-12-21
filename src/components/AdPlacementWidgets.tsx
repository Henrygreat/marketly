'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Play, Sparkles } from 'lucide-react';
import type { AdCampaign, AdPlacementSlug } from '@/lib/advertising';

function trackEvent(payload: {
  eventKind: 'CAMPAIGN_IMPRESSION' | 'CAMPAIGN_CLICK' | 'CAMPAIGN_VIDEO_PLAY' | 'BOOST_IMPRESSION';
  entityType: string;
  entityId: string;
  placementSlug: string;
}) {
  fetch('/api/advertising/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

export function useViewableTracker(
  enabled: boolean,
  onVisible: () => void
) {
  const ref = useRef<HTMLDivElement | null>(null);
  const firedRef = useRef(false);

  useEffect(() => {
    firedRef.current = false;
  }, [enabled]);

  useEffect(() => {
    if (!enabled || firedRef.current || !ref.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      firedRef.current = true;
      onVisible();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !firedRef.current) {
          firedRef.current = true;
          onVisible();
          observer.disconnect();
        }
      },
      { threshold: 0.4 }
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [enabled, onVisible]);

  return ref;
}

export function SponsorBannerSlot({
  campaign,
  placementSlug,
}: {
  campaign: AdCampaign | null | undefined;
  placementSlug: AdPlacementSlug;
}) {
  const ref = useViewableTracker(Boolean(campaign), () => {
    if (!campaign) return;
    trackEvent({
      eventKind: 'CAMPAIGN_IMPRESSION',
      entityType: 'CAMPAIGN',
      entityId: campaign.id,
      placementSlug,
    });
  });

  if (!campaign) return null;

  const isExternal = campaign.destinationUrl.startsWith('http');

  function handleClick() {
    if (!campaign) return;
    trackEvent({
      eventKind: 'CAMPAIGN_CLICK',
      entityType: 'CAMPAIGN',
      entityId: campaign.id,
      placementSlug,
    });
  }

  return (
    <div
      ref={ref}
      aria-label={`Advertisement: ${campaign.advertiserName}`}
      className="overflow-hidden rounded-3xl border border-surface-border bg-white shadow-card"
    >
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <div className="h-20 w-32 shrink-0 overflow-hidden rounded-2xl bg-surface-muted sm:h-24 sm:w-44">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={campaign.mobileMediaUrl || campaign.mediaUrl}
              alt={campaign.altText}
              className="h-full w-full object-cover md:hidden"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={campaign.mediaUrl}
              alt={campaign.altText}
              className="hidden h-full w-full object-cover md:block"
            />
          </div>
          <div className="min-w-0 space-y-1">
            <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink-muted">
              Advertisement • {campaign.advertiserName}
            </span>
            <p className="truncate font-display text-base font-bold text-ink">
              {campaign.headline || campaign.altText}
            </p>
            <p className="truncate text-xs text-ink-muted">{campaign.altText}</p>
          </div>
        </div>
        {isExternal ? (
          <a
            href={campaign.destinationUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleClick}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white hover:bg-brand-700"
          >
            {campaign.ctaLabel}
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        ) : (
          <Link
            href={campaign.destinationUrl}
            onClick={handleClick}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white hover:bg-brand-700"
          >
            {campaign.ctaLabel}
          </Link>
        )}
      </div>
    </div>
  );
}

export function VideoSponsorSlot({
  campaign,
}: {
  campaign: AdCampaign | null | undefined;
}) {
  const [playing, setPlaying] = useState(false);

  const ref = useViewableTracker(Boolean(campaign), () => {
    if (!campaign) return;
    trackEvent({
      eventKind: 'CAMPAIGN_IMPRESSION',
      entityType: 'CAMPAIGN',
      entityId: campaign.id,
      placementSlug: 'video_sponsor',
    });
  });

  if (!campaign) return null;

  function handlePlay() {
    if (!campaign) return;
    setPlaying(true);
    trackEvent({
      eventKind: 'CAMPAIGN_VIDEO_PLAY',
      entityType: 'CAMPAIGN',
      entityId: campaign.id,
      placementSlug: 'video_sponsor',
    });
  }

  return (
    <section
      ref={ref}
      aria-label={`Advertisement: ${campaign.advertiserName}`}
      className="overflow-hidden rounded-3xl border border-surface-border bg-white p-4 shadow-card sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink-muted">
            <Sparkles className="h-3 w-3 text-accent-500" />
            Advertisement • Video Sponsor
          </span>
          <h3 className="mt-1 font-display text-base font-bold text-ink">
            {campaign.headline || campaign.advertiserName}
          </h3>
        </div>
        <a
          href={campaign.destinationUrl}
          target={campaign.destinationUrl.startsWith('http') ? '_blank' : undefined}
          rel={campaign.destinationUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
          onClick={() =>
            trackEvent({
              eventKind: 'CAMPAIGN_CLICK',
              entityType: 'CAMPAIGN',
              entityId: campaign.id,
              placementSlug: 'video_sponsor',
            })
          }
          className="inline-flex h-9 items-center rounded-xl bg-brand-600 px-3.5 text-xs font-bold text-white hover:bg-brand-700"
        >
          {campaign.ctaLabel}
        </a>
      </div>

      <div className="relative aspect-video max-h-80 w-full overflow-hidden rounded-2xl bg-ink">
        {playing ? (
          <video
            src={campaign.mediaUrl}
            poster={campaign.posterUrl || undefined}
            controls
            autoPlay
            playsInline
            className="h-full w-full object-contain"
          />
        ) : (
          <button
            type="button"
            onClick={handlePlay}
            aria-label={`Play sponsor video: ${campaign.headline || campaign.advertiserName}`}
            className="group relative flex h-full w-full items-center justify-center text-white"
          >
            {campaign.posterUrl && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={campaign.posterUrl}
                alt={campaign.altText}
                className="h-full w-full object-cover opacity-85 transition group-hover:scale-[1.01]"
              />
            )}
            <span className="absolute inline-flex items-center gap-2 rounded-full bg-white/95 px-5 py-2.5 text-xs font-bold text-ink shadow-elevated transition group-hover:bg-white">
              <Play className="h-4 w-4 fill-brand-600 text-brand-600" />
              Tap to Play Video Ad
            </span>
          </button>
        )}
      </div>
    </section>
  );
}

export function BoostImpressionMarker({
  boostId,
  placementSlug,
}: {
  boostId: string;
  placementSlug: AdPlacementSlug;
}) {
  const ref = useViewableTracker(true, () => {
    trackEvent({
      eventKind: 'BOOST_IMPRESSION',
      entityType: 'BOOST',
      entityId: boostId,
      placementSlug,
    });
  });
  return <span ref={ref} className="sr-only" aria-hidden="true" />;
}
