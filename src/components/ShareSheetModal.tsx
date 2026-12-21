'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  MessageCircle,
  Send,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { appendShareTrackingParam, buildSocialShareCaption } from '@/lib/advertising';

function trackShare(
  eventKind: 'SHARE_TAP' | 'SHARED_VISIT',
  entityType: string,
  entityId: string,
  channel: string
) {
  fetch('/api/advertising/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventKind, entityType, entityId, channel }),
  }).catch(() => {});
}

export function SharedVisitTracker({
  entityType,
  entityId,
}: {
  entityType: 'LISTING' | 'BUYER_REQUEST' | 'ABROAD_REQUEST';
  entityId: string;
}) {
  const sentRef = useRef(false);
  useEffect(() => {
    if (sentRef.current || typeof window === 'undefined') return;
    const ch = new URLSearchParams(window.location.search).get('sh');
    if (ch) {
      sentRef.current = true;
      trackShare('SHARED_VISIT', entityType, entityId, ch);
    }
  }, [entityId, entityType]);
  return null;
}

export function ShareSheetModal({
  open,
  onClose,
  entityType,
  entityId,
  title,
  priceText,
  locationText,
  imageUrl,
  shareUrl,
  kindLabel = 'Marketplace',
}: {
  open: boolean;
  onClose: () => void;
  entityType: 'LISTING' | 'BUYER_REQUEST' | 'ABROAD_REQUEST';
  entityId: string;
  title: string;
  priceText: string;
  locationText: string;
  imageUrl?: string | null;
  shareUrl: string;
  kindLabel?: string;
}) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [cardNotice, setCardNotice] = useState<string | null>(null);
  const [canNativeShare, setCanNativeShare] = useState(false);

  useEffect(() => {
    setCanNativeShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  }, []);

  if (!open) return null;

  const trackedUrl = (channel: string) => appendShareTrackingParam(shareUrl, channel);
  const captionText = buildSocialShareCaption({
    title,
    priceText,
    locationText,
    shareUrl: trackedUrl('social'),
    kindLabel,
  });

  const waHref = `https://wa.me/?text=${encodeURIComponent(
    `${title} — ${priceText} (${locationText}) on Marketly Nigeria: ${trackedUrl('whatsapp')}`
  )}`;
  const fbHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(trackedUrl('facebook'))}`;
  const xHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(
    `${title} — ${priceText} (${locationText})`
  )}&url=${encodeURIComponent(trackedUrl('x'))}`;
  const tgHref = `https://t.me/share/url?url=${encodeURIComponent(trackedUrl('telegram'))}&text=${encodeURIComponent(
    `${title} — ${priceText} (${locationText})`
  )}`;

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(trackedUrl('copy_link'));
    } catch {
      // Ignore clipboard permission denials in headless browsers
    }
    trackShare('SHARE_TAP', entityType, entityId, 'copy_link');
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  async function handleCopyCaption() {
    try {
      await navigator.clipboard.writeText(captionText);
    } catch {
      // Ignore clipboard fallback
    }
    trackShare('SHARE_TAP', entityType, entityId, 'tiktok_card');
    setCopiedCaption(true);
    setTimeout(() => setCopiedCaption(false), 2000);
  }

  async function handleNativeShare() {
    trackShare('SHARE_TAP', entityType, entityId, 'native');
    try {
      await navigator.share({
        title: `${title} (${priceText})`,
        text: `${title} — ${priceText} in ${locationText}`,
        url: trackedUrl('native'),
      });
    } catch {
      // User cancelled native share sheet
    }
  }

  async function handleDownloadShareCard() {
    trackShare('SHARE_TAP', entityType, entityId, 'instagram_card');
    setCardNotice(null);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1080;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Brand card background (using public listing info only)
      ctx.fillStyle = '#0D5E43';
      ctx.fillRect(0, 0, 1080, 1080);

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(48, 48, 984, 984);

      ctx.fillStyle = '#0D5E43';
      ctx.fillRect(48, 48, 984, 118);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 44px sans-serif';
      ctx.fillText('MARKETLY NIGERIA', 90, 122);

      // Draw public post artwork if available
      if (imageUrl) {
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            ctx.drawImage(img, 90, 200, 900, 460);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = imageUrl;
        });
      } else {
        ctx.fillStyle = '#F3F6F4';
        ctx.fillRect(90, 200, 900, 460);
        ctx.fillStyle = '#0D5E43';
        ctx.font = 'bold 48px sans-serif';
        ctx.fillText(kindLabel.toUpperCase(), 130, 440);
      }

      ctx.fillStyle = '#14201A';
      ctx.font = 'bold 44px sans-serif';
      ctx.fillText(title.slice(0, 38), 90, 740);

      ctx.fillStyle = '#0D5E43';
      ctx.font = 'bold 64px sans-serif';
      ctx.fillText(priceText, 90, 830);

      ctx.fillStyle = '#4B5E54';
      ctx.font = '34px sans-serif';
      ctx.fillText(locationText, 90, 900);
      ctx.font = '28px sans-serif';
      ctx.fillText('Find & negotiate safely on Marketly', 90, 975);

      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `marketly-share-${entityId}.png`;
      a.click();
      setCardNotice('Share card PNG downloaded cleanly.');
    } catch {
      setCardNotice('Share card ready (copy caption below).');
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 sm:items-center">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-elevated">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-ink">Share Post</h3>
          <button
            type="button"
            aria-label="Close share dialog"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Public Preview Card */}
        <div className="mt-3 overflow-hidden rounded-2xl border border-surface-border bg-[#E7F8EE] p-3">
          <div className="flex gap-3">
            {imageUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={imageUrl}
                alt={title}
                className="h-20 w-24 shrink-0 rounded-xl bg-white object-cover"
              />
            ) : (
              <div className="flex h-20 w-24 shrink-0 items-center justify-center rounded-xl bg-white text-xs font-bold text-brand-700">
                {kindLabel}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-brand-700">
                Marketly Nigeria
              </p>
              <p className="line-clamp-2 text-sm font-bold text-ink">{title}</p>
              <p className="mt-1 text-base font-extrabold text-brand-700">{priceText}</p>
              <p className="truncate text-[11px] text-ink-muted">{locationText}</p>
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackShare('SHARE_TAP', entityType, entityId, 'whatsapp')}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#25D366] font-bold text-white hover:brightness-95"
          >
            <MessageCircle className="h-4 w-4" />
            WhatsApp
          </a>
          <a
            href={fbHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackShare('SHARE_TAP', entityType, entityId, 'facebook')}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#1877F2] font-bold text-white hover:brightness-95"
          >
            Facebook
          </a>
          <a
            href={xHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackShare('SHARE_TAP', entityType, entityId, 'x')}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-ink font-bold text-white hover:opacity-90"
          >
            Share on X
          </a>
          <a
            href={tgHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackShare('SHARE_TAP', entityType, entityId, 'telegram')}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#229ED9] font-bold text-white hover:brightness-95"
          >
            <Send className="h-3.5 w-3.5" />
            Telegram
          </a>
        </div>

        <div className="mt-2.5 flex flex-col gap-2 text-xs">
          <button
            type="button"
            onClick={handleCopyLink}
            className="flex h-10 items-center justify-center gap-2 rounded-xl border border-surface-border bg-surface font-semibold text-ink hover:bg-surface-muted"
          >
            {copiedLink ? <Check className="h-4 w-4 text-brand-600" /> : <Copy className="h-4 w-4" />}
            {copiedLink ? 'Link copied!' : 'Copy link'}
          </button>

          {canNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="flex h-10 items-center justify-center gap-2 rounded-xl border border-brand-200 bg-brand-50 font-semibold text-brand-800 hover:bg-brand-100"
            >
              <Smartphone className="h-4 w-4" />
              More Share Apps (Native)
            </button>
          )}
        </div>

        <div className="mt-4 space-y-2 rounded-2xl border border-surface-border bg-surface p-3 text-xs">
          <p className="flex items-center gap-1.5 font-bold text-ink">
            <Share2 className="h-3.5 w-3.5 text-accent-500" />
            Instagram &amp; TikTok Share Card
          </p>
          <p className="text-[11px] text-ink-muted">
            Uses public listing info only. Download the card image or copy the caption below.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadShareCard}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent-500 px-3 font-bold text-white hover:bg-accent-600"
            >
              <Download className="h-3.5 w-3.5" />
              Download Share Card
            </button>
            <button
              type="button"
              onClick={handleCopyCaption}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-surface-border bg-white px-3 font-semibold text-ink hover:bg-surface-muted"
            >
              {copiedCaption ? <Check className="h-3.5 w-3.5 text-brand-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedCaption ? 'Caption copied!' : 'Copy Caption'}
            </button>
          </div>
          {cardNotice && <p className="text-[11px] font-semibold text-brand-700">{cardNotice}</p>}
          <textarea
            readOnly
            rows={3}
            value={captionText}
            className="w-full rounded-xl border border-surface-border bg-white p-2 text-[11px] text-ink-muted"
          />
        </div>
      </div>
    </div>
  );
}
