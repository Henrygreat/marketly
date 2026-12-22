import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'marketly-mobile-'));
const UPLOAD_TEST_DIR = path.join(TEST_DIR, 'uploads');
process.env.MARKETLY_DATA_DIR = TEST_DIR;
process.env.UPLOAD_DIR = UPLOAD_TEST_DIR;
process.env.MARKETLY_BACKEND = 'local';
process.env.MARKETLY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

import { POST as authPost, GET as authGet } from '@/app/api/auth/session/route';
import { GET as convDetailGet, POST as convDetailPost } from '@/app/api/conversations/[id]/route';
import { GET as convsGet, POST as convsPost } from '@/app/api/conversations/route';
import { GET as listingGet, PATCH as listingPatch } from '@/app/api/listings/[id]/route';
import { POST as savePost } from '@/app/api/listings/[id]/save/route';
import { GET as listingsGet, POST as listingsPost } from '@/app/api/listings/route';
import { GET as mobileBootstrapGet } from '@/app/api/mobile/v1/bootstrap/route';
import { POST as offerRespondPost } from '@/app/api/offers/[id]/route';
import { GET as savedGet } from '@/app/api/saved/route';
import { POST as uploadsPost } from '@/app/api/uploads/route';
import { signSessionToken } from '@/lib/server/auth';
import { hashPassword } from '@/lib/server/password';
import { localStore } from '@/lib/server/store';
import { resolveApiBaseUrl } from '../apps/mobile/src/config/url';
import { createMarketlyClient, type TokenStorageAdapter } from '../apps/mobile/src/lib/api';

const DB_FILE = path.join(TEST_DIR, 'marketly-db.json');

function createMemoryTokenStore(): TokenStorageAdapter {
  let token: string | null = null;
  return {
    getToken: async () => token,
    setToken: async (next: string) => {
      token = next;
    },
    clearToken: async () => {
      token = null;
    },
  };
}

function setKnownPassword(userId: string, plainPassword: string) {
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const target = db.profiles.find((p: { id: string }) => p.id === userId);
  target.passwordHash = hashPassword(plainPassword);
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function webCookieHeaders(userId: string) {
  const claims = localStore.issueSessionClaims(userId);
  const token = signSessionToken(userId, claims);
  return {
    'content-type': 'application/json',
    cookie: `marketly_session=${encodeURIComponent(token)}`,
  };
}

/**
 * In-process fetch router dispatching mobile HTTPS client requests directly into Next.js API handlers
 * without cookies (pure Bearer auth parity check).
 */
function createNextRouteFetchAdapter(): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = String(input).replace(/^https:\/\/api\.marketly\.test/, 'http://localhost:3000');
    const url = new URL(rawUrl);
    const req = new NextRequest(url.toString(), {
      method: init?.method || 'GET',
      headers: init?.headers,
      body: init?.body as BodyInit | undefined,
    });

    if (url.pathname === '/api/mobile/v1/bootstrap' && req.method === 'GET') {
      return mobileBootstrapGet(req);
    }
    if (url.pathname === '/api/auth/session') {
      if (req.method === 'GET') return authGet(req);
      if (req.method === 'POST') return authPost(req);
    }
    if (url.pathname === '/api/uploads' && req.method === 'POST') {
      return uploadsPost(req);
    }
    if (url.pathname === '/api/listings') {
      if (req.method === 'GET') return listingsGet(req);
      if (req.method === 'POST') return listingsPost(req);
    }
    const saveMatch = url.pathname.match(/^\/api\/listings\/([^/]+)\/save$/);
    if (saveMatch && req.method === 'POST') {
      return savePost(req, { params: { id: decodeURIComponent(saveMatch[1]) } });
    }
    const listingMatch = url.pathname.match(/^\/api\/listings\/([^/]+)$/);
    if (listingMatch) {
      const id = decodeURIComponent(listingMatch[1]);
      if (req.method === 'GET') return listingGet(req, { params: { id } });
      if (req.method === 'PATCH') return listingPatch(req, { params: { id } });
    }
    if (url.pathname === '/api/saved' && req.method === 'GET') {
      return savedGet(req);
    }
    if (url.pathname === '/api/conversations') {
      if (req.method === 'GET') return convsGet(req);
      if (req.method === 'POST') return convsPost(req);
    }
    const convMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)$/);
    if (convMatch) {
      const id = decodeURIComponent(convMatch[1]);
      if (req.method === 'GET') return convDetailGet(req, { params: { id } });
      if (req.method === 'POST') return convDetailPost(req, { params: { id } });
    }
    const offerMatch = url.pathname.match(/^\/api\/offers\/([^/]+)$/);
    if (offerMatch && req.method === 'POST') {
      return offerRespondPost(req, { params: { id: decodeURIComponent(offerMatch[1]) } });
    }

    throw new Error(`Unhandled route in mobile test adapter: ${req.method} ${url.pathname}`);
  }) as typeof fetch;
}

describe('Marketly Android Mobile Client & Shared Backend API Compatibility', () => {
  beforeEach(() => {
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
    if (fs.existsSync(UPLOAD_TEST_DIR)) fs.rmSync(UPLOAD_TEST_DIR, { recursive: true, force: true });
    localStore.searchListings({});
  });

  afterAll(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it('enforces HTTPS for staging/production URLs and exposes versioned bootstrap metadata', async () => {
    expect(() => resolveApiBaseUrl('staging', 'http://staging.marketly.encif.com')).toThrow(/HTTPS/i);
    expect(() => resolveApiBaseUrl('production', 'http://marketly.encif.com')).toThrow(/HTTPS/i);
    expect(resolveApiBaseUrl('staging', 'https://staging.marketly.encif.com/')).toBe(
      'https://staging.marketly.encif.com'
    );
    expect(resolveApiBaseUrl('development', 'http://10.0.2.2:3000')).toBe('http://10.0.2.2:3000');

    const oldAppRes = await mobileBootstrapGet(
      new NextRequest('http://localhost:3000/api/mobile/v1/bootstrap', {
        headers: { 'x-marketly-app-version': '0.9.0' },
      })
    );
    expect(oldAppRes.status).toBe(200);
    const oldBody = await oldAppRes.json();
    expect(oldBody.apiVersion).toBe('1');
    expect(oldBody.upgradeRequired).toBe(true);
    expect(oldBody.categories.length).toBeGreaterThan(5);
    expect(oldBody.locations.length).toBeGreaterThan(10);

    const currentAppRes = await mobileBootstrapGet(
      new NextRequest('http://localhost:3000/api/mobile/v1/bootstrap', {
        headers: { 'x-marketly-app-version': '1.0.0' },
      })
    );
    const currentBody = await currentAppRes.json();
    expect(currentBody.upgradeRequired).toBe(false);
  });

  it('completes the full Android <-> Web workflow: sign in, browse, photo upload + post, web price edit -> app sees update, app marks sold -> web sees sold, plus saved & messaging', async () => {
    const sellerPw = 'Mob!' + crypto.randomBytes(6).toString('hex');
    const buyerPw = 'Mob!' + crypto.randomBytes(6).toString('hex');
    setKnownPassword('user-chinedu', sellerPw);
    setKnownPassword('user-amina', buyerPw);

    const routeFetch = createNextRouteFetchAdapter();
    const sellerTokenStore = createMemoryTokenStore();
    const buyerTokenStore = createMemoryTokenStore();

    const sellerMobile = createMarketlyClient({
      baseUrl: 'https://api.marketly.test',
      tokenStore: sellerTokenStore,
      fetchImpl: routeFetch,
    });
    const buyerMobile = createMarketlyClient({
      baseUrl: 'https://api.marketly.test',
      tokenStore: buyerTokenStore,
      fetchImpl: routeFetch,
    });

    // 1. Sign in via mobile client & store Bearer token securely (no cookies used on mobile calls)
    const sellerLogin = await sellerMobile.login('chinedu@techhubikeja.ng', sellerPw);
    expect(sellerLogin.user.id).toBe('user-chinedu');
    expect(sellerLogin.accessToken).toBeTruthy();
    expect(await sellerTokenStore.getToken()).toBe(sellerLogin.accessToken);

    const sessionCheck = await sellerMobile.getSession();
    expect(sessionCheck.user?.id).toBe('user-chinedu');

    // 2. Browse listings and open a listing
    const activeListings = await sellerMobile.searchListings({ q: 'iPhone' });
    expect(activeListings.length).toBeGreaterThan(0);
    const opened = await sellerMobile.getListing(activeListings[0].id, true);
    expect(opened.listing.id).toBe(activeListings[0].id);

    // 3. Upload photo + Post a listing from Android (via real /api/uploads magic-byte check with Bearer auth)
    const validPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    );
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(validPng)], { type: 'image/png' }), 'android-cam.png');
    const upRes = await uploadsPost(
      new NextRequest('http://localhost:3000/api/uploads', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await sellerTokenStore.getToken()}`,
          'x-marketly-client': 'mobile',
        },
        body: fd,
      })
    );
    expect(upRes.status).toBe(200);
    const uploadedPhoto = await upRes.json();

    const createdListing = await sellerMobile.createListing({
      title: 'Galaxy Z Fold 5 512GB Android Post',
      description: 'Posted from Android app with clean hinge and verified battery health.',
      category: 'phones',
      condition: 'foreign_used',
      priceNgn: 1120000,
      isNegotiable: true,
      state: 'Lagos',
      city: 'Ikeja',
      area: 'Computer Village',
      attributes: {
        brand: 'Samsung',
        model: 'Galaxy Z Fold 5',
        storage_gb: '512',
      },
      photos: [{ id: uploadedPhoto.id, url: uploadedPhoto.url, order: 0 }],
      status: 'active',
    });
    expect(createdListing.id).toBeTruthy();
    expect(createdListing.priceNgn).toBe(1120000);

    // 4. Edit its price on the WEBSITE (web cookie session) -> Mobile app sees new price!
    const webEditRes = await listingPatch(
      new NextRequest(`http://localhost:3000/api/listings/${createdListing.id}`, {
        method: 'PATCH',
        headers: webCookieHeaders('user-chinedu'),
        body: JSON.stringify({ priceNgn: 995000 }),
      }),
      { params: { id: createdListing.id } }
    );
    expect(webEditRes.status).toBe(200);

    const mobileAfterWebEdit = await sellerMobile.getListing(createdListing.id, false);
    expect(mobileAfterWebEdit.listing.priceNgn).toBe(995000);

    // Buyer mobile flow: Search, Save listing, and Start Chat + Offer -> Seller counters -> Buyer accepts
    await buyerMobile.login('amina.bello@example.ng', buyerPw);
    const foundBySearch = await buyerMobile.searchListings({ q: 'Fold 5', state: 'Lagos' });
    expect(foundBySearch[0]?.id).toBe(createdListing.id);
    expect(foundBySearch[0]?.priceNgn).toBe(995000);

    const savedToggle = await buyerMobile.toggleSaveListing(createdListing.id);
    expect(savedToggle.saved).toBe(true);
    const savedList = await buyerMobile.getSaved();
    expect(savedList.savedListings.some((l) => l.id === createdListing.id)).toBe(true);

    const convStart = await buyerMobile.startConversation({
      listingId: createdListing.id,
      initialMessage: 'Hello, can we do 950k today in Ikeja?',
      offerAmountNgn: 950000,
    });
    const sellerInbox = await sellerMobile.listConversations();
    expect(sellerInbox.some((c) => c.conversation.id === convStart.conversation.id)).toBe(true);

    const offerId = convStart.offers[0].id;
    const countered = await sellerMobile.respondOffer(offerId, 'counter', 975000, 'Meet at 975k');
    const counterOffer = countered.offers[countered.offers.length - 1];
    expect(counterOffer.amountNgn).toBe(975000);

    const accepted = await buyerMobile.respondOffer(counterOffer.id, 'accept');
    expect(accepted.offers[accepted.offers.length - 1].status).toBe('accepted');

    // Unrelated user cannot read private conversation via Bearer token
    const funkeToken = signSessionToken('user-funke', localStore.issueSessionClaims('user-funke'));
    const unauthConvRes = await convDetailGet(
      new NextRequest(`http://localhost:3000/api/conversations/${convStart.conversation.id}`, {
        headers: { authorization: `Bearer ${funkeToken}` },
      }),
      { params: { id: convStart.conversation.id } }
    );
    expect(unauthConvRes.status).toBe(403);

    // 5. Seller marks listing SOLD in Android app -> Website sees it as sold!
    const markedSold = await sellerMobile.updateListing(createdListing.id, { status: 'sold' });
    expect(markedSold.status).toBe('sold');

    const webCheckRes = await listingGet(
      new NextRequest(`http://localhost:3000/api/listings/${createdListing.id}`, {
        headers: webCookieHeaders('user-chinedu'),
      }),
      { params: { id: createdListing.id } }
    );
    expect(webCheckRes.status).toBe(200);
    const webBody = await webCheckRes.json();
    expect(webBody.listing.status).toBe('sold');
  });
});
