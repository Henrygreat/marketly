import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { normalizeNigerianPhone, formatNigerianPhoneDisplay } from '@/lib/nigeria';
import { listingMatchesSavedSearch } from '@/lib/server/matching';
import { RateLimitError } from '@/lib/server/rate-limit';
import { AppError, localStore } from '@/lib/server/store';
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
  });
});
