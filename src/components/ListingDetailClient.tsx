'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Flag,
  HandCoins,
  Lock,
  MapPin,
  MessageSquare,
  PhoneCall,
  Share2,
  ShieldAlert,
  Star,
  Store,
  X,
} from 'lucide-react';
import { CATEGORY_MAP, CONDITION_LABELS } from '@/lib/categories';
import {
  buildWhatsAppShareUrl,
  formatMemberSince,
  formatNaira,
  formatRelativeTime,
} from '@/lib/format';
import type { ListingWithSeller } from '@/lib/types';
import { useAuth } from './AuthProvider';
import { ListingCard } from './ListingCard';
import { VerificationBadges } from './VerificationBadges';

export function ListingDetailClient({
  listing,
  related,
  shareUrl,
}: {
  listing: ListingWithSeller;
  related: ListingWithSeller[];
  shareUrl: string;
}) {
  const router = useRouter();
  const { user } = useAuth();

  const photos =
    listing.photos.length > 0
      ? listing.photos
      : [{ id: 'fallback', url: '/seed/iphone-14-pro.svg', order: 0 }];
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [saved, setSaved] = useState(Boolean(listing.isSaved));
  const [savesCount, setSavesCount] = useState(listing.savesCount);

  // Modals / Drawers
  const [showShareModal, setShowShareModal] = useState(false);
  const [copied, setCopied] = useState(false);

  const [showOfferModal, setShowOfferModal] = useState(false);
  const [offerAmount, setOfferAmount] = useState(String(Math.round(listing.priceNgn * 0.9)));
  const [offerNote, setOfferNote] = useState('');
  const [messageText, setMessageText] = useState(
    `Hello, is "${listing.title}" still available for inspection in ${listing.city}?`
  );
  const [submittingChat, setSubmittingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState('Suspected scam or misleading info');
  const [reportDetails, setReportDetails] = useState('');
  const [reportStatus, setReportStatus] = useState<string | null>(null);

  const [showCallbackModal, setShowCallbackModal] = useState(false);
  const [callbackName, setCallbackName] = useState(user?.fullName ?? '');
  const [callbackPhone, setCallbackPhone] = useState(user?.phoneE164 ?? '+234');
  const [callbackTime, setCallbackTime] = useState('Today between 12pm and 5pm');
  const [callbackStatus, setCallbackStatus] = useState<string | null>(null);

  const isOwner = user?.id === listing.sellerId;
  const categoryDef = CATEGORY_MAP[listing.category];
  const whatsAppUrl = buildWhatsAppShareUrl({
    title: listing.title,
    priceNgn: listing.priceNgn,
    location: `${listing.area}, ${listing.city}, ${listing.state}`,
    url: shareUrl,
  });

  async function handleToggleSave() {
    if (!user) {
      router.push('/account');
      return;
    }
    const res = await fetch(`/api/listings/${listing.id}/save`, { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      setSaved(Boolean(data.saved));
      setSavesCount(data.savesCount ?? savesCount);
    }
  }

  async function handleCopyLink() {
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleStartChat(withOffer: boolean) {
    if (!user) {
      router.push('/account');
      return;
    }
    setSubmittingChat(true);
    setChatError(null);
    try {
      const payload: {
        listingId: string;
        initialMessage?: string;
        offerAmountNgn?: number;
        offerNote?: string;
      } = {
        listingId: listing.id,
        initialMessage: withOffer ? undefined : messageText,
      };
      if (withOffer) {
        const parsed = Number(offerAmount);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          throw new Error('Enter a valid offer amount in ₦.');
        }
        payload.offerAmountNgn = parsed;
        payload.offerNote = offerNote;
      }

      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start conversation.');
      router.push(`/inbox/${data.conversation.conversation.id}`);
    } catch (e) {
      setChatError(e instanceof Error ? e.message : 'Unable to send enquiry.');
    } finally {
      setSubmittingChat(false);
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      router.push('/account');
      return;
    }
    setReportStatus(null);
    const res = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetType: 'listing',
        targetListingId: listing.id,
        targetUserId: listing.sellerId,
        reason: reportReason,
        details: reportDetails,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setReportStatus(data.error || 'Failed to submit report.');
      return;
    }
    setReportStatus('Report submitted. Our Trust & Moderation team will review it.');
    setTimeout(() => {
      setShowReportModal(false);
      setReportStatus(null);
    }, 1500);
  }

  async function handleSubmitCallback(e: React.FormEvent) {
    e.preventDefault();
    setCallbackStatus(null);
    const res = await fetch(`/api/listings/${listing.id}/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: callbackName || user?.fullName || 'Buyer',
        phone: callbackPhone,
        preferredTime: callbackTime,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setCallbackStatus(data.error || 'Could not send callback request.');
      return;
    }
    setCallbackStatus('Callback request sent! The seller has been alerted.');
    setTimeout(() => {
      setShowCallbackModal(false);
      setCallbackStatus(null);
    }, 1500);
  }

  return (
    <div className="space-y-8">
      {/* Breadcrumbs */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <Link href="/" className="hover:text-ink hover:underline">
          Browse
        </Link>
        <span>/</span>
        <span>{categoryDef.label}</span>
        <span>/</span>
        <span className="truncate font-medium text-ink">{listing.title}</span>
      </nav>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Photos & Specs */}
        <div className="space-y-6 lg:col-span-7">
          {/* Gallery */}
          <div className="overflow-hidden rounded-3xl border border-surface-border bg-white shadow-card">
            <div className="relative aspect-[4/3] w-full bg-surface-muted">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photos[activePhotoIndex]?.url}
                alt={listing.title}
                className="h-full w-full object-cover"
              />
              {listing.status !== 'active' && (
                <div className="absolute inset-x-0 top-0 bg-accent-600/95 px-4 py-2 text-center text-xs font-bold uppercase tracking-wider text-white">
                  Status: {listing.status}
                </div>
              )}
              {photos.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    onClick={() =>
                      setActivePhotoIndex((i) => (i === 0 ? photos.length - 1 : i - 1))
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-ink shadow hover:bg-white"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    onClick={() =>
                      setActivePhotoIndex((i) => (i === photos.length - 1 ? 0 : i + 1))
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-ink shadow hover:bg-white"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>

            {photos.length > 1 && (
              <div className="flex gap-2 overflow-x-auto p-3">
                {photos.map((photo, idx) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => setActivePhotoIndex(idx)}
                    className={`relative h-16 w-20 shrink-0 overflow-hidden rounded-xl border-2 transition ${
                      idx === activePhotoIndex ? 'border-brand-600' : 'border-transparent opacity-70'
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.url} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Description & Specs */}
          <div className="space-y-5 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
            <div>
              <h2 className="text-base font-bold text-ink">Item Specifications</h2>
              <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-surface p-3">
                  <dt className="text-[11px] font-medium text-ink-muted">Category</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-ink">{categoryDef.shortLabel}</dd>
                </div>
                {listing.condition !== 'not_applicable' && (
                  <div className="rounded-xl bg-surface p-3">
                    <dt className="text-[11px] font-medium text-ink-muted">Condition</dt>
                    <dd className="mt-0.5 text-sm font-semibold text-ink">
                      {CONDITION_LABELS[listing.condition]}
                    </dd>
                  </div>
                )}
                {categoryDef.fields.map((field) => {
                  const val = listing.attributes[field.key];
                  if (val === undefined || val === null || val === '') return null;
                  return (
                    <div key={field.key} className="rounded-xl bg-surface p-3">
                      <dt className="text-[11px] font-medium text-ink-muted">{field.label}</dt>
                      <dd className="mt-0.5 text-sm font-semibold text-ink">
                        {String(val)}
                        {field.unit ? ` ${field.unit}` : ''}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>

            <div className="border-t border-surface-border pt-4">
              <h2 className="text-base font-bold text-ink">Description</h2>
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink-muted">
                {listing.description}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-border pt-4 text-xs text-ink-subtle">
              <span>Posted {formatRelativeTime(listing.renewedAt)}</span>
              <span>
                {listing.viewsCount} views • {savesCount} saves • {listing.enquiriesCount}{' '}
                enquiries
              </span>
            </div>
          </div>
        </div>

        {/* Right Column: Price, Actions & Seller Card */}
        <div className="space-y-5 lg:col-span-5">
          <div className="space-y-4 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-3xl font-extrabold tracking-tight text-brand-700">
                  {formatNaira(listing.priceNgn)}
                </p>
                {listing.previousPriceNgn && listing.previousPriceNgn > listing.priceNgn && (
                  <p className="text-xs text-ink-subtle line-through">
                    Was {formatNaira(listing.previousPriceNgn)}
                  </p>
                )}
              </div>
              {listing.isNegotiable ? (
                <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
                  Negotiable
                </span>
              ) : (
                <span className="rounded-full bg-surface-muted px-3 py-1 text-xs font-semibold text-ink-muted">
                  Firm Price
                </span>
              )}
            </div>

            {listing.status === 'pending_review' && (
              <div className="rounded-2xl border border-accent-200 bg-accent-50 p-3 text-xs font-medium text-accent-700">
                <strong>Held for Moderation Review:</strong>{' '}
                {listing.moderationNote ||
                  'This listing is pending moderator approval before becoming publicly searchable.'}
              </div>
            )}

            <h1 className="font-display text-2xl font-bold leading-snug text-ink">
              {listing.title}
            </h1>

            <div className="flex items-start gap-2 rounded-2xl bg-surface p-3 text-sm text-ink">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-accent-500" />
              <div>
                <p className="font-semibold">
                  {listing.area}, {listing.city}, {listing.state}
                </p>
                <p className="text-xs text-ink-muted">
                  Approximate area shown publicly. Ask seller in chat for exact meetup landmark.
                </p>
              </div>
            </div>

            {chatError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
                {chatError}
              </div>
            )}

            {/* Primary Actions */}
            {isOwner ? (
              <div className="space-y-2.5">
                <div className="rounded-xl bg-brand-50 p-3 text-xs font-medium text-brand-800">
                  This is your listing. Manage availability, renewals, and edits from your
                  dashboard.
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <Link
                    href={`/sell/${listing.id}`}
                    className="flex h-11 items-center justify-center rounded-xl bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700"
                  >
                    Edit Listing
                  </Link>
                  <Link
                    href="/account"
                    className="flex h-11 items-center justify-center rounded-xl border border-surface-border bg-white text-sm font-semibold text-ink hover:bg-surface-muted"
                  >
                    Seller Dashboard
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={submittingChat || listing.status === 'sold'}
                  onClick={() => handleStartChat(false)}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-50"
                >
                  <MessageSquare className="h-4 w-4" />
                  {listing.status === 'sold'
                    ? 'Item Marked as Sold'
                    : submittingChat
                      ? 'Opening chat...'
                      : 'Message Seller'}
                </button>

                {listing.isNegotiable ? (
                  <button
                    type="button"
                    disabled={listing.status === 'sold' || listing.status === 'pending_review'}
                    onClick={() => setShowOfferModal(true)}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent-500 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-600 disabled:opacity-50"
                  >
                    <HandCoins className="h-4 w-4" />
                    Make a Structured Offer
                  </button>
                ) : (
                  <div className="rounded-xl border border-surface-border bg-surface px-3 py-2.5 text-center text-xs font-semibold text-ink-muted">
                    Firm price listing — offers are disabled by seller
                  </div>
                )}

                <button
                  type="button"
                  disabled={listing.status !== 'active'}
                  onClick={() => {
                    if (!callbackName && user?.fullName) setCallbackName(user.fullName);
                    if (callbackPhone === '+234' && user?.phoneE164) setCallbackPhone(user.phoneE164);
                    setShowCallbackModal(true);
                  }}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-brand-200 bg-brand-50 text-xs font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-50"
                >
                  <PhoneCall className="h-4 w-4" />
                  Request Call Back (+234)
                </button>
              </div>
            )}

            {/* Save, Share, Report Bar */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={handleToggleSave}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition ${
                  saved
                    ? 'border-brand-600 bg-brand-50 text-brand-700'
                    : 'border-surface-border bg-white text-ink hover:bg-surface-muted'
                }`}
              >
                <Bookmark className={`h-4 w-4 ${saved ? 'fill-current' : ''}`} />
                {saved ? 'Saved' : 'Save'}
              </button>

              <button
                type="button"
                onClick={() => setShowShareModal(true)}
                className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-surface-border bg-white text-xs font-semibold text-ink hover:bg-surface-muted"
              >
                <Share2 className="h-4 w-4 text-brand-600" />
                Share / WA
              </button>

              <button
                type="button"
                onClick={() => setShowReportModal(true)}
                className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-surface-border bg-white text-xs font-semibold text-ink-muted hover:bg-red-50 hover:text-red-700"
              >
                <Flag className="h-4 w-4" />
                Report
              </button>
            </div>
          </div>

          {/* Seller Trust Card */}
          <div className="space-y-4 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                {listing.seller.avatarUrl ? (
                  <span className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl bg-brand-100 ring-1 ring-surface-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={listing.seller.avatarUrl}
                      alt={listing.seller.businessName || listing.seller.fullName}
                      className="h-full w-full object-cover"
                    />
                  </span>
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-lg font-bold text-brand-700">
                    {(listing.seller.businessName || listing.seller.fullName)
                      .charAt(0)
                      .toUpperCase()}
                  </div>
                )}
                <div>
                  <h3 className="font-bold text-ink">
                    {listing.seller.businessName || listing.seller.fullName}
                  </h3>
                  <p className="text-xs text-ink-muted">
                    Member since {formatMemberSince(listing.seller.createdAt)} •{' '}
                    {listing.seller.city}, {listing.seller.state}
                  </p>
                </div>
              </div>
            </div>

            <VerificationBadges
              phoneVerified={listing.seller.phoneVerified}
              emailVerified={listing.seller.emailVerified}
              idVerified={listing.seller.idVerified}
              externalVerified={listing.seller.externalVerified}
            />

            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-surface p-3 text-xs">
              <div className="flex items-center gap-1.5 text-ink-muted">
                <Clock className="h-3.5 w-3.5 text-brand-600" />
                <span>Last seen {formatRelativeTime(listing.seller.lastActiveAt)}</span>
              </div>
              <div className="flex items-center gap-1.5 text-ink-muted">
                <Star className="h-3.5 w-3.5 fill-accent-500 text-accent-500" />
                <span>
                  {listing.seller.avgRating !== null
                    ? `${listing.seller.avgRating} (${listing.seller.reviewCount} reviews)`
                    : 'No reviews yet'}
                </span>
              </div>
              {listing.seller.responseRatePct !== null && (
                <div className="col-span-2 text-ink-muted">
                  <strong className="text-ink">{listing.seller.responseRatePct}%</strong> chat
                  response rate
                  {listing.seller.avgResponseMinutes !== null
                    ? ` • avg ${listing.seller.avgResponseMinutes} min reply`
                    : ''}
                </div>
              )}
            </div>

            <div className="flex items-start gap-2 rounded-xl bg-surface p-3 text-xs text-ink-muted">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" />
              <span>
                Personal phone numbers stay private by default. Sellers can choose to share
                collection details inside your private chat.
              </span>
            </div>

            {listing.seller.accountType === 'business' && listing.seller.businessSlug && (
              <Link
                href={`/store/${listing.seller.businessSlug}`}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-brand-200 bg-brand-50 text-xs font-semibold text-brand-800 hover:bg-brand-100"
              >
                <Store className="h-4 w-4" />
                Visit Business Storefront
              </Link>
            )}
          </div>

          {/* Safe Collection Reminder */}
          <div className="flex items-start gap-3 rounded-2xl border border-accent-200 bg-accent-50/70 p-4 text-xs text-accent-700">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">Safe Nigerian Meetup Tips</p>
              <p className="mt-0.5 leading-relaxed">
                Meet in a public daytime spot (mall, bank plaza, or verified shop). Test the item
                thoroughly before paying. Marketly never collects escrow or advance fees.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Related Listings */}
      {related.length > 0 && (
        <section className="space-y-4 border-t border-surface-border pt-6">
          <h2 className="font-display text-xl font-bold text-ink">
            More in {categoryDef.label}
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 sm:gap-4">
            {related.map((item) => (
              <ListingCard key={item.id} listing={item} />
            ))}
          </div>
        </section>
      )}

      {/* WhatsApp & Link Share Modal */}
      {showShareModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-elevated">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-ink">Share Listing</h3>
              <button
                type="button"
                aria-label="Close share dialog"
                onClick={() => setShowShareModal(false)}
                className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-1 text-xs text-ink-muted">
              WhatsApp link preview showing item photo, title, and price:
            </p>

            {/* WhatsApp Preview Card */}
            <div className="mt-3 overflow-hidden rounded-2xl border border-surface-border bg-[#E7F8EE]">
              <div className="flex gap-3 p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photos[0].url}
                  alt={listing.title}
                  className="h-20 w-24 shrink-0 rounded-xl object-cover bg-white"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    Marketly Nigeria
                  </p>
                  <p className="line-clamp-2 text-sm font-bold text-ink">{listing.title}</p>
                  <p className="mt-1 text-base font-extrabold text-brand-700">
                    {formatNaira(listing.priceNgn)}
                  </p>
                  <p className="truncate text-[11px] text-ink-muted">
                    {listing.city}, {listing.state}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-2.5">
              <a
                href={whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#25D366] text-sm font-bold text-white shadow-sm hover:brightness-95"
              >
                <Share2 className="h-4 w-4" />
                Share on WhatsApp
              </a>

              <button
                type="button"
                onClick={handleCopyLink}
                className="flex h-11 items-center justify-center gap-2 rounded-xl border border-surface-border bg-surface text-sm font-semibold text-ink hover:bg-surface-muted"
              >
                {copied ? <Check className="h-4 w-4 text-brand-600" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Link copied!' : 'Copy shareable link'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Make an Offer Modal */}
      {showOfferModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-elevated">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-ink">Make a Structured Offer</h3>
              <button
                type="button"
                aria-label="Close offer dialog"
                onClick={() => setShowOfferModal(false)}
                className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-1 text-xs text-ink-muted">
              Listed price: <strong className="text-ink">{formatNaira(listing.priceNgn)}</strong>
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-ink">
                  Your Offer (₦)
                </label>
                <input
                  type="number"
                  min={1}
                  value={offerAmount}
                  onChange={(e) => setOfferAmount(e.target.value)}
                  className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-base font-bold text-ink focus:border-brand-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-ink">
                  Message to seller (optional)
                </label>
                <textarea
                  rows={2}
                  value={offerNote}
                  onChange={(e) => setOfferNote(e.target.value)}
                  placeholder="e.g. Can inspect today at Computer Village if accepted."
                  className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm text-ink focus:border-brand-600 focus:outline-none"
                />
              </div>

              <div className="rounded-xl bg-brand-50 p-3 text-xs text-brand-800">
                <strong>No payment collected:</strong> Sending or accepting an offer records an
                agreement on price only. Inspect in person before paying.
              </div>

              {chatError && (
                <p className="text-xs font-semibold text-red-700">{chatError}</p>
              )}

              <button
                type="button"
                disabled={submittingChat}
                onClick={() => handleStartChat(true)}
                className="flex h-11 w-full items-center justify-center rounded-xl bg-accent-500 text-sm font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
              >
                {submittingChat ? 'Sending offer...' : 'Send Offer in Private Chat'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 sm:items-center">
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md space-y-4 rounded-3xl bg-white p-5 shadow-elevated"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-ink">Report Listing</h3>
              <button
                type="button"
                aria-label="Close report dialog"
                onClick={() => setShowReportModal(false)}
                className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">Reason</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="h-11 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              >
                <option>Suspected scam or misleading info</option>
                <option>Prohibited or illegal item</option>
                <option>Seller asked for advance payment before inspection</option>
                <option>Duplicate or spam listing</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">Details</label>
              <textarea
                rows={3}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Share helpful context for moderators..."
                className="w-full rounded-xl border border-surface-border bg-surface p-3 text-sm"
              />
            </div>

            {reportStatus && (
              <p className="rounded-xl bg-brand-50 p-2.5 text-xs font-medium text-brand-800">
                {reportStatus}
              </p>
            )}

            <button
              type="submit"
              className="flex h-11 w-full items-center justify-center rounded-xl bg-red-600 text-sm font-semibold text-white hover:bg-red-700"
            >
              Submit Report
            </button>
          </form>
        </div>
      )}

      {/* Request Call Back Modal */}
      {showCallbackModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 sm:items-center">
          <form
            onSubmit={handleSubmitCallback}
            className="w-full max-w-md space-y-4 rounded-3xl bg-white p-5 shadow-elevated"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-ink">Request a Call Back</h3>
              <button
                type="button"
                aria-label="Close callback dialog"
                onClick={() => setShowCallbackModal(false)}
                className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-ink-muted">
              Leave your Nigerian +234 number so the seller can call you back without exposing their
              personal phone publicly.
            </p>

            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">Your Name</label>
              <input
                type="text"
                required
                value={callbackName}
                onChange={(e) => setCallbackName(e.target.value)}
                placeholder="e.g. Chidi Eze"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">+234 Phone Number</label>
              <input
                type="tel"
                required
                value={callbackPhone}
                onChange={(e) => setCallbackPhone(e.target.value)}
                placeholder="+2348031234567"
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-ink">
                Best Time to Call (optional)
              </label>
              <input
                type="text"
                value={callbackTime}
                onChange={(e) => setCallbackTime(e.target.value)}
                className="h-10 w-full rounded-xl border border-surface-border bg-surface px-3 text-sm"
              />
            </div>

            {callbackStatus && (
              <p className="rounded-xl bg-brand-50 p-2.5 text-xs font-medium text-brand-800">
                {callbackStatus}
              </p>
            )}

            <button
              type="submit"
              className="flex h-11 w-full items-center justify-center rounded-xl bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700"
            >
              Send Callback Request
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
