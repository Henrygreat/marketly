import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { PNG } from 'pngjs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { GET as adminDirectoryGet } from '@/app/api/admin/administrators/route';
import { GET as adminOverviewGet } from '@/app/api/admin/route';
import { GET as abroadRequestsGet, POST as abroadRequestsPost } from '@/app/api/abroad/requests/route';
import { POST as logisticsPartnersPost } from '@/app/api/logistics/partners/route';
import { GET as logisticsRequestDetailGet, POST as logisticsRequestActionPost } from '@/app/api/logistics/requests/[id]/route';
import { GET as logisticsRequestsGet, POST as logisticsRequestsPost } from '@/app/api/logistics/requests/route';
import { DELETE as profileAvatarDelete, POST as profileAvatarPost } from '@/app/api/profile/avatar/route';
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

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'marketly-v2-'));
const UPLOAD_TEST_DIR = path.join(TEST_DIR, 'uploads');
process.env.MARKETLY_DATA_DIR = TEST_DIR;
process.env.UPLOAD_DIR = UPLOAD_TEST_DIR;
process.env.MARKETLY_BACKEND = 'local';
process.env.MARKETLY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
delete process.env.MARKETLY_ENABLE_ABROAD;

const DB_FILE = path.join(TEST_DIR, 'marketly-db.json');

function makePngBuffer(width: number, height: number): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      png.data[idx] = 24;
      png.data[idx + 1] = 140;
      png.data[idx + 2] = 95;
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

function addStaff(id: string, email: string, role: 'MODERATOR' | 'VERIFICATION_OFFICER' | 'SUPER_ADMIN') {
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const now = new Date().toISOString();
  db.profiles.push({
    id,
    fullName: `${role} User`,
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
    area: 'Ikeja',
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

function authCookie(userId: string) {
  const claims = localStore.issueSessionClaims(userId);
  const token = signSessionToken(userId, claims);
  return `marketly_session=${encodeURIComponent(token)}`;
}

describe('Marketly Unified Expansion Updates (Abroad UK/USA/China, Delivery Matching, Avatars, One Admin Menu)', () => {
  beforeEach(() => {
    delete process.env.MARKETLY_ENABLE_ABROAD;
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
    if (fs.existsSync(UPLOAD_TEST_DIR)) fs.rmSync(UPLOAD_TEST_DIR, { recursive: true, force: true });
    localStore.searchListings({});
  });

  afterAll(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it('supports Request from Abroad for UK, United States & China, filters by origin, and preserves legacy UK requests', async () => {
    // Seed an older pre-migration UK request without modern quantity/photos fields
    const legacyDb = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    legacyDb.abroadRequests = [
      {
        id: 'abr-legacy-uk',
        buyerId: 'user-amina',
        productName: 'Dyson Airwrap Multi-Styler UK Plug',
        productUrl: 'https://www.dyson.co.uk/',
        brand: 'Dyson',
        model: 'Complete Long',
        specifications: 'UK 3-pin plug',
        itemCategory: 'Appliances',
        condition: 'brand_new',
        maxBudgetNgn: 850000,
        purchaseCountry: '',
        destinationState: 'Lagos',
        destinationCity: 'Lekki',
        destinationArea: 'Phase 1',
        deadlineDate: null,
        specialRequirements: '',
        status: 'OPEN',
        selectedAgentId: null,
        selectedQuoteId: null,
        createdAt: '2025-05-01T10:00:00.000Z',
        updatedAt: '2025-05-01T10:00:00.000Z',
      },
    ];
    fs.writeFileSync(DB_FILE, JSON.stringify(legacyDb, null, 2), 'utf8');

    const origins = [
      { origin: 'United Kingdom', item: 'iPhone 15 Pro 256GB UK Unlocked', city: 'Ikeja', state: 'Lagos' },
      { origin: 'United States', item: 'MacBook Air M3 16GB US Keyboard', city: 'Wuse', state: 'Abuja (FCT)' },
      { origin: 'China', item: 'Inverter Lithium Battery Pack 5kWh', city: 'Nnewi', state: 'Anambra' },
    ] as const;

    for (const c of origins) {
      const res = await abroadRequestsPost(
        new NextRequest('http://localhost:3000/api/abroad/requests', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: authCookie('user-amina') },
          body: JSON.stringify({
            purchaseCountry: c.origin,
            productName: c.item,
            quantity: 2,
            photos: ['/seed/iphone-14-pro.svg'],
            itemCategory: 'Electronics',
            condition: 'brand_new',
            maxBudgetNgn: 1500000,
            destinationState: c.state,
            destinationCity: c.city,
          }),
        })
      );
      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.request.purchaseCountry).toBe(c.origin);
      expect(data.request.quantity).toBe(2);
    }

    const allRes = await abroadRequestsGet(new NextRequest('http://localhost:3000/api/abroad/requests'));
    const allData = await allRes.json();
    expect(allData.requests.length).toBe(4);
    const legacy = allData.requests.find((r: { id: string }) => r.id === 'abr-legacy-uk');
    expect(legacy.purchaseCountry).toBe('United Kingdom');
    expect(legacy.quantity).toBe(1);

    const usaRes = await abroadRequestsGet(
      new NextRequest('http://localhost:3000/api/abroad/requests?origin=United%20States')
    );
    const usaData = await usaRes.json();
    expect(usaData.requests).toHaveLength(1);
    expect(usaData.requests[0].purchaseCountry).toBe('United States');

    const chinaRes = await abroadRequestsGet(
      new NextRequest('http://localhost:3000/api/abroad/requests?origin=China')
    );
    const chinaData = await chinaRes.json();
    expect(chinaData.requests).toHaveLength(1);
    expect(chinaData.requests[0].purchaseCountry).toBe('China');
  });

  it('handles domestic & UK/USA/China international delivery requests with route coverage matching and itemised shipping/handling/customs quotes', async () => {
    addStaff('staff-ver-log', 'ver.log@marketly.ng', 'VERIFICATION_OFFICER');

    // Register partner covering UK->Nigeria international AND Lagos->Abuja interstate, NOT USA or China
    const regRes = await logisticsPartnersPost(
      new NextRequest('http://localhost:3000/api/logistics/partners', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: authCookie('user-tunde') },
        body: JSON.stringify({
          action: 'register',
          companyName: 'GIGL Global Express',
          cacNumber: 'RC-556677',
          registeredAddress: '12 Toyin Street, Ikeja, Lagos',
          representativeName: 'Tunde Logistics',
          insurancePolicy: 'AXA Cargo Shield',
          bankName: 'GTBank',
          bankAccountNumber: '0011223344',
          vehicleTypes: ['Vans', 'Air Cargo'],
          serviceCapabilities: ['SAME_CITY', 'INTERSTATE', 'INTERNATIONAL', 'CUSTOMS'],
          customsCapable: true,
          workingHours: 'Mon-Sat 8am-6pm',
          maxWeightKg: 200,
          pricingModel: 'Weight + customs itemised',
          lossDamagePolicy: 'Full insured value on declared cargo.',
          routes: [
            {
              originCountry: 'Nigeria',
              originState: 'Lagos',
              destinationState: 'Abuja (FCT)',
              routeType: 'INTERSTATE',
              estimatedHours: 36,
            },
            {
              originCountry: 'United Kingdom',
              originState: 'United Kingdom',
              destinationState: 'Lagos',
              routeType: 'INTERNATIONAL',
              estimatedHours: 120,
            },
          ],
        }),
      })
    );
    expect(regRes.status).toBe(201);
    const { partner } = await regRes.json();

    const approveRes = await logisticsPartnersPost(
      new NextRequest('http://localhost:3000/api/logistics/partners', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: authCookie('staff-ver-log') },
        body: JSON.stringify({
          action: 'verify_decision',
          partnerId: partner.id,
          decision: 'APPROVED',
          reason: 'Verified UK & domestic routes.',
        }),
      })
    );
    expect(approveRes.status).toBe(200);

    // 1. Domestic request (Lagos -> Abuja): MATCHED
    const domRes = await logisticsRequestsPost(
      new NextRequest('http://localhost:3000/api/logistics/requests', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: authCookie('user-amina') },
        body: JSON.stringify({
          scope: 'within_nigeria',
          originCountry: 'Nigeria',
          pickupState: 'Lagos',
          pickupCity: 'Ikeja',
          pickupArea: 'Computer Village',
          exactPickupAddress: 'Suite 4, Otigba Street',
          destinationState: 'Abuja (FCT)',
          destinationCity: 'Wuse',
          destinationArea: 'Wuse Zone 4',
          exactDestinationAddress: 'Plot 21, Wuse District',
          parcelCategory: 'Laptop',
          itemDescription: 'Dell XPS 15 sealed box',
          weightKg: 3,
          declaredValueNgn: 450000,
        }),
      })
    );
    expect(domRes.status).toBe(201);
    const domData = await domRes.json();
    expect(domData.request.coverageStatus).toBe('MATCHED');
    expect(domData.request.matchingPartners.map((p: { id: string }) => p.id)).toContain(partner.id);

    // 2. UK International delivery request: MATCHED & allows quote showing shipping, handling, customs separately
    const ukDelivRes = await logisticsRequestsPost(
      new NextRequest('http://localhost:3000/api/logistics/requests', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: authCookie('user-amina') },
        body: JSON.stringify({
          scope: 'international',
          originCountry: 'United Kingdom',
          pickupState: 'United Kingdom',
          pickupCity: 'London',
          pickupArea: 'Stratford Cargo Hub',
          exactPickupAddress: '18 Station Road, E15 London',
          destinationState: 'Lagos',
          destinationCity: 'Lekki',
          destinationArea: 'Lekki Phase 1',
          exactDestinationAddress: '15 Admiralty Way, Lekki',
          parcelCategory: 'Personal Electronics',
          itemDescription: 'Buyer-owned PlayStation 5 console',
          weightKg: 6.5,
          dimensionsCm: '45x35x20 cm',
          declaredValueNgn: 650000,
        }),
      })
    );
    expect(ukDelivRes.status).toBe(201);
    const ukData = await ukDelivRes.json();
    expect(ukData.request.scope).toBe('international');
    expect(ukData.request.originCountry).toBe('United Kingdom');
    expect(ukData.request.coverageStatus).toBe('MATCHED');

    const quoteRes = await logisticsRequestActionPost(
      new NextRequest(`http://localhost:3000/api/logistics/requests/${ukData.request.id}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: authCookie('user-tunde') },
        body: JSON.stringify({
          action: 'submit_quote',
          partnerId: partner.id,
          baseChargeNgn: 65000,
          distanceChargeNgn: 0,
          weightChargeNgn: 30000,
          handlingFeeNgn: 8500,
          insuranceFeeNgn: 6500,
          customsEstimateNgn: 45000,
          dutiesMode: 'PAYABLE_ON_ARRIVAL',
          expectedCollection: 'Next business day',
          estimatedDelivery: '5-7 working days',
        }),
      }),
      { params: { id: ukData.request.id } }
    );
    expect(quoteRes.status).toBe(201);
    const detailData = await (
      await logisticsRequestDetailGet(
        new NextRequest(`http://localhost:3000/api/logistics/requests/${ukData.request.id}`, {
          headers: { cookie: authCookie('user-amina') },
        }),
        { params: { id: ukData.request.id } }
      )
    ).json();
    expect(detailData.quotes[0].handlingFeeNgn).toBe(8500);
    expect(detailData.quotes[0].customsEstimateNgn).toBe(45000);

    // 3. USA & China International requests with NO covering provider yet -> AWAITING_PROVIDER & QUOTE_REQUESTED
    for (const origin of ['United States', 'China'] as const) {
      const intlRes = await logisticsRequestsPost(
        new NextRequest('http://localhost:3000/api/logistics/requests', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: authCookie('user-amina') },
          body: JSON.stringify({
            scope: 'international',
            originCountry: origin,
            pickupState: origin,
            pickupCity: origin === 'United States' ? 'Houston' : 'Guangzhou',
            pickupArea: 'Export Depot',
            exactPickupAddress: 'Warehouse B, Trade District',
            destinationState: 'Lagos',
            destinationCity: 'Ikeja',
            destinationArea: 'Alausa',
            exactDestinationAddress: '7 Obafemi Awolowo Way',
            parcelCategory: 'Home Goods',
            itemDescription: `Customer order from ${origin}`,
            weightKg: 8,
            dimensionsCm: '50x40x30 cm',
            declaredValueNgn: 300000,
          }),
        })
      );
      expect(intlRes.status).toBe(201);
      const intlData = await intlRes.json();
      expect(intlData.request.originCountry).toBe(origin);
      expect(intlData.request.status).toBe('QUOTE_REQUESTED');
      expect(intlData.request.coverageStatus).toBe('AWAITING_PROVIDER');
      expect(intlData.request.matchingPartners).toEqual([]);
    }

    const mineListRes = await logisticsRequestsGet(
      new NextRequest('http://localhost:3000/api/logistics/requests?scope=mine', {
        headers: { cookie: authCookie('user-amina') },
      })
    );
    expect(mineListRes.status).toBe(200);
    const mineList = await mineListRes.json();
    expect(mineList.requests).toHaveLength(4);
  });

  it('validates, resizes, replaces cleanly, and removes profile pictures without altering verification badges', async () => {
    const beforeProfile = localStore.getProfile('user-amina');
    const beforeBadges = {
      phoneVerified: beforeProfile?.phoneVerified,
      emailVerified: beforeProfile?.emailVerified,
      idVerified: beforeProfile?.idVerified,
      businessVerified: beforeProfile?.businessVerified,
      externalVerified: beforeProfile?.externalVerified,
    };

    // Unauthenticated rejected
    const fdUnauth = new FormData();
    fdUnauth.append('file', new Blob([new Uint8Array(makePngBuffer(320, 240))], { type: 'image/png' }), 'pic.png');
    const unauthRes = await profileAvatarPost(
      new NextRequest('http://localhost:3000/api/profile/avatar', { method: 'POST', body: fdUnauth })
    );
    expect(unauthRes.status).toBe(401);

    // Invalid binary signature rejected
    const fdFake = new FormData();
    fdFake.append('file', new Blob([new Uint8Array(Buffer.from('MZmalicious'))], { type: 'image/png' }), 'fake.png');
    const fakeRes = await profileAvatarPost(
      new NextRequest('http://localhost:3000/api/profile/avatar', {
        method: 'POST',
        headers: { cookie: authCookie('user-amina') },
        body: fdFake,
      })
    );
    expect(fakeRes.status).toBe(400);

    // Valid oversized image (480x360 PNG) -> resized server-side cleanly to 256x256
    const fdValid1 = new FormData();
    fdValid1.append('file', new Blob([new Uint8Array(makePngBuffer(480, 360))], { type: 'image/png' }), 'amina1.png');
    const up1 = await profileAvatarPost(
      new NextRequest('http://localhost:3000/api/profile/avatar', {
        method: 'POST',
        headers: { cookie: authCookie('user-amina') },
        body: fdValid1,
      })
    );
    expect(up1.status).toBe(200);
    const data1 = await up1.json();
    expect(data1.width).toBe(256);
    expect(data1.height).toBe(256);
    expect(data1.avatarUrl).toMatch(/^\/api\/uploads\/avatar-user-amina-/);
    const file1Path = path.join(UPLOAD_TEST_DIR, path.basename(data1.avatarUrl));
    expect(fs.existsSync(file1Path)).toBe(true);
    const decoded1 = PNG.sync.read(fs.readFileSync(file1Path));
    expect(decoded1.width).toBe(256);
    expect(decoded1.height).toBe(256);

    // Failed replacement (bad file) keeps original avatar on disk & DB
    const fdBadReplace = new FormData();
    fdBadReplace.append('file', new Blob([new Uint8Array(Buffer.from('not-an-image'))], { type: 'image/jpeg' }), 'bad.jpg');
    const badReplaceRes = await profileAvatarPost(
      new NextRequest('http://localhost:3000/api/profile/avatar', {
        method: 'POST',
        headers: { cookie: authCookie('user-amina') },
        body: fdBadReplace,
      })
    );
    expect(badReplaceRes.status).toBe(400);
    expect(fs.existsSync(file1Path)).toBe(true);
    expect(localStore.getProfile('user-amina')?.avatarUrl).toBe(data1.avatarUrl);

    // Successful replacement swaps URL & cleans up old file
    const fdValid2 = new FormData();
    fdValid2.append('file', new Blob([new Uint8Array(makePngBuffer(300, 300))], { type: 'image/png' }), 'amina2.png');
    const up2 = await profileAvatarPost(
      new NextRequest('http://localhost:3000/api/profile/avatar', {
        method: 'POST',
        headers: { cookie: authCookie('user-amina') },
        body: fdValid2,
      })
    );
    expect(up2.status).toBe(200);
    const data2 = await up2.json();
    expect(data2.avatarUrl).not.toBe(data1.avatarUrl);
    expect(fs.existsSync(file1Path)).toBe(false);
    expect(fs.existsSync(path.join(UPLOAD_TEST_DIR, path.basename(data2.avatarUrl)))).toBe(true);

    // Seller listing cards carry the updated avatarUrl cleanly
    const sellerListings = localStore.searchListings({ sellerId: 'user-amina' });
    expect(sellerListings.length).toBeGreaterThan(0);
    expect(sellerListings[0].seller.avatarUrl).toBe(data2.avatarUrl);

    // Remove avatar -> clears URL & file, preserves all verification badges
    const delRes = await profileAvatarDelete(
      new NextRequest('http://localhost:3000/api/profile/avatar', {
        method: 'DELETE',
        headers: { cookie: authCookie('user-amina') },
      })
    );
    expect(delRes.status).toBe(200);
    const afterProfile = localStore.getProfile('user-amina');
    expect(afterProfile?.avatarUrl).toBeNull();
    expect({
      phoneVerified: afterProfile?.phoneVerified,
      emailVerified: afterProfile?.emailVerified,
      idVerified: afterProfile?.idVerified,
      businessVerified: afterProfile?.businessVerified,
      externalVerified: afterProfile?.externalVerified,
    }).toEqual(beforeBadges);
  });

  it('enforces consolidated Admin RBAC permissions for USER, MODERATOR and SUPER_ADMIN', async () => {
    addStaff('staff-mod-1', 'mod@marketly.ng', 'MODERATOR');
    addStaff('staff-sa-1', 'super@marketly.ng', 'SUPER_ADMIN');

    // Ordinary user denied admin overview & team panel APIs
    expect(
      (
        await adminOverviewGet(
          new NextRequest('http://localhost:3000/api/admin', { headers: { cookie: authCookie('user-amina') } })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminDirectoryGet(
          new NextRequest('http://localhost:3000/api/admin/administrators', {
            headers: { cookie: authCookie('user-amina') },
          })
        )
      ).status
    ).toBe(403);

    // Moderator can open /api/admin overview (without admins.manage) and cannot open Team & Permissions API
    const modOverview = await adminOverviewGet(
      new NextRequest('http://localhost:3000/api/admin', { headers: { cookie: authCookie('staff-mod-1') } })
    );
    expect(modOverview.status).toBe(200);
    const modBody = await modOverview.json();
    expect(modBody.permissions).not.toContain('admins.manage');
    expect(
      (
        await adminDirectoryGet(
          new NextRequest('http://localhost:3000/api/admin/administrators', {
            headers: { cookie: authCookie('staff-mod-1') },
          })
        )
      ).status
    ).toBe(403);

    // Super Admin gets admins.manage on /api/admin & accesses Team & Permissions directory
    const saOverview = await adminOverviewGet(
      new NextRequest('http://localhost:3000/api/admin', { headers: { cookie: authCookie('staff-sa-1') } })
    );
    expect(saOverview.status).toBe(200);
    expect((await saOverview.json()).permissions).toContain('admins.manage');
    expect(
      (
        await adminDirectoryGet(
          new NextRequest('http://localhost:3000/api/admin/administrators', {
            headers: { cookie: authCookie('staff-sa-1') },
          })
        )
      ).status
    ).toBe(200);
  });

  it('applies migration 008 idempotently in PostgreSQL, preserving old UK requests and enabling UK/USA/China + international coverage', async () => {
    const pg = new PGlite();
    const migrationsDir = path.join(process.cwd(), 'migrations', 'postgres');
    const allSql = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b));

    // Apply 001..007 first and insert legacy UK row + domestic delivery request
    for (const file of allSql.filter((f) => !f.startsWith('008_'))) {
      await pg.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
    await pg.query(
      `insert into public.profiles (id, full_name, email, state, city, role, password_hash)
       values ('u-pg-1', 'Test Buyer', 'buyer.pg@marketly.ng', 'Lagos', 'Ikeja', 'USER', 'hash-test-1')`
    );
    await pg.query(
      `insert into public.abroad_requests (
         id, buyer_id, product_name, item_category, max_budget_ngn, purchase_country, destination_state, destination_city
       ) values ('abr-old-pg', 'u-pg-1', 'Legacy Dyson UK', 'Appliances', 500000, 'United Kingdom', 'Lagos', 'Ikeja')`
    );

    // Run 008 twice to verify idempotency
    const sql008 = fs.readFileSync(path.join(migrationsDir, '008_abroad_logistics_avatars.sql'), 'utf8');
    await pg.exec(sql008);
    await pg.exec(sql008);

    const legacy = await pg.query("select purchase_country, quantity from public.abroad_requests where id = 'abr-old-pg'");
    expect(legacy.rows[0]).toEqual({ purchase_country: 'United Kingdom', quantity: 1 });

    await pg.query(
      `insert into public.abroad_requests (
         id, buyer_id, product_name, item_category, max_budget_ngn, purchase_country, destination_state, destination_city, quantity
       ) values
         ('abr-us-pg', 'u-pg-1', 'US Laptop', 'Laptops', 900000, 'United States', 'Abuja (FCT)', 'Wuse', 2),
         ('abr-cn-pg', 'u-pg-1', 'Shenzhen Solar Panel', 'Power', 600000, 'China', 'Anambra', 'Nnewi', 4)`
    );
    await pg.query(
      `insert into public.delivery_requests (
         id, customer_id, scope, origin_country, pickup_state, pickup_city, pickup_area, exact_pickup_address,
         destination_state, destination_city, destination_area, exact_destination_address, parcel_category
       ) values (
         'del-cn-pg', 'u-pg-1', 'international', 'China', 'China', 'Guangzhou', 'Hub', '14 Trade Rd',
         'Lagos', 'Ikeja', 'Alausa', '7 Awolowo Way', 'Electronics'
       )`
    );

    const check = await pg.query<{ cnt: number }>(
      `select count(*)::int as cnt from public.abroad_requests where purchase_country in ('United Kingdom', 'United States', 'China')`
    );
    expect(check.rows[0].cnt).toBe(3);

    // Production outage regression: populate the exact 10 historical moderation_audit_logs rows
    // (including verification_badge_granted) and verify re-running ALL migrations 001..008 TWICE
    // preserves all 10 records, allows current actions, and still rejects invalid actions.
    const historicalRows: Array<[string, string]> = [
      ['aud-hist-1', 'external_verify'],
      ['aud-hist-2', 'external_verify'],
      ['aud-hist-3', 'security_admin_recovery'],
      ['aud-hist-4', 'suspend_account'],
      ['aud-hist-5', 'unsuspend_account'],
      ['aud-hist-6', 'verification_badge_granted'],
      ['aud-hist-7', 'verification_badge_granted'],
      ['aud-hist-8', 'verification_badge_granted'],
      ['aud-hist-9', 'verification_reviewed'],
      ['aud-hist-10', 'verification_reviewed'],
    ];
    for (const [id, action] of historicalRows) {
      await pg.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, reason)
         values ($1, 'u-pg-1', $2, 'Historical production record')`,
        [id, action]
      );
    }

    // Re-run full initialisation (001..008) TWICE cleanly
    for (let pass = 0; pass < 2; pass++) {
      for (const file of allSql) {
        await pg.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
      }
    }

    const auditCount = await pg.query<{ cnt: number }>(
      'select count(*)::int as cnt from public.moderation_audit_logs'
    );
    expect(auditCount.rows[0].cnt).toBe(10);

    // Confirm current operational actions work
    for (const currentAction of [
      'verification_badge_revoked',
      'job_moderated',
      'logistics_partner_verified',
      'dispute_resolved',
      'payment_reconciled',
      'abroad_moderated',
      'role_changed',
      'settings_updated',
    ]) {
      await pg.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, reason)
         values ($1, 'u-pg-1', $2, 'Current action check')`,
        [`aud-cur-${currentAction}`, currentAction]
      );
    }

    // Confirm CHECK constraint remains enforced for bogus values
    await expect(
      pg.query(
        `insert into public.moderation_audit_logs (id, actor_id, action, reason)
         values ('aud-bad-1', 'u-pg-1', 'disallowed_bogus_action', 'Should fail')`
      )
    ).rejects.toThrow(/moderation_audit_logs_action_check|check constraint/i);

    await pg.close();
  });
});
