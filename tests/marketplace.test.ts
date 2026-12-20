import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { GET as adminOverviewGet, POST as adminOverviewPost } from '@/app/api/admin/route';
import {
  GET as adminDirectoryGet,
  POST as adminDirectoryPost,
} from '@/app/api/admin/administrators/route';
import { PATCH as adminSettingsPatch } from '@/app/api/admin/settings/route';
import { POST as forgotPasswordPost } from '@/app/api/auth/forgot-password/route';
import { POST as reauthPost } from '@/app/api/auth/reauthenticate/route';
import { POST as resetPasswordPost } from '@/app/api/auth/reset-password/route';
import { PATCH as listingPatch } from '@/app/api/listings/[id]/route';
import { POST as listingPromotePost } from '@/app/api/listings/[id]/promote/route';
import { POST as externalVerifyPost } from '@/app/api/verification/external/route';
import { getPermissionsForRole, ROLE_PERMISSIONS } from '@/lib/rbac';
import { normalizeNigerianPhone, formatNigerianPhoneDisplay } from '@/lib/nigeria';
import { detectChatScamRisk } from '@/lib/scam-guard';
import { bootstrapAdminInLocalStore, validateBootstrapEnv } from '@/lib/server/admin-bootstrap';
import { signSessionToken, verifyPassword, verifySessionToken } from '@/lib/server/auth';
import { listingMatchesSavedSearch } from '@/lib/server/matching';
import { assertProductionSecurityConfig } from '@/lib/server/production-guard';
import { RateLimitError } from '@/lib/server/rate-limit';
import { createInitialSeedDatabase, type LocalDatabase } from '@/lib/server/seed-data';
import { AppError, localStore } from '@/lib/server/store';
import { seedPostgresDemoExplicit } from '@/lib/server/postgres-store';
import { applySponsoredSlotCap } from '@/lib/server/trust-rules';
import type { Listing, SavedSearch } from '@/lib/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { resetAdminInLocalStore, validateResetAdminEnv } = require('../scripts/reset-admin-password.cjs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { scanRepository } = require('../scripts/secret-scan.cjs');

function ensureTestAdmin(): string {
  const existingDb: LocalDatabase = fs.existsSync(DB_FILE)
    ? (JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as LocalDatabase)
    : { ...createInitialSeedDatabase(), adminBootstrapCompletedAt: null };
  const existing = existingDb.profiles.find((p) => p.role !== 'USER');
  if (existing) return existing.id;

  const res = bootstrapAdminInLocalStore(existingDb, {
    email: 'moderator.test@marketly.ng',
    password: `Mod-${crypto.randomBytes(12).toString('hex')}`,
    fullName: 'Test Super Admin',
    state: 'Lagos',
    city: 'Victoria Island',
  });
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(existingDb, null, 2), 'utf8');
  return res.id;
}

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

    const adminId = ensureTestAdmin();
    localStore.performAdminAction(adminId, {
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
    const userSecret = `User-${crypto.randomBytes(10).toString('hex')}`;
    const testBuyer = localStore.registerUser({
      fullName: 'Seyi Testbuyer',
      email: 'seyi.testbuyer@example.ng',
      phone: '+2348099988776',
      password: userSecret,
      state: 'Lagos',
      city: 'Yaba',
    });

    for (let i = 0; i < 8; i++) {
      localStore.submitReport(testBuyer.id, {
        targetType: 'listing',
        targetListingId: 'lst-iphone-14-pro',
        reason: `Spam check ${i}`,
      });
    }
    expect(() =>
      localStore.submitReport(testBuyer.id, {
        targetType: 'listing',
        targetListingId: 'lst-iphone-14-pro',
        reason: 'Exceeds hourly cap',
      })
    ).toThrow(RateLimitError);

    expect(() => localStore.getAdminModerationState(testBuyer.id)).toThrow(AppError);

    const adminId = ensureTestAdmin();
    const modState = localStore.getAdminModerationState(adminId);
    expect(modState.reports.length).toBeGreaterThanOrEqual(8);

    localStore.performAdminAction(adminId, {
      action: 'suspend_account',
      targetUserId: testBuyer.id,
      reason: 'Abusive report flooding',
    });
    expect(() => localStore.loginWithCredentials('seyi.testbuyer@example.ng', userSecret)).toThrow(
      AppError
    );

    // Suspended user submits appeal and admin approves it
    const appeal = localStore.submitAppeal(null, {
      emailOrPhone: 'seyi.testbuyer@example.ng',
      password: userSecret,
      reason: 'Account reinstatement',
      message: 'My account was flagged during testing, please reinstate.',
    });
    expect(appeal.status).toBe('open');

    localStore.performAdminAction(adminId, {
      action: 'resolve_appeal',
      appealId: appeal.id,
      appealDecision: 'approved',
      reason: 'Verified user appeal approved',
    });
    expect(localStore.loginWithCredentials('seyi.testbuyer@example.ng', userSecret).id).toBe(
      testBuyer.id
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

    const adminId = ensureTestAdmin();
    localStore.performAdminAction(adminId, {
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
      validateBootstrapEnv({
        ADMIN_EMAIL: 'ops@marketly.ng',
        ADMIN_PASSWORD: ['Market', 'ly123!'].join(''),
      })
    ).toThrow(AppError);
    expect(() =>
      validateBootstrapEnv({
        ADMIN_EMAIL: 'admin@marketly.ng',
        ADMIN_PASSWORD: `ProdAdmin-${crypto.randomBytes(12).toString('hex')}`,
      })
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
    expect(result.role).toBe('SUPER_ADMIN');
    expect(result.email).toBe('ops.admin@marketly.ng');
    expect(freshDb.adminBootstrapCompletedAt).toBeTruthy();

    const createdProfile = freshDb.profiles[0];
    expect(createdProfile.passwordHash).not.toBe(testSecret);
    expect(verifyPassword(testSecret, createdProfile.passwordHash)).toBe(true);
    expect(createdProfile.role).toBe('SUPER_ADMIN');

    // Persisting to local store allows logging in as the bootstrapped admin
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(freshDb, null, 2), 'utf8');
    const loggedIn = localStore.loginWithCredentials('ops.admin@marketly.ng', testSecret);
    expect(loggedIn.role).toBe('SUPER_ADMIN');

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

  it('prevents production startup with demo seeding/accounts and guarantees demo seed has no admins', () => {
    const validProdSecret = crypto.randomBytes(32).toString('hex');

    // Demo seeding enabled in production must fail startup
    expect(() =>
      assertProductionSecurityConfig({
        NODE_ENV: 'production',
        SEED_DEMO_DATA: 'true',
        MARKETLY_ENABLE_DEMO_ACCOUNTS: 'false',
        MARKETLY_SESSION_SECRET: validProdSecret,
      })
    ).toThrow(/SEED_DEMO_DATA/);

    // Demo switcher enabled in production must fail startup
    expect(() =>
      assertProductionSecurityConfig({
        NODE_ENV: 'production',
        SEED_DEMO_DATA: 'false',
        MARKETLY_ENABLE_DEMO_ACCOUNTS: 'true',
        MARKETLY_SESSION_SECRET: validProdSecret,
      })
    ).toThrow(/MARKETLY_ENABLE_DEMO_ACCOUNTS/);

    // Valid production config passes
    expect(() =>
      assertProductionSecurityConfig({
        NODE_ENV: 'production',
        SEED_DEMO_DATA: 'false',
        MARKETLY_ENABLE_DEMO_ACCOUNTS: 'false',
        MARKETLY_SESSION_SECRET: validProdSecret,
      })
    ).not.toThrow();

    // Production mode with uninitialized local store never creates demo accounts
    const prevNodeEnv = process.env.NODE_ENV;
    const prevSecret = process.env.MARKETLY_SESSION_SECRET;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      process.env.SEED_DEMO_DATA = 'false';
      process.env.MARKETLY_ENABLE_DEMO_ACCOUNTS = 'false';
      process.env.MARKETLY_SESSION_SECRET = validProdSecret;
      expect(localStore.searchListings({})).toEqual([]);
      const dbAfterProdBoot = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as LocalDatabase;
      expect(dbAfterProdBoot.profiles).toHaveLength(0);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      process.env.MARKETLY_SESSION_SECRET = prevSecret;
    }

    // Demo seed itself never grants admin privileges and uses unique runtime hashes
    const seedA = createInitialSeedDatabase();
    const seedB = createInitialSeedDatabase();
    expect(seedA.profiles.every((p) => p.role === 'USER')).toBe(true);
    expect(seedA.profiles.some((p) => p.email === 'admin@marketly.ng')).toBe(false);
    expect(seedA.profiles[0].passwordHash).not.toBe(seedB.profiles[0].passwordHash);
  });

  it('revokes compromised seeded admin, resets genuine admin password, and invalidates all sessions', () => {
    const legacyAdmin = {
      ...createInitialSeedDatabase().profiles[0],
      id: 'user-kemi-admin',
      email: 'admin@marketly.ng',
      role: 'SUPER_ADMIN' as const,
      tokenVersion: 1,
    };
    const db: LocalDatabase = {
      ...createInitialSeedDatabase(),
      sessionEpoch: null,
    };
    db.profiles.push(legacyAdmin);
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');

    const priorClaims = localStore.issueSessionClaims('user-chinedu');
    const priorToken = verifySessionToken(signSessionToken('user-chinedu', priorClaims));
    expect(
      localStore.validateSessionClaims(
        priorToken!.userId,
        priorToken!.ver ?? 1,
        priorToken!.epoch ?? null
      )
    ).toBe(true);

    const newAdminSecret = `OwnerAdmin-${crypto.randomBytes(12).toString('hex')}!9`;
    const parsedReset = validateResetAdminEnv({
      CURRENT_ADMIN_EMAIL: 'admin@marketly.ng',
      NEW_ADMIN_EMAIL: 'founder@marketly.ng',
      NEW_ADMIN_PASSWORD: newAdminSecret,
      NEW_ADMIN_NAME: 'Founder Admin',
    });
    const resetResult = resetAdminInLocalStore(db, parsedReset);
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');

    expect(resetResult.previousEmail).toBe('admin@marketly.ng');
    expect(resetResult.newEmail).toBe('founder@marketly.ng');
    expect(resetResult.sessionsInvalidated).toBe(true);
    expect(resetResult.auditLogId).toBeTruthy();

    // Admin email replaced and demo details wiped on the existing admin profile
    expect(db.profiles.some((p) => p.email === 'admin@marketly.ng')).toBe(false);
    const updatedProfile = db.profiles.find((p) => p.id === 'user-kemi-admin');
    expect(updatedProfile?.email).toBe('founder@marketly.ng');
    expect(updatedProfile?.fullName).toBe('Founder Admin');
    expect(updatedProfile?.role).toBe('SUPER_ADMIN');
    expect(db.moderationAuditLogs[0]?.action).toBe('security_admin_recovery');

    // Prior session tokens issued before reset are immediately invalidated
    expect(
      localStore.validateSessionClaims(
        priorToken!.userId,
        priorToken!.ver ?? 1,
        priorToken!.epoch ?? null
      )
    ).toBe(false);

    // Genuine admin logs in with new password and fresh session claims pass validation
    const freshAdmin = localStore.loginWithCredentials('founder@marketly.ng', newAdminSecret);
    expect(freshAdmin.role).toBe('SUPER_ADMIN');
    const newClaims = localStore.issueSessionClaims(freshAdmin.id);
    expect(localStore.validateSessionClaims(freshAdmin.id, newClaims.tokenVersion, newClaims.epoch)).toBe(
      true
    );
  });

  it('enforces granular RBAC permissions for USER, SUPPORT, VERIFICATION_OFFICER, MODERATOR, and SUPER_ADMIN including self/hierarchy/reauth guards', () => {
    const superPass = `Super-${crypto.randomBytes(12).toString('hex')}!9`;
    const db: LocalDatabase = {
      ...createInitialSeedDatabase(),
      adminBootstrapCompletedAt: null,
    };
    const superBoot = bootstrapAdminInLocalStore(db, {
      email: 'super@marketly.ng',
      password: superPass,
      fullName: 'Primary Super Admin',
      state: 'Lagos',
      city: 'Victoria Island',
    });

    const mkStaff = (id: string, email: string, role: 'SUPPORT' | 'VERIFICATION_OFFICER' | 'MODERATOR' | 'SUPER_ADMIN') => {
      db.profiles.push({
        ...createInitialSeedDatabase().profiles[0],
        id,
        fullName: `Staff ${role}`,
        email,
        phoneE164: null,
        businessName: null,
        businessSlug: null,
        role,
        isSuspended: false,
        lastLoginAt: null,
        lastReauthenticatedAt: null,
        mfaEnabled: false,
        tokenVersion: 1,
      });
    };

    mkStaff('staff-support', 'support@marketly.ng', 'SUPPORT');
    mkStaff('staff-verify', 'verify@marketly.ng', 'VERIFICATION_OFFICER');
    mkStaff('staff-mod', 'mod@marketly.ng', 'MODERATOR');
    mkStaff('staff-super-2', 'super2@marketly.ng', 'SUPER_ADMIN');

    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');

    // Sanity check role matrix
    expect(getPermissionsForRole('USER')).toEqual([]);
    expect(ROLE_PERMISSIONS.SUPPORT).toEqual(['users.view']);

    // 1. Ordinary USER blocked from all admin functions
    expect(() => localStore.getAdminModerationState('user-funke')).toThrow(AppError);
    expect(() =>
      localStore.performAdminAction('user-funke', {
        action: 'remove_listing',
        targetListingId: 'lst-iphone-14-pro',
        reason: 'Unauthorized try',
      })
    ).toThrow(AppError);
    expect(() => localStore.getAdministratorsState('user-funke')).toThrow(AppError);

    // 2. SUPPORT: can view users/overview, receives empty auditLogs/verificationQueue, cannot mutate
    const supportState = localStore.getAdminModerationState('staff-support');
    expect(supportState.users.length).toBeGreaterThan(0);
    expect(supportState.auditLogs).toEqual([]);
    expect(supportState.verificationQueue).toEqual([]);
    for (const action of [
      'suspend_account',
      'external_verify',
      'review_verification',
      'remove_listing',
      'dismiss_report',
      'resolve_appeal',
      'promote_listing',
    ] as const) {
      expect(() =>
        localStore.performAdminAction('staff-support', {
          action,
          targetUserId: 'user-funke',
          targetListingId: 'lst-iphone-14-pro',
          reason: 'Support cannot mutate',
        })
      ).toThrow(AppError);
    }
    expect(() => localStore.getAdministratorsState('staff-support')).toThrow(AppError);
    expect(() => localStore.getSystemSettings('staff-support')).toThrow(AppError);

    // 3. VERIFICATION_OFFICER: can review verification queue, grant/revoke verification badges, view audit logs; cannot suspend or moderate listings
    const verState = localStore.getAdminModerationState('staff-verify');
    expect(verState.verificationQueue.length).toBeGreaterThan(0);
    localStore.performAdminAction('staff-verify', {
      action: 'review_verification',
      targetUserId: 'user-funke',
      reason: 'Reviewed submitted KYC details',
    });
    localStore.performAdminAction('staff-verify', {
      action: 'external_verify',
      targetUserId: 'user-funke',
      reason: 'Verified identity documents',
    });
    expect(localStore.getProfile('user-funke')?.externalVerified).toBe(true);
    expect(localStore.getAdminModerationState('staff-verify').auditLogs.length).toBeGreaterThanOrEqual(
      2
    );
    expect(() =>
      localStore.performAdminAction('staff-verify', {
        action: 'suspend_account',
        targetUserId: 'user-funke',
        reason: 'Not allowed for verification officer',
      })
    ).toThrow(AppError);
    expect(() =>
      localStore.performAdminAction('staff-verify', {
        action: 'remove_listing',
        targetListingId: 'lst-iphone-14-pro',
        reason: 'Not allowed for verification officer',
      })
    ).toThrow(AppError);
    expect(() => localStore.getAdministratorsState('staff-verify')).toThrow(AppError);

    // 4. MODERATOR: manages listings, promotions, reports, appeals, ordinary-user suspensions; blocked from verification grants, admins, settings, and equal/higher staff
    localStore.performAdminAction('staff-mod', {
      action: 'promote_listing',
      targetListingId: 'lst-macbook-pro-m2',
      reason: 'Verified storefront promotion',
    });
    localStore.performAdminAction('staff-mod', {
      action: 'suspend_account',
      targetUserId: 'user-amina',
      reason: 'Moderator suspends ordinary USER',
    });
    expect(localStore.getProfile('user-amina')?.isSuspended).toBe(true);
    // Moderator cannot suspend equal (MODERATOR) or higher (SUPER_ADMIN) or self
    expect(() =>
      localStore.performAdminAction('staff-mod', {
        action: 'suspend_account',
        targetUserId: 'staff-mod',
        reason: 'Self suspension forbidden',
      })
    ).toThrow(AppError);
    expect(() =>
      localStore.performAdminAction('staff-mod', {
        action: 'suspend_account',
        targetUserId: superBoot.id,
        reason: 'Higher privilege suspension forbidden',
      })
    ).toThrow(AppError);
    // Moderator cannot verify badges or manage admins/settings
    expect(() =>
      localStore.performAdminAction('staff-mod', {
        action: 'external_revoke',
        targetUserId: 'user-funke',
        reason: 'Missing verification.grant permission',
      })
    ).toThrow(AppError);
    expect(() => localStore.getAdministratorsState('staff-mod')).toThrow(AppError);
    expect(() => localStore.getSystemSettings('staff-mod')).toThrow(AppError);

    // 5. SUPER_ADMIN role management requires confirmation, reason, recent password re-authentication, and blocks self/equal/final-Super-Admin
    expect(() =>
      localStore.changeUserRole(superBoot.id, {
        targetUserId: 'user-chinedu',
        newRole: 'SUPPORT',
        confirmed: true,
        reason: 'Promote without recent password check',
      })
    ).toThrow(/re-authentication/i);

    localStore.reauthenticateUser(superBoot.id, superPass);

    // Cannot change own role
    expect(() =>
      localStore.changeUserRole(superBoot.id, {
        targetUserId: superBoot.id,
        newRole: 'USER',
        confirmed: true,
        reason: 'Self demotion forbidden',
      })
    ).toThrow(/own role/i);

    // Cannot act on equal-privilege SUPER_ADMIN
    expect(() =>
      localStore.changeUserRole(superBoot.id, {
        targetUserId: 'staff-super-2',
        newRole: 'MODERATOR',
        confirmed: true,
        reason: 'Equal privilege modification forbidden',
      })
    ).toThrow(/equal or higher/i);

    // Valid promotion recorded in audit log & bumps target tokenVersion
    const beforeClaims = localStore.issueSessionClaims('user-chinedu');
    const promoted = localStore.changeUserRole(superBoot.id, {
      targetUserId: 'user-chinedu',
      newRole: 'VERIFICATION_OFFICER',
      confirmed: true,
      reason: 'Assigned trusted KYC verification duties',
    });
    expect(promoted.role).toBe('VERIFICATION_OFFICER');
    expect(
      localStore.validateSessionClaims('user-chinedu', beforeClaims.tokenVersion, beforeClaims.epoch)
    ).toBe(false);

    // Super Admin settings management + audit log entry
    const updatedSettings = localStore.updateSystemSettings(superBoot.id, {
      maxSponsoredSlots: 3,
      maintenanceBanner: 'Scheduled maintenance at midnight WAT.',
      reason: 'Updated sponsored slot cap',
    });
    expect(updatedSettings.maxSponsoredSlots).toBe(3);

    const adminState = localStore.getAdministratorsState(superBoot.id);
    expect(adminState.administrators.some((a) => a.id === 'user-chinedu')).toBe(true);
    const logs = localStore.getAdminModerationState(superBoot.id).auditLogs;
    expect(logs.some((l) => l.action === 'role_changed')).toBe(true);
    expect(logs.some((l) => l.action === 'settings_updated')).toBe(true);
  });

  it('rejects HTTP calls without server permissions across admin/administrators/settings routes and enforces re-auth on HTTP', async () => {
    const db = createInitialSeedDatabase();
    const superPass = `ApiSuper-${crypto.randomBytes(12).toString('hex')}!9`;
    const superBoot = bootstrapAdminInLocalStore(db, {
      email: 'api.super@marketly.ng',
      password: superPass,
      fullName: 'API Super Admin',
      state: 'Lagos',
      city: 'Victoria Island',
    });
    db.profiles.push(
      {
        ...db.profiles[0],
        id: 'api-support',
        email: 'api.support@marketly.ng',
        phoneE164: null,
        businessName: null,
        businessSlug: null,
        role: 'SUPPORT',
      },
      {
        ...db.profiles[0],
        id: 'api-mod',
        email: 'api.mod@marketly.ng',
        phoneE164: null,
        businessName: null,
        businessSlug: null,
        role: 'MODERATOR',
      }
    );
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');

    const cookieFor = (uid: string) => {
      const claims = localStore.issueSessionClaims(uid);
      return `marketly_session=${signSessionToken(uid, claims)}`;
    };

    // Unauthenticated requests return 401
    expect((await adminOverviewGet(new NextRequest('http://localhost:3007/api/admin'))).status).toBe(401);
    expect(
      (await adminDirectoryGet(new NextRequest('http://localhost:3007/api/admin/administrators'))).status
    ).toBe(401);

    // Ordinary USER gets 403 on all admin routes
    const userCookie = cookieFor('user-funke');
    expect(
      (
        await adminOverviewGet(
          new NextRequest('http://localhost:3007/api/admin', { headers: { Cookie: userCookie } })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminDirectoryGet(
          new NextRequest('http://localhost:3007/api/admin/administrators', {
            headers: { Cookie: userCookie },
          })
        )
      ).status
    ).toBe(403);

    // SUPPORT gets 200 on GET /api/admin (users.view), but 403 on mutations and admins/settings
    const supportCookie = cookieFor('api-support');
    expect(
      (
        await adminOverviewGet(
          new NextRequest('http://localhost:3007/api/admin', { headers: { Cookie: supportCookie } })
        )
      ).status
    ).toBe(200);
    expect(
      (
        await adminOverviewPost(
          new NextRequest('http://localhost:3007/api/admin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: supportCookie },
            body: JSON.stringify({
              action: 'remove_listing',
              targetListingId: 'lst-iphone-14-pro',
              reason: 'Support unauthorized',
            }),
          })
        )
      ).status
    ).toBe(403);

    // MODERATOR gets 200 on moderation POST, but 403 on verification_grant, admins directory, and settings
    const modCookie = cookieFor('api-mod');
    expect(
      (
        await adminOverviewPost(
          new NextRequest('http://localhost:3007/api/admin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: modCookie },
            body: JSON.stringify({
              action: 'external_verify',
              targetUserId: 'user-funke',
              reason: 'Moderator unauthorized verify',
            }),
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminSettingsPatch(
          new NextRequest('http://localhost:3007/api/admin/settings', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: modCookie },
            body: JSON.stringify({ maxSponsoredSlots: 1, reason: 'Unauthorized' }),
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminDirectoryGet(
          new NextRequest('http://localhost:3007/api/admin/administrators', {
            headers: { Cookie: modCookie },
          })
        )
      ).status
    ).toBe(403);

    // SUPER_ADMIN succeeds on settings, fails role change until POST /api/auth/reauthenticate runs
    const superCookie = cookieFor(superBoot.id);
    expect(
      (
        await adminSettingsPatch(
          new NextRequest('http://localhost:3007/api/admin/settings', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: superCookie },
            body: JSON.stringify({ maxSponsoredSlots: 3, reason: 'Super Admin adjustment' }),
          })
        )
      ).status
    ).toBe(200);

    const rolePayload = JSON.stringify({
      targetUserId: 'user-chinedu',
      newRole: 'SUPPORT',
      confirmed: true,
      reason: 'Onboarding support specialist',
    });
    expect(
      (
        await adminDirectoryPost(
          new NextRequest('http://localhost:3007/api/admin/administrators', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: superCookie },
            body: rolePayload,
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await reauthPost(
          new NextRequest('http://localhost:3007/api/auth/reauthenticate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: superCookie },
            body: JSON.stringify({ password: superPass }),
          })
        )
      ).status
    ).toBe(200);

    expect(
      (
        await adminDirectoryPost(
          new NextRequest('http://localhost:3007/api/admin/administrators', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: superCookie },
            body: rolePayload,
          })
        )
      ).status
    ).toBe(200);
  });

  it('allows ordinary sellers to edit listings and preserve promotion state while blocking promotion tampering and routing promotions through protected endpoint', async () => {
    const modPass = `ModPass-${crypto.randomBytes(10).toString('hex')}!1`;
    const db = createInitialSeedDatabase();
    db.profiles.push({
      ...db.profiles[0],
      id: 'mod-promote-tester',
      email: 'mod.promote@marketly.ng',
      phoneE164: null,
      businessName: null,
      businessSlug: null,
      role: 'MODERATOR',
      passwordHash: crypto.createHash('sha256').update(modPass).digest('hex'),
    });
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');

    const sellerCookie = `marketly_session=${signSessionToken('user-chinedu', localStore.issueSessionClaims('user-chinedu'))}`;
    const modCookie = `marketly_session=${signSessionToken('mod-promote-tester', localStore.issueSessionClaims('mod-promote-tester'))}`;

    // 1. Ordinary seller edits normal fields on non-promoted listing without sending isPromoted -> 200 OK
    const editRes1 = await listingPatch(
      new NextRequest('http://localhost:3007/api/listings/lst-macbook-pro-m2', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: sellerCookie },
        body: JSON.stringify({ title: 'MacBook Pro 14 M2 Pro Updated', priceNgn: 1700000 }),
      }),
      { params: { id: 'lst-macbook-pro-m2' } }
    );
    expect(editRes1.status).toBe(200);
    const body1 = await editRes1.json();
    expect(body1.listing.title).toBe('MacBook Pro 14 M2 Pro Updated');
    expect(body1.listing.isPromoted).toBe(false);

    // 2. Ordinary seller edits an ALREADY promoted listing (lst-iphone-14-pro) without sending isPromoted -> preserves isPromoted & promotedUntil
    const beforePromoted = localStore.getListingById('lst-iphone-14-pro', 'user-chinedu', false)!;
    expect(beforePromoted.isPromoted).toBe(true);
    const editPromotedRes = await listingPatch(
      new NextRequest('http://localhost:3007/api/listings/lst-iphone-14-pro', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: sellerCookie },
        body: JSON.stringify({ title: 'iPhone 14 Pro 256GB Clean Price Drop' }),
      }),
      { params: { id: 'lst-iphone-14-pro' } }
    );
    expect(editPromotedRes.status).toBe(200);
    const body2 = await editPromotedRes.json();
    expect(body2.listing.title).toBe('iPhone 14 Pro 256GB Clean Price Drop');
    expect(body2.listing.isPromoted).toBe(true);
    expect(body2.listing.promotedUntil).toBe(beforePromoted.promotedUntil);

    // 3. Preserving exact existing promotion value in payload also succeeds, while attempting to change it returns 403
    const preserveRes = await listingPatch(
      new NextRequest('http://localhost:3007/api/listings/lst-iphone-14-pro', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: sellerCookie },
        body: JSON.stringify({
          title: 'iPhone 14 Pro Preserved',
          isPromoted: true,
          promotedUntil: beforePromoted.promotedUntil,
        }),
      }),
      { params: { id: 'lst-iphone-14-pro' } }
    );
    expect(preserveRes.status).toBe(200);

    const tamperRes = await listingPatch(
      new NextRequest('http://localhost:3007/api/listings/lst-macbook-pro-m2', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: sellerCookie },
        body: JSON.stringify({ title: 'Tamper Sponsor', isPromoted: true }),
      }),
      { params: { id: 'lst-macbook-pro-m2' } }
    );
    expect(tamperRes.status).toBe(403);

    // 4. Dedicated /api/listings/[id]/promote endpoint rejects ordinary sellers (403) and allows MODERATOR (200)
    const sellerPromoteTry = await listingPromotePost(
      new NextRequest('http://localhost:3007/api/listings/lst-macbook-pro-m2/promote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: sellerCookie },
        body: JSON.stringify({ isPromoted: true, durationDays: 7 }),
      }),
      { params: { id: 'lst-macbook-pro-m2' } }
    );
    expect(sellerPromoteTry.status).toBe(403);

    const modPromoteOk = await listingPromotePost(
      new NextRequest('http://localhost:3007/api/listings/lst-macbook-pro-m2/promote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: modCookie },
        body: JSON.stringify({ isPromoted: true, durationDays: 14, reason: 'Billing verified' }),
      }),
      { params: { id: 'lst-macbook-pro-m2' } }
    );
    expect(modPromoteOk.status).toBe(200);
    const bodyPromote = await modPromoteOk.json();
    expect(bodyPromote.listing.isPromoted).toBe(true);
    expect(bodyPromote.listing.promotedUntil).toBeTruthy();
  });

  it('supports secure self-service password reset for users, prevents enumeration/admin self-reset, invalidates prior sessions, and consumes one-time code', async () => {
    const oldPass = `OldUser-${crypto.randomBytes(8).toString('hex')}`;
    const newPass = `NewUser-${crypto.randomBytes(8).toString('hex')}`;
    const user = localStore.registerUser({
      fullName: 'Tolu ResetUser',
      email: 'tolu.reset@example.ng',
      phone: '+2348055566778',
      password: oldPass,
      state: 'Lagos',
      city: 'Ikeja',
    });

    const priorClaims = localStore.issueSessionClaims(user.id);
    expect(localStore.validateSessionClaims(user.id, priorClaims.tokenVersion, priorClaims.epoch)).toBe(
      true
    );

    // Non-existent user returns generic 200 without revealing account existence
    const unknownRes = await forgotPasswordPost(
      new NextRequest('http://localhost:3007/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailOrPhone: 'nobody@example.ng' }),
      })
    );
    expect(unknownRes.status).toBe(200);
    expect((await unknownRes.json()).devHintCode).toBeUndefined();

    // Staff/admin accounts never receive self-service password reset OTPs
    const adminId = ensureTestAdmin();
    const adminEmail = localStore.getProfile(adminId)!.email;
    const staffResetReq = await forgotPasswordPost(
      new NextRequest('http://localhost:3007/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailOrPhone: adminEmail }),
      })
    );
    expect(staffResetReq.status).toBe(200);
    expect((await staffResetReq.json()).devHintCode).toBeUndefined();

    // Valid ordinary user requests reset code
    const reqRes = await forgotPasswordPost(
      new NextRequest('http://localhost:3007/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailOrPhone: 'tolu.reset@example.ng' }),
      })
    );
    expect(reqRes.status).toBe(200);
    const { devHintCode } = (await reqRes.json()) as { devHintCode: string };
    expect(devHintCode).toMatch(/^\d{6}$/);

    // Stored reset token is hashed, never plaintext
    const rawDb = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as LocalDatabase;
    expect(rawDb.passwordResetTokens?.[0]?.tokenHash).not.toBe(devHintCode);

    // Wrong code fails cleanly with 400
    const badCodeRes = await resetPasswordPost(
      new NextRequest('http://localhost:3007/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailOrPhone: 'tolu.reset@example.ng',
          code: '000000',
          newPassword: newPass,
        }),
      })
    );
    expect(badCodeRes.status).toBe(400);

    // Valid code resets password, invalidates prior sessions, and consumes token
    const okResetRes = await resetPasswordPost(
      new NextRequest('http://localhost:3007/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailOrPhone: 'tolu.reset@example.ng',
          code: devHintCode,
          newPassword: newPass,
        }),
      })
    );
    expect(okResetRes.status).toBe(200);

    // Replaying the same one-time code fails
    const replayRes = await resetPasswordPost(
      new NextRequest('http://localhost:3007/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailOrPhone: 'tolu.reset@example.ng',
          code: devHintCode,
          newPassword: `${newPass}2`,
        }),
      })
    );
    expect(replayRes.status).toBe(400);

    // Prior session cookie invalidated; old password rejected; new password succeeds
    expect(localStore.validateSessionClaims(user.id, priorClaims.tokenVersion, priorClaims.epoch)).toBe(
      false
    );
    expect(() => localStore.loginWithCredentials('tolu.reset@example.ng', oldPass)).toThrow(AppError);
    expect(localStore.loginWithCredentials('tolu.reset@example.ng', newPass).id).toBe(user.id);
  });

  it('passes automated working-tree secret scan with zero findings', () => {
    const findings = scanRepository(process.cwd(), false);
    expect(findings).toEqual([]);
  });
});
