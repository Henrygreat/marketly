import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { POST as externalVerifyPost } from '@/app/api/verification/external/route';
import { normalizeNigerianPhone, formatNigerianPhoneDisplay } from '@/lib/nigeria';
import { detectChatScamRisk } from '@/lib/scam-guard';
import { bootstrapAdminInLocalStore, validateBootstrapEnv } from '@/lib/server/admin-bootstrap';
import { verifyPassword } from '@/lib/server/password';
import { listingMatchesSavedSearch } from '@/lib/server/matching';
import { RateLimitError } from '@/lib/server/rate-limit';
import { createInitialSeedDatabase, type LocalDatabase } from '@/lib/server/seed-data';
import { AppError, localStore } from '@/lib/server/store';
import { applySponsoredSlotCap } from '@/lib/server/trust-rules';
import type { Listing, SavedSearch } from '@/lib/types';

const DB_FILE = path.join(process.cwd(), '.local-data', 'marketly-db.json');
let originalDbBackup: string | null = null;

beforeEach(() => {
  if (originalDbBackup === null && fs.existsSync(DB_FILE)) {
    originalDbBackup = fs.readFileSync(DB_FILE, 'utf8');
  }
  if (fs.existsSync(DB_FILE)) {
    fs.unlinkSync(DB_FILE);
  }
});

afterAll(() => {
  if (originalDbBackup !== null) {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    fs.writeFileSync(DB_FILE, originalDbBackup, 'utf8');
  } else if (fs.existsSync(DB_FILE)) {
    fs.unlinkSync(DB_FILE);
  }
});

describe('Nigerian Phone Utilities', () => {
  it('normalizes valid Nigerian formats to +234 E.164 and rejects invalid numbers', () => {
    expect(normalizeNigerianPhone('08031234567')).toBe('+2348031234567');
    expect(normalizeNigerianPhone('+234 803 123 4567')).toBe('+2348031234567');
    expect(normalizeNigerianPhone('2349012345678')).toBe('+2349012345678');
    expect(normalizeNigerianPhone('06031234567')).toBeNull();
    expect(normalizeNigerianPhone('12345')).toBeNull();
    expect(formatNigerianPhoneDisplay('+2348031234567')).toBe('+234 803 123 4567');
  });
});

describe('Saved Search Attribute Matching', () => {
  const sampleVehicle: Listing = {
    id: 'lst-test-car',
    sellerId: 'user-tunde',
    title: '2017 Toyota Camry XLE',
    description: 'Clean Tokunbo Camry in Lekki',
    category: 'vehicles',
    condition: 'foreign_used',
    priceNgn: 14500000,
    previousPriceNgn: null,
    minOfferNgn: null,
    isNegotiable: true,
    state: 'Lagos',
    city: 'Lekki',
    area: 'Lekki Phase 1',
    attributes: {
      make: 'Toyota',
      year: 2017,
      mileage_km: 85000,
      transmission: 'Automatic',
    },
    photos: [],
    status: 'active',
    viewsCount: 0,
    savesCount: 0,
    enquiriesCount: 0,
    isPromoted: false,
    promotedUntil: null,
    renewedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  it('matches vehicle mileage max, year min, and make attributes', () => {
    const baseSearch: SavedSearch = {
      id: 'ss-test',
      userId: 'user-funke',
      name: 'Camry under 100k km',
      query: 'Camry',
      category: 'vehicles',
      state: 'Lagos',
      city: '',
      minPrice: null,
      maxPrice: 15000000,
      condition: '',
      attributes: {
        make: 'Toyota',
        mileage_km: '100000',
        year: '2015',
      },
      notifyInApp: true,
      createdAt: new Date().toISOString(),
    };

    expect(listingMatchesSavedSearch(sampleVehicle, baseSearch)).toBe(true);
    expect(
      listingMatchesSavedSearch(sampleVehicle, {
        ...baseSearch,
        attributes: { mileage_km: '70000' },
      })
    ).toBe(false);
    expect(
      listingMatchesSavedSearch(sampleVehicle, {
        ...baseSearch,
        attributes: { year: '2019' },
      })
    ).toBe(false);
  });
});

describe('Marketplace Permissions, Offers, Alerts & Moderation', () => {
  it('enforces core negotiation workflow, conversation isolation, and listing status updates', () => {
    const listing = localStore.createListing('user-chinedu', {
      title: 'Google Pixel 8 Pro 256GB',
      description: 'Mint foreign used Google Pixel 8 Pro in Ikeja.',
      category: 'phones',
      condition: 'foreign_used',
      priceNgn: 650000,
      isNegotiable: true,
      state: 'Lagos',
      city: 'Ikeja',
      area: 'Computer Village',
      attributes: { brand: 'Google', storage_gb: '256' },
      photos: [],
      status: 'active',
    });

    const found = localStore.searchListings({ query: 'Pixel 8 Pro', state: 'Lagos' });
    expect(found.some((l) => l.id === listing.id)).toBe(true);

    const conv = localStore.startOrGetConversation('user-funke', {
      listingId: listing.id,
      initialMessage: 'Can I inspect today?',
      offerAmountNgn: 600000,
      offerNote: 'Cash or transfer on inspection',
    });
    expect(conv.offers[0].status).toBe('pending');

    // Unrelated user (Amina) cannot read private conversation
    expect(() => localStore.getConversationDetail('user-amina', conv.conversation.id)).toThrow(
      AppError
    );

    // Seller counters
    const countered = localStore.respondToOffer(
      'user-chinedu',
      conv.offers[0].id,
      'counter',
      625000,
      'Best price with case'
    );
    expect(countered.offers[0].status).toBe('countered');
    expect(countered.offers[1].status).toBe('pending');
    expect(countered.offers[1].amountNgn).toBe(625000);

    // Buyer accepts counter
    const accepted = localStore.respondToOffer('user-funke', countered.offers[1].id, 'accept');
    expect(accepted.offers[1].status).toBe('accepted');

    // Seller marks sold
    const sold = localStore.updateListing('user-chinedu', listing.id, { status: 'sold' });
    expect(sold.status).toBe('sold');
  });

  it('blocks non-admins from self-promoting listings and allows admins via audit log', () => {
    const listing = localStore.createListing('user-funke', {
      title: 'Sony WH-1000XM5 Headphones',
      description: 'Almost new noise cancelling headphones in Yaba.',
      category: 'electronics',
      condition: 'foreign_used',
      priceNgn: 310000,
      isNegotiable: true,
      state: 'Lagos',
      city: 'Yaba',
      area: 'Sabo',
      attributes: { brand: 'Sony', subcategory: 'Audio & Speakers' },
      photos: [],
      status: 'active',
      isPromoted: true, // Should be ignored for non-admin
    });
    expect(listing.isPromoted).toBe(false);

    expect(() =>
      localStore.updateListing('user-funke', listing.id, { isPromoted: true })
    ).toThrow(AppError);

    localStore.performAdminAction('user-kemi-admin', {
      action: 'promote_listing',
      targetListingId: listing.id,
      reason: 'Approved 7-day sponsored slot',
    });
    const refreshed = localStore.getListingById(listing.id, 'user-funke', false);
    expect(refreshed?.isPromoted).toBe(true);
  });

  it('triggers price-drop alerts for savers and handles buyer requests lifecycle', () => {
    localStore.toggleSavedListing('user-amina', 'lst-macbook-pro-m2');
    localStore.updateListing('user-chinedu', 'lst-macbook-pro-m2', { priceNgn: 1620000 });
    const { alerts } = localStore.getSavedSearchesAndAlerts('user-amina');
    expect(alerts.some((a) => a.type === 'price_drop' && a.listingId === 'lst-macbook-pro-m2')).toBe(
      true
    );

    const req = localStore.createBuyerRequest('user-amina', {
      title: 'Looking for Sony XM5 in Lagos',
      category: 'electronics',
      maxBudgetNgn: 350000,
      state: 'Lagos',
      city: 'Yaba',
      description: 'Need clean XM5 headphones with case.',
    });

    localStore.respondToBuyerRequest('user-chinedu', req.id, 'lst-macbook-pro-m2', 'I have a MacBook too');
    localStore.updateBuyerRequestStatus('user-amina', req.id, 'fulfilled');

    expect(() =>
      localStore.respondToBuyerRequest('user-tunde', req.id, 'lst-ac-technician', 'Too late')
    ).toThrow(AppError);
  });

  it('enforces rate limits on reports and logs admin moderation actions', () => {
    for (let i = 0; i < 8; i++) {
      localStore.submitReport('user-funke', {
        targetType: 'listing',
        targetListingId: 'lst-iphone-14-pro',
        reason: `Spam check ${i}`,
      });
    }
    expect(() =>
      localStore.submitReport('user-funke', {
        targetType: 'listing',
        targetListingId: 'lst-iphone-14-pro',
        reason: 'Exceeds hourly cap',
      })
    ).toThrow(RateLimitError);

    expect(() => localStore.getAdminModerationState('user-funke')).toThrow(AppError);

    const modState = localStore.getAdminModerationState('user-kemi-admin');
    expect(modState.reports.length).toBeGreaterThanOrEqual(8);

    localStore.performAdminAction('user-kemi-admin', {
      action: 'suspend_account',
      targetUserId: 'user-funke',
      reason: 'Abusive report flooding',
    });
    expect(() => localStore.loginWithCredentials('funke.balogun@example.ng', 'Marketly123!')).toThrow(
      AppError
    );

    // Suspended user submits appeal and admin approves it
    const appeal = localStore.submitAppeal(null, {
      emailOrPhone: 'funke.balogun@example.ng',
      password: 'Marketly123!',
      reason: 'Account reinstatement',
      message: 'My account was flagged during testing, please reinstate.',
    });
    expect(appeal.status).toBe('open');

    localStore.performAdminAction('user-kemi-admin', {
      action: 'resolve_appeal',
      appealId: appeal.id,
      appealDecision: 'approved',
      reason: 'Verified user appeal approved',
    });
    expect(localStore.loginWithCredentials('funke.balogun@example.ng', 'Marketly123!').id).toBe(
      'user-funke'
    );
  });

  it('supports HMAC-signed external verification webhook and awards Verified badge', async () => {
    const secret = 'test-external-verifier-secret';
    process.env.MARKETLY_VERIFICATION_WEBHOOK_SECRET = secret;

    expect(localStore.getProfile('user-funke')?.externalVerified).toBe(false);

    const payload = JSON.stringify({
      email: 'funke.balogun@example.ng',
      verified: true,
      referenceId: 'EXT-KYC-9001',
    });
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

    // Bad signature rejected with 401
    const badReq = new NextRequest('http://localhost:3007/api/verification/external', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Marketly-Signature': 'sha256=bad' },
      body: payload,
    });
    const badRes = await externalVerifyPost(badReq);
    expect(badRes.status).toBe(401);

    // Valid HMAC signature grants externalVerified badge
    const goodReq = new NextRequest('http://localhost:3007/api/verification/external', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Marketly-Signature': `sha256=${sig}` },
      body: payload,
    });
    const goodRes = await externalVerifyPost(goodReq);
    expect(goodRes.status).toBe(200);
    const body = await goodRes.json();
    expect(body.user.externalVerified).toBe(true);
    expect(body.user.externalVerificationRef).toBe('EXT-KYC-9001');
  });

  it('enforces unique +234 numbers, high-risk category gates, duplicate throttle, and price anomaly holds', () => {
    // Duplicate +234 phone rejected
    expect(() =>
      localStore.registerUser({
        fullName: 'Duplicate Phone',
        email: 'dup.phone@example.ng',
        phone: '+2348034567890', // Chinedu's number
        password: 'Password123',
        state: 'Lagos',
        city: 'Ikeja',
      })
    ).toThrow(AppError);

    // New unverified user cannot publish directly in high-risk category (phones)
    const freshUser = localStore.registerUser({
      fullName: 'New Unverified User',
      email: 'new.user@example.ng',
      phone: '+2348071112223',
      password: 'Password123',
      state: 'Lagos',
      city: 'Ikeja',
    });
    expect(() =>
      localStore.createListing(freshUser.id, {
        title: 'iPhone 15 Pro Max Brand New',
        description: 'Testing high risk phone verification gate.',
        category: 'phones',
        condition: 'brand_new',
        priceNgn: 1400000,
        isNegotiable: true,
        state: 'Lagos',
        city: 'Ikeja',
        area: 'Ikeja',
        attributes: { brand: 'Apple', model: 'iPhone 15 Pro Max', storage_gb: '256' },
        photos: [],
        status: 'active',
      })
    ).toThrow(AppError);

    // Price anomaly puts suspiciously cheap vehicle into pending_review until admin approves
    const anomalyCar = localStore.createListing('user-tunde', {
      title: '2020 Lexus RX 350 Clean',
      description: 'Suspiciously low price test listing.',
      category: 'vehicles',
      condition: 'foreign_used',
      priceNgn: 50000,
      isNegotiable: true,
      state: 'Lagos',
      city: 'Lekki',
      area: 'Lekki Phase 1',
      attributes: { make: 'Lexus', model: 'RX 350', year: 2020, mileage_km: 40000, transmission: 'Automatic' },
      photos: [],
      status: 'active',
    });
    expect(anomalyCar.status).toBe('pending_review');
    expect(localStore.getListingById(anomalyCar.id, 'user-funke', false)).toBeNull();

    localStore.performAdminAction('user-kemi-admin', {
      action: 'approve_listing',
      targetListingId: anomalyCar.id,
      reason: 'Verified promotional clearance price',
    });
    expect(localStore.getListingById(anomalyCar.id, 'user-funke', false)?.status).toBe('active');

    // Duplicate title in same city within 24h blocked
    expect(() =>
      localStore.createListing('user-tunde', {
        title: '2020 Lexus RX 350 Clean',
        description: 'Duplicate listing test in same city.',
        category: 'vehicles',
        condition: 'foreign_used',
        priceNgn: 25000000,
        isNegotiable: true,
        state: 'Lagos',
        city: 'Lekki',
        area: 'Lekki Phase 1',
        attributes: { make: 'Lexus', model: 'RX 350', year: 2020, mileage_km: 40000, transmission: 'Automatic' },
        photos: [],
        status: 'active',
      })
    ).toThrow(AppError);
  });

  it('enforces firm prices, minOfferNgn, interaction-gated reviews, callbacks, scam detection, and sponsored cap', () => {
    // Firm price listing rejects offers
    expect(() =>
      localStore.startOrGetConversation('user-amina', {
        listingId: 'lst-ecoflow-delta', // isNegotiable: false
        offerAmountNgn: 1000000,
      })
    ).toThrow(AppError);

    // minOfferNgn rejects lowballs
    expect(() =>
      localStore.startOrGetConversation('user-funke', {
        listingId: 'lst-lshape-sofa', // minOfferNgn: 340000
        offerAmountNgn: 200000,
      })
    ).toThrow(AppError);

    // Interaction-gated seller review + seller reply
    const conv = localStore.startOrGetConversation('user-funke', {
      listingId: 'lst-lshape-sofa',
      initialMessage: 'Hello, is the sofa still available?',
    });
    expect(() =>
      localStore.submitSellerReview('user-funke', {
        conversationId: conv.conversation.id,
        rating: 5,
        comment: 'Too early before reply',
      })
    ).toThrow(AppError);

    localStore.sendMessage('user-amina', conv.conversation.id, 'Yes, available in Wuse II.');
    const review = localStore.submitSellerReview('user-funke', {
      conversationId: conv.conversation.id,
      rating: 5,
      comment: 'Fast reply and clear collection location.',
    });
    expect(review.rating).toBe(5);
    const replied = localStore.replyToSellerReview('user-amina', review.id, 'Thank you!');
    expect(replied.sellerReply).toBe('Thank you!');

    // Callback request creates alert and seller updates status
    const cb = localStore.createCallbackRequest('user-funke', {
      listingId: 'lst-lshape-sofa',
      name: 'Funke Balogun',
      phone: '08187766554',
      preferredTime: '2pm today',
    });
    expect(cb.status).toBe('pending');
    const updatedCb = localStore.updateCallbackRequestStatus('user-amina', cb.id, 'called');
    expect(updatedCb.status).toBe('called');

    // Scam risk detection
    expect(detectChatScamRisk('Please pay waybill fee first before dispatch').flagged).toBe(true);
    expect(detectChatScamRisk('I sent a bank alert screenshot, driver coming to pick up').flagged).toBe(true);
    expect(detectChatScamRisk('Can we meet at Ikeja City Mall at 2pm?').flagged).toBe(false);

    // Sponsored slot cap keeps at most 2 sponsored items ahead of organic items
    const items = [
      { id: '1', isPromoted: true, promotedUntil: null },
      { id: '2', isPromoted: true, promotedUntil: null },
      { id: '3', isPromoted: true, promotedUntil: null },
      { id: '4', isPromoted: false, promotedUntil: null },
    ];
    const capped = applySponsoredSlotCap(items, 2);
    expect(capped.map((i) => i.id)).toEqual(['1', '2', '3', '4']);
    const mixed = [
      { id: 'org1', isPromoted: false, promotedUntil: null },
      { id: 'p1', isPromoted: true, promotedUntil: null },
      { id: 'p2', isPromoted: true, promotedUntil: null },
      { id: 'p3', isPromoted: true, promotedUntil: null },
      { id: 'org2', isPromoted: false, promotedUntil: null },
    ];
    expect(applySponsoredSlotCap(mixed, 2).map((i) => i.id)).toEqual([
      'p1',
      'p2',
      'org1',
      'p3',
      'org2',
    ]);
  });

  it('bootstraps the first ADMIN securely using env vars, hashes password, and disables subsequent runs', () => {
    // Rejects missing or weak credentials
    expect(() => validateBootstrapEnv({ ADMIN_EMAIL: 'ops@marketly.ng' })).toThrow(AppError);
    expect(() =>
      validateBootstrapEnv({ ADMIN_EMAIL: 'ops@marketly.ng', ADMIN_PASSWORD: 'short' })
    ).toThrow(AppError);
    expect(() =>
      validateBootstrapEnv({ ADMIN_EMAIL: 'ops@marketly.ng', ADMIN_PASSWORD: 'Marketly123!' })
    ).toThrow(AppError);

    const testSecret = `ProdAdmin-${crypto.randomBytes(12).toString('hex')}`;
    const validInput = validateBootstrapEnv({
      ADMIN_EMAIL: 'Ops.Admin@Marketly.ng',
      ADMIN_PASSWORD: testSecret,
    });
    expect(validInput.email).toBe('ops.admin@marketly.ng');

    const freshDb: LocalDatabase = {
      ...createInitialSeedDatabase(),
      adminBootstrapCompletedAt: null,
      profiles: [],
    };

    const result = bootstrapAdminInLocalStore(freshDb, validInput);
    expect(result.role).toBe('ADMIN');
    expect(result.isAdmin).toBe(true);
    expect(result.email).toBe('ops.admin@marketly.ng');
    expect(freshDb.adminBootstrapCompletedAt).toBeTruthy();

    const createdProfile = freshDb.profiles[0];
    expect(createdProfile.passwordHash).not.toBe(testSecret);
    expect(verifyPassword(testSecret, createdProfile.passwordHash)).toBe(true);
    expect(createdProfile.role).toBe('ADMIN');
    expect(createdProfile.isAdmin).toBe(true);

    // Persisting to local store allows logging in as the bootstrapped admin
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(freshDb, null, 2), 'utf8');
    const loggedIn = localStore.loginWithCredentials('ops.admin@marketly.ng', testSecret);
    expect(loggedIn.isAdmin).toBe(true);
    expect(loggedIn.role).toBe('ADMIN');

    // Second bootstrap attempt is permanently disabled
    const secondInput = validateBootstrapEnv({
      ADMIN_EMAIL: 'second.admin@marketly.ng',
      ADMIN_PASSWORD: `Second-${crypto.randomBytes(12).toString('hex')}`,
    });
    expect(() => bootstrapAdminInLocalStore(freshDb, secondInput)).toThrow(AppError);

    // Even if the first admin were deleted, the persistent bootstrap lock prevents re-bootstrapping
    freshDb.profiles = [];
    expect(() => bootstrapAdminInLocalStore(freshDb, secondInput)).toThrow(AppError);
  });
});
