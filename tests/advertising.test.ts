import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { POST as abroadRequestsPost } from '@/app/api/abroad/requests/route';
import { POST as boostPayPost } from '@/app/api/advertising/boosts/[id]/pay/route';
import { GET as boostsGet, PATCH as boostsPatch, POST as boostsPost } from '@/app/api/advertising/boosts/route';
import { POST as boostWebhookPost } from '@/app/api/advertising/boosts/webhook/route';
import { PATCH as campaignsPatch, POST as campaignsPost } from '@/app/api/advertising/campaigns/route';
import { PATCH as packagesPatch } from '@/app/api/advertising/packages/route';
import { GET as placementsGet, PATCH as placementsPatch } from '@/app/api/advertising/placements/route';
import { POST as trackPost } from '@/app/api/advertising/track/route';
import { POST as adminActionPost } from '@/app/api/admin/route';
import { GET as healthGet } from '@/app/api/health/route';
import { PATCH as listingPatch } from '@/app/api/listings/[id]/route';
import { POST as uploadsPost } from '@/app/api/uploads/route';
import { SandboxMockPaymentProvider } from '@/lib/payments/provider';
import { signStripeWebhookPayload } from '@/lib/payments/stripe';
import { signSessionToken } from '@/lib/server/auth';
import { hashPassword } from '@/lib/server/password';
import { localStore } from '@/lib/server/store';

if (typeof (globalThis as Record<string, unknown>).CustomEvent === 'undefined') {
  class PolyfillCustomEvent<T = unknown> extends Event {
    detail: T;
    constructor(type: string, params?: { detail?: T; bubbles?: boolean; cancelable?: boolean }) {
      super(type, params);
      this.detail = (params?.detail ?? undefined) as T;
    }
  }
  (globalThis as Record<string, unknown>).CustomEvent = PolyfillCustomEvent;
}

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'marketly-ads-'));
const UPLOAD_TEST_DIR = path.join(TEST_DIR, 'uploads');
process.env.MARKETLY_DATA_DIR = TEST_DIR;
process.env.UPLOAD_DIR = UPLOAD_TEST_DIR;
process.env.MARKETLY_BACKEND = 'local';
process.env.MARKETLY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
delete process.env.PAYSTACK_SECRET_KEY;
delete process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE_WEBHOOK_SECRET;
delete process.env.MARKETLY_BOOST_PAYMENT_PROVIDER;

const DB_FILE = path.join(TEST_DIR, 'marketly-db.json');

function addStaff(id: string, email: string, role: 'MODERATOR' | 'SUPER_ADMIN') {
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const now = new Date().toISOString();
  db.profiles.push({
    id,
    fullName: `${role} Staff`,
    email,
    phoneE164: null,
    phonePublic: false,
    accountType: 'individual',
    businessName: null,
    businessSlug: null,
    businessBio: null,
    openingHours: null,
    websiteUrl: null,
    instagramHandle: null,
    state: 'Lagos',
    city: 'Ikeja',
    area: 'Alausa',
    avatarUrl: null,
    phoneVerified: true,
    emailVerified: true,
    idVerified: true,
    businessVerified: false,
    verifiedSeller: false,
    verifiedProvider: false,
    verifiedLogisticsPartner: false,
    verifiedOverseasAgent: false,
    externalVerified: false,
    externalVerifiedAt: null,
    externalVerificationRef: null,
    role,
    isSuspended: false,
    suspensionReason: null,
    lastLoginAt: now,
    lastReauthenticatedAt: now,
    mfaEnabled: true,
    lastActiveAt: now,
    createdAt: now,
    passwordHash: hashPassword(crypto.randomBytes(12).toString('hex')),
    tokenVersion: 1,
  });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function authHeaders(userId: string, json = true) {
  const claims = localStore.issueSessionClaims(userId);
  const token = signSessionToken(userId, claims);
  const base: Record<string, string> = {
    cookie: `marketly_session=${encodeURIComponent(token)}`,
  };
  if (json) base['content-type'] = 'application/json';
  return base;
}

describe('Advertising Placements, Campaigns, Paid Boosts, Free Sharing & Post Edit Fixes', () => {
  beforeEach(() => {
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
    if (fs.existsSync(UPLOAD_TEST_DIR)) fs.rmSync(UPLOAD_TEST_DIR, { recursive: true, force: true });
    localStore.searchListings({});
  });

  afterAll(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it('fixes post-edit sponsor errors (including equivalent timezone formats), enforces admin permissions, and runs campaign scheduling/pausing + empty collapse', async () => {
    addStaff('staff-mod-ads', 'mod.ads@marketly.ng', 'MODERATOR');
    addStaff('staff-sa-ads', 'sa.ads@marketly.ng', 'SUPER_ADMIN');

    // Ordinary seller edits actively promoted listing with equivalent +00:00 timestamp -> 200 (no false 403!)
    const promoted = localStore.getListingById('lst-iphone-14-pro', 'user-chinedu', false)!;
    const altIso = (promoted.promotedUntil || '2026-12-31T00:00:00.000Z').replace('Z', '+00:00');
    const editOk = await listingPatch(
      new NextRequest('http://localhost:3000/api/listings/lst-iphone-14-pro', {
        method: 'PATCH',
        headers: authHeaders('user-chinedu'),
        body: JSON.stringify({
          title: 'iPhone 14 Pro 256GB Edited Cleanly',
          isPromoted: promoted.isPromoted,
          promotedUntil: altIso,
        }),
      }),
      { params: { id: 'lst-iphone-14-pro' } }
    );
    expect(editOk.status).toBe(200);

    // Moderator CANNOT change placement settings, package prices, or publish campaigns (requires settings.manage)
    expect(
      (
        await placementsPatch(
          new NextRequest('http://localhost:3000/api/advertising/placements', {
            method: 'PATCH',
            headers: authHeaders('staff-mod-ads'),
            body: JSON.stringify({ slug: 'homepage_sponsor_banner', isEnabled: false }),
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await packagesPatch(
          new NextRequest('http://localhost:3000/api/advertising/packages', {
            method: 'PATCH',
            headers: authHeaders('staff-mod-ads'),
            body: JSON.stringify({ packageId: 'pkg-quick-boost', priceNgn: 1500 }),
          })
        )
      ).status
    ).toBe(403);

    // Media upload validation for campaign video: fake MZ rejected (400), valid MP4 ftyp accepted (200)
    const fdBadVid = new FormData();
    fdBadVid.append('file', new Blob([new Uint8Array(Buffer.from('MZnotvideo1234'))], { type: 'video/mp4' }), 'bad.mp4');
    expect(
      (
        await uploadsPost(
          new NextRequest('http://localhost:3000/api/uploads', {
            method: 'POST',
            headers: authHeaders('staff-sa-ads', false),
            body: fdBadVid,
          })
        )
      ).status
    ).toBe(400);

    const validMp4 = Buffer.alloc(32);
    validMp4.write('ftypisom', 4, 'ascii');
    const fdOkVid = new FormData();
    fdOkVid.append('file', new Blob([new Uint8Array(validMp4)], { type: 'video/mp4' }), 'ad.mp4');
    const vidUp = await uploadsPost(
      new NextRequest('http://localhost:3000/api/uploads', {
        method: 'POST',
        headers: authHeaders('staff-sa-ads', false),
        body: fdOkVid,
      })
    );
    expect(vidUp.status).toBe(200);
    const { url: videoUrl } = await vidUp.json();

    // Super Admin rejects unsafe javascript: destinationUrl
    expect(
      (
        await campaignsPost(
          new NextRequest('http://localhost:3000/api/advertising/campaigns', {
            method: 'POST',
            headers: authHeaders('staff-sa-ads'),
            body: JSON.stringify({
              advertiserName: 'Unsafe Co',
              placementSlug: 'homepage_sponsor_banner',
              mediaType: 'IMAGE',
              mediaUrl: '/seed/iphone-14-pro.svg',
              altText: 'Banner',
              ctaLabel: 'Click',
              destinationUrl: 'javascript:alert(1)',
              status: 'ACTIVE',
            }),
          })
        )
      ).status
    ).toBe(400);

    // Super Admin creates UK, USA, China targeted Abroad banners + future Scheduled banner + Video Sponsor
    for (const origin of ['United Kingdom', 'United States', 'China'] as const) {
      const cRes = await campaignsPost(
        new NextRequest('http://localhost:3000/api/advertising/campaigns', {
          method: 'POST',
          headers: authHeaders('staff-sa-ads'),
          body: JSON.stringify({
            advertiserName: `${origin} Cargo Partners`,
            placementSlug: 'request_from_abroad',
            mediaType: 'IMAGE',
            mediaUrl: '/seed/iphone-14-pro.svg',
            mobileMediaUrl: '/seed/iphone-14-pro.svg',
            altText: `Ship from ${origin} to Nigeria`,
            headline: `Express ${origin} -> Lagos Freight`,
            ctaLabel: 'Get Quote',
            destinationUrl: '/logistics',
            targetOriginCountry: origin,
            status: 'ACTIVE',
          }),
        })
      );
      expect(cRes.status).toBe(201);
    }

    const futureStart = new Date(Date.now() + 86_400_000).toISOString();
    await campaignsPost(
      new NextRequest('http://localhost:3000/api/advertising/campaigns', {
        method: 'POST',
        headers: authHeaders('staff-sa-ads'),
        body: JSON.stringify({
          advertiserName: 'Future Advertiser',
          placementSlug: 'homepage_sponsor_banner',
          mediaType: 'IMAGE',
          mediaUrl: '/seed/iphone-14-pro.svg',
          altText: 'Future banner',
          ctaLabel: 'Soon',
          destinationUrl: '/',
          status: 'SCHEDULED',
          startsAt: futureStart,
        }),
      })
    );

    const vidCampRes = await campaignsPost(
      new NextRequest('http://localhost:3000/api/advertising/campaigns', {
        method: 'POST',
        headers: authHeaders('staff-sa-ads'),
        body: JSON.stringify({
          advertiserName: 'MTN 5G',
          placementSlug: 'video_sponsor',
          mediaType: 'VIDEO',
          mediaUrl: videoUrl,
          posterUrl: '/seed/iphone-14-pro.svg',
          altText: 'MTN Video Sponsor',
          headline: 'Fastest Fibre & 5G Broadband',
          ctaLabel: 'Explore Plans',
          destinationUrl: 'https://mtn.ng',
          status: 'ACTIVE',
        }),
      })
    );
    expect(vidCampRes.status).toBe(201);
    const { campaign: vidCamp } = await vidCampRes.json();

    // Check public placements: Future scheduled banner does NOT render yet (empty collapses), Video Sponsor renders, UK abroad banner matches ONLY UK route!
    const homeAds = await (
      await placementsGet(new NextRequest('http://localhost:3000/api/advertising/placements?surface=homepage'))
    ).json();
    expect(homeAds.banners.homepage_sponsor_banner).toEqual([]);
    expect(homeAds.videoSponsor.id).toBe(vidCamp.id);

    const ukAbroadAds = await (
      await placementsGet(
        new NextRequest(
          'http://localhost:3000/api/advertising/placements?surface=abroad&originCountry=United%20Kingdom'
        )
      )
    ).json();
    expect(ukAbroadAds.banners.request_from_abroad).toHaveLength(1);
    expect(ukAbroadAds.banners.request_from_abroad[0].targetOriginCountry).toBe('United Kingdom');

    // Super Admin pauses video campaign immediately -> disappears from public placements
    await campaignsPatch(
      new NextRequest('http://localhost:3000/api/advertising/campaigns', {
        method: 'PATCH',
        headers: authHeaders('staff-sa-ads'),
        body: JSON.stringify({ campaignId: vidCamp.id, status: 'PAUSED' }),
      })
    );
    const homeAfterPause = await (
      await placementsGet(new NextRequest('http://localhost:3000/api/advertising/placements?surface=homepage'))
    ).json();
    expect(homeAfterPause.videoSponsor).toBeNull();
  });

  it('enforces Spotlight target compatibility, snapshot pricing, Moderator review, idempotent payment verification, pause/resume on review, stop on sold, and share tracking', async () => {
    addStaff('staff-mod-b', 'mod.b@marketly.ng', 'MODERATOR');
    addStaff('staff-sa-b', 'sa.b@marketly.ng', 'SUPER_ADMIN');

    // Spotlight is ONLY compatible with LISTING, NOT BUYER_REQUEST or ABROAD_REQUEST
    const abroadRes = await abroadRequestsPost(
      new NextRequest('http://localhost:3000/api/abroad/requests', {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify({
          purchaseCountry: 'United States',
          productName: 'MacBook Pro M3 US',
          itemCategory: 'Laptops',
          maxBudgetNgn: 2200000,
          destinationState: 'Lagos',
          destinationCity: 'Ikeja',
        }),
      })
    );
    const { request: abroadReq } = await abroadRes.json();

    expect(
      (
        await boostsPost(
          new NextRequest('http://localhost:3000/api/advertising/boosts', {
            method: 'POST',
            headers: authHeaders('user-amina'),
            body: JSON.stringify({
              targetType: 'ABROAD_REQUEST',
              targetId: abroadReq.id,
              packageId: 'pkg-spotlight',
            }),
          })
        )
      ).status
    ).toBe(400);

    // Owner submits Spotlight for their active listing lst-ecoflow-delta at ₦5,000
    const submitRes = await boostsPost(
      new NextRequest('http://localhost:3000/api/advertising/boosts', {
        method: 'POST',
        headers: authHeaders('user-funke'),
        body: JSON.stringify({
          targetType: 'LISTING',
          targetId: 'lst-ecoflow-delta',
          packageId: 'pkg-spotlight',
        }),
      })
    );
    expect(submitRes.status).toBe(201);
    const { boost } = await submitRes.json();
    expect(boost.agreedPriceNgn).toBe(5000);

    // Admin increases Spotlight price to ₦7,500 AFTER submission -> locked snapshot stays ₦5,000!
    await packagesPatch(
      new NextRequest('http://localhost:3000/api/advertising/packages', {
        method: 'PATCH',
        headers: authHeaders('staff-sa-b'),
        body: JSON.stringify({ packageId: 'pkg-spotlight', priceNgn: 7500 }),
      })
    );

    // Moderator requests changes, owner resubmits, Moderator approves
    await boostsPatch(
      new NextRequest('http://localhost:3000/api/advertising/boosts', {
        method: 'PATCH',
        headers: authHeaders('staff-mod-b'),
        body: JSON.stringify({
          action: 'review',
          boostId: boost.id,
          decision: 'REQUEST_CHANGES',
          reason: 'Please clarify battery cycle count.',
        }),
      })
    );
    await boostsPatch(
      new NextRequest('http://localhost:3000/api/advertising/boosts', {
        method: 'PATCH',
        headers: authHeaders('user-funke'),
        body: JSON.stringify({ action: 'resubmit', boostId: boost.id }),
      })
    );
    const apprRes = await boostsPatch(
      new NextRequest('http://localhost:3000/api/advertising/boosts', {
        method: 'PATCH',
        headers: authHeaders('staff-mod-b'),
        body: JSON.stringify({
          action: 'review',
          boostId: boost.id,
          decision: 'APPROVE',
          reason: 'Verified clean photos.',
        }),
      })
    );
    expect((await apprRes.json()).boost.status).toBe('APPROVED_AWAITING_PAYMENT');

    // Initiate payment & reject tampered amount (400)
    const payInit = await (
      await boostPayPost(
        new NextRequest(`http://localhost:3000/api/advertising/boosts/${boost.id}/pay`, {
          method: 'POST',
          headers: authHeaders('user-funke'),
          body: JSON.stringify({ action: 'initiate' }),
        }),
        { params: { id: boost.id } }
      )
    ).json();

    expect(
      (
        await boostPayPost(
          new NextRequest(`http://localhost:3000/api/advertising/boosts/${boost.id}/pay`, {
            method: 'POST',
            headers: authHeaders('user-funke'),
            body: JSON.stringify({
              action: 'verify',
              orderRef: payInit.orderRef,
              amountNgn: 100,
              currency: 'NGN',
              idempotencyKey: 'idem-bad-1',
            }),
          }),
          { params: { id: boost.id } }
        )
      ).status
    ).toBe(400);

    // Production fail-closed guards: unconfigured gateway rejects initiate (503), and unsigned verify rejects (401)
    const mutableEnv = process.env as Record<string, string | undefined>;
    const prevNodeEnv = mutableEnv.NODE_ENV;
    const prevPayProvider = mutableEnv.MARKETLY_BOOST_PAYMENT_PROVIDER;
    const prevWhSecret = mutableEnv.MARKETLY_PAYMENT_WEBHOOK_SECRET;
    try {
      mutableEnv.NODE_ENV = 'production';
      delete mutableEnv.MARKETLY_BOOST_PAYMENT_PROVIDER;
      expect(
        (
          await boostPayPost(
            new NextRequest(`http://localhost:3000/api/advertising/boosts/${boost.id}/pay`, {
              method: 'POST',
              headers: authHeaders('user-funke'),
              body: JSON.stringify({ action: 'initiate' }),
            }),
            { params: { id: boost.id } }
          )
        ).status
      ).toBe(503);

      mutableEnv.MARKETLY_BOOST_PAYMENT_PROVIDER = 'sandbox_mock';
      mutableEnv.MARKETLY_PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-32chars-min-ok';
      expect(
        (
          await boostPayPost(
            new NextRequest(`http://localhost:3000/api/advertising/boosts/${boost.id}/pay`, {
              method: 'POST',
              headers: authHeaders('user-funke'),
              body: JSON.stringify({
                action: 'verify',
                orderRef: payInit.orderRef,
                amountNgn: 5000,
                currency: 'NGN',
                idempotencyKey: 'idem-unsigned-prod',
              }),
            }),
            { params: { id: boost.id } }
          )
        ).status
      ).toBe(401);
    } finally {
      mutableEnv.NODE_ENV = prevNodeEnv;
      if (prevPayProvider === undefined) delete mutableEnv.MARKETLY_BOOST_PAYMENT_PROVIDER;
      else mutableEnv.MARKETLY_BOOST_PAYMENT_PROVIDER = prevPayProvider;
      if (prevWhSecret === undefined) delete mutableEnv.MARKETLY_PAYMENT_WEBHOOK_SECRET;
      else mutableEnv.MARKETLY_PAYMENT_WEBHOOK_SECRET = prevWhSecret;
    }

    // Valid webhook verification -> activates boost for locked ₦5,000, AND repeat webhook events are idempotent!
    const whPayload = JSON.stringify({
      idempotencyKey: `wh-${boost.id}-1`,
      boostId: boost.id,
      orderRef: payInit.orderRef,
      amountNgn: 5000,
      currency: 'NGN',
      provider: 'sandbox_mock',
    });
    const whSig = SandboxMockPaymentProvider.signSandboxPayload(whPayload);
    const whRes1 = await boostWebhookPost(
      new NextRequest('http://localhost:3000/api/advertising/boosts/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-marketly-payment-signature': whSig },
        body: whPayload,
      })
    );
    expect(whRes1.status).toBe(200);
    const whBody1 = await whRes1.json();
    expect(whBody1.duplicateIgnored).toBe(false);
    expect(whBody1.boost.status).toBe('ACTIVE');
    const firstEndsAt = whBody1.boost.endsAt;

    // Duplicate webhook with different idempotency key AFTER activation -> duplicateIgnored: true, endsAt unchanged
    const whPayload2 = JSON.stringify({
      idempotencyKey: `wh-${boost.id}-2`,
      boostId: boost.id,
      orderRef: payInit.orderRef,
      amountNgn: 5000,
      currency: 'NGN',
      provider: 'sandbox_mock',
    });
    const whRes2 = await boostWebhookPost(
      new NextRequest('http://localhost:3000/api/advertising/boosts/webhook', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-marketly-payment-signature': SandboxMockPaymentProvider.signSandboxPayload(whPayload2),
        },
        body: whPayload2,
      })
    );
    const whBody2 = await whRes2.json();
    expect(whBody2.duplicateIgnored).toBe(true);
    expect(whBody2.boost.endsAt).toBe(firstEndsAt);

    // Listing triggers pending_review on anomaly price drop -> Boost PAUSES cleanly preserving remainingSeconds!
    const reviewDropRes = await listingPatch(
      new NextRequest('http://localhost:3000/api/listings/lst-ecoflow-delta', {
        method: 'PATCH',
        headers: authHeaders('user-funke'),
        body: JSON.stringify({ priceNgn: 100 }),
      }),
      { params: { id: 'lst-ecoflow-delta' } }
    );
    expect(reviewDropRes.status).toBe(200);
    const droppedListing = (await reviewDropRes.json()).listing;
    expect(droppedListing.status).toBe('pending_review');

    const mineWhilePaused = await (
      await boostsGet(
        new NextRequest('http://localhost:3000/api/advertising/boosts?scope=mine', {
          headers: authHeaders('user-funke'),
        })
      )
    ).json();
    const pausedBoost = mineWhilePaused.boosts.find((b: { id: string }) => b.id === boost.id);
    expect(pausedBoost.status).toBe('PAUSED');
    expect(pausedBoost.remainingSeconds).toBeGreaterThan(10 * 86_400);

    // Moderator approves listing back to active -> Boost RESUMES with preserved remaining clock!
    await adminActionPost(
      new NextRequest('http://localhost:3000/api/admin', {
        method: 'POST',
        headers: authHeaders('staff-mod-b'),
        body: JSON.stringify({
          action: 'approve_listing',
          targetListingId: 'lst-ecoflow-delta',
          reason: 'Price verified with seller.',
        }),
      })
    );
    const mineResumed = await (
      await boostsGet(
        new NextRequest('http://localhost:3000/api/advertising/boosts?scope=mine', {
          headers: authHeaders('user-funke'),
        })
      )
    ).json();
    expect(mineResumed.boosts.find((b: { id: string }) => b.id === boost.id).status).toBe('ACTIVE');

    // Marking listing sold STOPS delivery immediately (ENDED)
    await listingPatch(
      new NextRequest('http://localhost:3000/api/listings/lst-ecoflow-delta', {
        method: 'PATCH',
        headers: authHeaders('user-funke'),
        body: JSON.stringify({ status: 'sold' }),
      }),
      { params: { id: 'lst-ecoflow-delta' } }
    );
    const mineSold = await (
      await boostsGet(
        new NextRequest('http://localhost:3000/api/advertising/boosts?scope=mine', {
          headers: authHeaders('user-funke'),
        })
      )
    ).json();
    expect(mineSold.boosts.find((b: { id: string }) => b.id === boost.id).status).toBe('ENDED');

    // Separate Share Taps vs Shared Link Visits tracking
    await trackPost(
      new NextRequest('http://localhost:3000/api/advertising/track', {
        method: 'POST',
        headers: authHeaders('user-funke'),
        body: JSON.stringify({
          eventKind: 'SHARE_TAP',
          entityType: 'LISTING',
          entityId: 'lst-ecoflow-delta',
          channel: 'whatsapp',
        }),
      })
    );
    await trackPost(
      new NextRequest('http://localhost:3000/api/advertising/track', {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify({
          eventKind: 'SHARED_VISIT',
          entityType: 'LISTING',
          entityId: 'lst-ecoflow-delta',
          channel: 'whatsapp',
        }),
      })
    );
    const afterTrack = await (
      await boostsGet(
        new NextRequest('http://localhost:3000/api/advertising/boosts?scope=mine', {
          headers: authHeaders('user-funke'),
        })
      )
    ).json();
    expect(afterTrack.shareStats['lst-ecoflow-delta']).toEqual({ shareTaps: 1, sharedVisits: 1 });
  });

  it('applies migration 009 cleanly on fresh & production-like PostgreSQL preserving listings, sponsorships, all 10 historical audit rows, and surviving double init; /api/health returns 200', async () => {
    const pg = new PGlite();
    const migrationsDir = path.join(process.cwd(), 'migrations', 'postgres');
    const allSql = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b));

    // Step 1: Initialize 001..008 like pre-deploy production
    for (const file of allSql.filter((f) => !f.startsWith('009_'))) {
      await pg.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    }

    await pg.query(
      `insert into public.profiles (id, full_name, email, state, city, role, password_hash)
       values ('u-prod-1', 'Prod Seller', 'seller.prod@marketly.ng', 'Lagos', 'Ikeja', 'USER', 'h1')`
    );
    await pg.query(
      `insert into public.listings (
         id, seller_id, title, description, category, condition, price_ngn, state, city, area, status, is_promoted
       ) values ('lst-prod-1', 'u-prod-1', 'Promoted Prod Item', 'Clean item with existing sponsorship', 'phones', 'brand_new', 450000, 'Lagos', 'Ikeja', 'Computer Village', 'active', true)`
    );

    const prodAuditRows: Array<[string, string]> = [
      ['aud-1', 'external_verify'],
      ['aud-2', 'external_verify'],
      ['aud-3', 'security_admin_recovery'],
      ['aud-4', 'suspend_account'],
      ['aud-5', 'unsuspend_account'],
      ['aud-6', 'verification_badge_granted'],
      ['aud-7', 'verification_badge_granted'],
      ['aud-8', 'verification_badge_granted'],
      ['aud-9', 'verification_reviewed'],
      ['aud-10', 'verification_reviewed'],
    ];
    for (const [id, action] of prodAuditRows) {
      await pg.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, reason)
         values ($1, 'u-prod-1', $2, 'Existing prod row')`,
        [id, action]
      );
    }

    // Step 2: Run full initialization (001..009) TWICE cleanly
    for (let pass = 0; pass < 2; pass++) {
      for (const file of allSql) {
        await pg.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
      }
    }

    const [auditCnt, pkgCnt, plcCnt, lstRow] = await Promise.all([
      pg.query<{ cnt: number }>('select count(*)::int as cnt from public.moderation_audit_logs'),
      pg.query<{ cnt: number }>('select count(*)::int as cnt from public.boost_packages'),
      pg.query<{ cnt: number }>('select count(*)::int as cnt from public.ad_placements'),
      pg.query<{ is_promoted: boolean }>("select is_promoted from public.listings where id = 'lst-prod-1'"),
    ]);
    expect(auditCnt.rows[0].cnt).toBe(10);
    expect(pkgCnt.rows[0].cnt).toBe(3);
    expect(plcCnt.rows[0].cnt).toBe(7);
    expect(lstRow.rows[0].is_promoted).toBe(true);
    await pg.close();

    const healthRes = await healthGet();
    expect(healthRes.status).toBe(200);
  });

  it('initiates Stripe Checkout Sessions in NGN kobo, verifies Stripe return sessions server-side, enforces Stripe-Signature HMAC & timestamp tolerance, and deduplicates webhook + return activations', async () => {
    addStaff('staff-mod-stripe', 'mod.stripe@marketly.ng', 'MODERATOR');

    const submitRes = await boostsPost(
      new NextRequest('http://localhost:3000/api/advertising/boosts', {
        method: 'POST',
        headers: authHeaders('user-funke'),
        body: JSON.stringify({
          targetType: 'LISTING',
          targetId: 'lst-ecoflow-delta',
          packageId: 'pkg-quick-boost',
        }),
      })
    );
    expect(submitRes.status).toBe(201);
    const { boost } = await submitRes.json();

    await boostsPatch(
      new NextRequest('http://localhost:3000/api/advertising/boosts', {
        method: 'PATCH',
        headers: authHeaders('staff-mod-stripe'),
        body: JSON.stringify({
          action: 'review',
          boostId: boost.id,
          decision: 'APPROVE',
          reason: 'Ready for Stripe Checkout.',
        }),
      })
    );

    const prevStripeKey = process.env.STRIPE_SECRET_KEY;
    const prevStripeWebhook = process.env.STRIPE_WEBHOOK_SECRET;
    const prevProvider = process.env.MARKETLY_BOOST_PAYMENT_PROVIDER;
    const originalFetch = globalThis.fetch;

    const runtimeStripeSecret = ['sk', 'test', crypto.randomBytes(12).toString('hex')].join('_');
    const runtimeWebhookSecret = ['whsec', crypto.randomBytes(16).toString('hex')].join('_');
    process.env.STRIPE_SECRET_KEY = runtimeStripeSecret;
    process.env.STRIPE_WEBHOOK_SECRET = runtimeWebhookSecret;
    process.env.MARKETLY_BOOST_PAYMENT_PROVIDER = 'stripe';

    let capturedSessionForm = '';
    let mockSessionPaymentStatus = 'unpaid';

    try {
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === 'https://api.stripe.com/v1/checkout/sessions' && init?.method === 'POST') {
          capturedSessionForm = String(init.body || '');
          return new Response(
            JSON.stringify({
              id: 'cs_test_boost_123',
              url: 'https://checkout.stripe.com/c/pay/cs_test_boost_123',
              status: 'open',
              payment_status: 'unpaid',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (url === 'https://api.stripe.com/v1/checkout/sessions/cs_test_boost_123') {
          return new Response(
            JSON.stringify({
              id: 'cs_test_boost_123',
              url: 'https://checkout.stripe.com/c/pay/cs_test_boost_123',
              status: mockSessionPaymentStatus === 'paid' ? 'complete' : 'open',
              payment_status: mockSessionPaymentStatus,
              amount_total: 100000, // ₦1,000 in kobo
              currency: 'ngn',
              client_reference_id: `bst_${boost.id}`,
              metadata: { boostId: boost.id, orderRef: `bst_${boost.id}` },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return originalFetch(input, init);
      }) as typeof fetch;

      // 1. Initiate creates Stripe Checkout Session in NGN kobo (100000) and returns hosted checkoutUrl
      const initRes = await boostPayPost(
        new NextRequest(`http://localhost:3000/api/advertising/boosts/${boost.id}/pay`, {
          method: 'POST',
          headers: authHeaders('user-funke'),
          body: JSON.stringify({ action: 'initiate' }),
        }),
        { params: { id: boost.id } }
      );
      expect(initRes.status).toBe(200);
      const initBody = await initRes.json();
      expect(initBody.provider).toBe('stripe');
      expect(initBody.checkoutUrl).toBe('https://checkout.stripe.com/c/pay/cs_test_boost_123');
      expect(initBody.sandboxSignature).toBeNull();
      const formParams = new URLSearchParams(capturedSessionForm);
      expect(formParams.get('line_items[0][price_data][currency]')).toBe('ngn');
      expect(formParams.get('line_items[0][price_data][unit_amount]')).toBe('100000');
      expect(formParams.get('metadata[boostId]')).toBe(boost.id);

      // 2. Reject return session verification while Stripe still reports payment_status = unpaid
      const unpaidRes = await boostPayPost(
        new NextRequest(`http://localhost:3000/api/advertising/boosts/${boost.id}/pay`, {
          method: 'POST',
          headers: authHeaders('user-funke'),
          body: JSON.stringify({ action: 'verify_stripe_session', sessionId: 'cs_test_boost_123' }),
        }),
        { params: { id: boost.id } }
      );
      expect(unpaidRes.status).toBe(400);

      // 3. Once Stripe session is paid, server-side verify activates the boost
      mockSessionPaymentStatus = 'paid';
      const paidRes = await boostPayPost(
        new NextRequest(`http://localhost:3000/api/advertising/boosts/${boost.id}/pay`, {
          method: 'POST',
          headers: authHeaders('user-funke'),
          body: JSON.stringify({ action: 'verify_stripe_session', sessionId: 'cs_test_boost_123' }),
        }),
        { params: { id: boost.id } }
      );
      expect(paidRes.status).toBe(200);
      const paidBody = await paidRes.json();
      expect(paidBody.boost.status).toBe('ACTIVE');
      const activatedEndsAt = paidBody.boost.endsAt;

      // 4. Native Stripe webhook rejects stale (>300s) and tampered signatures (401), then deduplicates valid checkout.session.completed
      const stripeEventRaw = JSON.stringify({
        id: `evt_test_${boost.id}`,
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_boost_123',
            payment_status: 'paid',
            amount_total: 100000,
            currency: 'ngn',
            client_reference_id: `bst_${boost.id}`,
            metadata: { boostId: boost.id, orderRef: `bst_${boost.id}` },
          },
        },
      });

      const expiredSig = signStripeWebhookPayload(
        stripeEventRaw,
        runtimeWebhookSecret,
        Math.floor(Date.now() / 1000) - 600
      );
      expect(
        (
          await boostWebhookPost(
            new NextRequest('http://localhost:3000/api/advertising/boosts/webhook', {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'stripe-signature': expiredSig },
              body: stripeEventRaw,
            })
          )
        ).status
      ).toBe(401);

      expect(
        (
          await boostWebhookPost(
            new NextRequest('http://localhost:3000/api/advertising/boosts/webhook', {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'stripe-signature': 't=1700000000,v1=deadbeef' },
              body: stripeEventRaw,
            })
          )
        ).status
      ).toBe(401);

      const validSig = signStripeWebhookPayload(stripeEventRaw, runtimeWebhookSecret);
      const whRes = await boostWebhookPost(
        new NextRequest('http://localhost:3000/api/advertising/boosts/webhook', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'stripe-signature': validSig },
          body: stripeEventRaw,
        })
      );
      expect(whRes.status).toBe(200);
      const whBody = await whRes.json();
      expect(whBody.duplicateIgnored).toBe(true);
      expect(whBody.boost.endsAt).toBe(activatedEndsAt);
    } finally {
      globalThis.fetch = originalFetch;
      if (prevStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
      else process.env.STRIPE_SECRET_KEY = prevStripeKey;
      if (prevStripeWebhook === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = prevStripeWebhook;
      if (prevProvider === undefined) delete process.env.MARKETLY_BOOST_PAYMENT_PROVIDER;
      else process.env.MARKETLY_BOOST_PAYMENT_PROVIDER = prevProvider;
    }
  });
});
