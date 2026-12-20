import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { POST as logisticsPartnersPost } from '@/app/api/logistics/partners/route';
import { GET as logisticsRequestDetailGet, POST as logisticsRequestActionPost } from '@/app/api/logistics/requests/[id]/route';
import { GET as logisticsRequestsGet, POST as logisticsRequestsPost } from '@/app/api/logistics/requests/route';
import { GET as shipmentDetailGet, POST as shipmentActionPost } from '@/app/api/logistics/shipments/[id]/route';
import { ManualPartnerCourierAdapter } from '@/lib/logistics';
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

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'marketly-phase3-'));
process.env.MARKETLY_DATA_DIR = TEST_DIR;
process.env.MARKETLY_BACKEND = 'local';
process.env.MARKETLY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

const DB_FILE = path.join(TEST_DIR, 'marketly-db.json');

function mkStaff(id: string, email: string, role: 'VERIFICATION_OFFICER' | 'MODERATOR') {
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

function authHeaders(userId: string) {
  const claims = localStore.issueSessionClaims(userId);
  const token = signSessionToken(userId, claims);
  return {
    'content-type': 'application/json',
    cookie: `marketly_session=${encodeURIComponent(token)}`,
  };
}

describe('Phase 3 — Marketly Logistics Network', () => {
  beforeEach(() => {
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
    localStore.searchListings({});
  });

  afterAll(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it('enforces PENDING onboarding until logistics.verify, strips exact addresses until partner appointment, verifies collection/delivery OTPs, and handles disputes', async () => {
    mkStaff('staff-ver', 'logistics.ver@marketly.ng', 'VERIFICATION_OFFICER');
    mkStaff('staff-mod', 'logistics.mod@marketly.ng', 'MODERATOR');

    // Courier rate adapter estimate works cleanly
    const est = ManualPartnerCourierAdapter.estimateRate({
      pickupState: 'Lagos',
      destinationState: 'Abuja (FCT)',
      weightKg: 3,
      declaredValueNgn: 200000,
      isFragileOrHighValue: true,
      insuranceRequired: true,
    });
    expect(est.baseChargeNgn).toBe(6500);
    expect(est.insuranceFeeNgn).toBeGreaterThan(0);

    // Company 1 & Company 2 register -> PENDING by default
    const reg1 = await logisticsPartnersPost(
      new NextRequest('http://localhost:3000/api/logistics/partners', {
        method: 'POST',
        headers: authHeaders('user-tunde'),
        body: JSON.stringify({
          action: 'register',
          companyName: 'NaijaExpress Dispatch Ltd',
          cacNumber: 'RC-998811',
          registeredAddress: '12 Toyin Street, Ikeja',
          representativeName: 'Tunde Adeyemi',
          insurancePolicy: 'Leadway Transit Cover #221',
          bankName: 'GTBank',
          bankAccountNumber: '0123456789',
          vehicleTypes: ['Vans', 'Bikes'],
          serviceCapabilities: ['SAME_CITY', 'INTERSTATE'],
          customsCapable: false,
          workingHours: '8am-6pm',
          maxWeightKg: 400,
          pricingModel: 'Weight + zone',
          lossDamagePolicy: 'Full insured value on POD claims.',
        }),
      })
    );
    expect(reg1.status).toBe(201);
    const { partner: partner1 } = await reg1.json();
    expect(partner1.status).toBe('PENDING');

    const reg2 = await logisticsPartnersPost(
      new NextRequest('http://localhost:3000/api/logistics/partners', {
        method: 'POST',
        headers: authHeaders('user-funke'),
        body: JSON.stringify({
          action: 'register',
          companyName: 'DeltaSwift Couriers',
          cacNumber: 'RC-775544',
          registeredAddress: '88 Herbert Macaulay Way, Yaba',
          representativeName: 'Funke Balogun',
          insurancePolicy: 'AXA Mansard Policy',
          bankName: 'Zenith Bank',
          bankAccountNumber: '2011223344',
          vehicleTypes: ['Vans'],
          serviceCapabilities: ['SAME_CITY', 'INTERSTATE'],
          customsCapable: false,
          workingHours: '9am-5pm',
          maxWeightKg: 250,
          pricingModel: 'Flat interstate zone rate',
          lossDamagePolicy: 'Insured replacement up to declared value.',
        }),
      })
    );
    const { partner: partner2 } = await reg2.json();

    // Customer creates delivery request with exact secret street addresses
    const reqCreate = await logisticsRequestsPost(
      new NextRequest('http://localhost:3000/api/logistics/requests', {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify({
          referenceType: 'LISTING',
          referenceId: 'lst-1',
          pickupState: 'Lagos',
          pickupCity: 'Ikeja',
          pickupArea: 'Computer Village',
          exactPickupAddress: 'Shop 44 Suite B, Hidden Alley Street, Ikeja',
          destinationState: 'Abuja (FCT)',
          destinationCity: 'Wuse',
          destinationArea: 'Wuse Zone 4',
          exactDestinationAddress: 'Flat 9B Secret Compound, Wuse Zone 4',
          parcelCategory: 'Phones & Electronics',
          weightKg: 2,
          declaredValueNgn: 450000,
          isFragileOrHighValue: true,
          urgency: 'express',
          insuranceRequired: true,
        }),
      })
    );
    expect(reqCreate.status).toBe(201);
    const { request: delivReq } = await reqCreate.json();

    // PENDING partner CANNOT quote (403)
    const pendingQuoteAttempt = await logisticsRequestActionPost(
      new NextRequest(`http://localhost:3000/api/logistics/requests/${delivReq.id}`, {
        method: 'POST',
        headers: authHeaders('user-tunde'),
        body: JSON.stringify({
          action: 'submit_quote',
          partnerId: partner1.id,
          baseChargeNgn: 6000,
          expectedCollection: 'Tomorrow 10am',
          estimatedDelivery: '48 hours',
        }),
      }),
      { params: { id: delivReq.id } }
    );
    expect(pendingQuoteAttempt.status).toBe(403);

    // Moderator CANNOT approve partner (lacks logistics.verify) -> 403
    const modApprove = await logisticsPartnersPost(
      new NextRequest('http://localhost:3000/api/logistics/partners', {
        method: 'POST',
        headers: authHeaders('staff-mod'),
        body: JSON.stringify({
          action: 'verify_decision',
          partnerId: partner1.id,
          decision: 'APPROVED',
          reason: 'Should fail without logistics.verify',
        }),
      })
    );
    expect(modApprove.status).toBe(403);

    // Verification Officer approves both partners
    for (const pid of [partner1.id, partner2.id]) {
      const appr = await logisticsPartnersPost(
        new NextRequest('http://localhost:3000/api/logistics/partners', {
          method: 'POST',
          headers: authHeaders('staff-ver'),
          body: JSON.stringify({
            action: 'verify_decision',
            partnerId: pid,
            decision: 'APPROVED',
            reason: 'CAC & transit insurance verified.',
          }),
        })
      );
      expect(appr.status).toBe(200);
    }

    // Add authorised staff dispatcher to Partner 1 org
    const addMem = await logisticsPartnersPost(
      new NextRequest('http://localhost:3000/api/logistics/partners', {
        method: 'POST',
        headers: authHeaders('user-tunde'),
        body: JSON.stringify({
          action: 'add_member',
          partnerId: partner1.id,
          emailOrUserId: 'user-chinedu',
          memberRole: 'DISPATCHER',
        }),
      })
    );
    expect(addMem.status).toBe(201);

    // Exact street addresses MUST be masked before partner appointment!
    const openForPartnerRes = await logisticsRequestsGet(
      new NextRequest('http://localhost:3000/api/logistics/requests?scope=open', {
        headers: authHeaders('user-chinedu'),
      })
    );
    expect(openForPartnerRes.status).toBe(200);
    const openList = await openForPartnerRes.json();
    expect(openList.requests[0].pickupArea).toBe('Computer Village');
    expect(openList.requests[0].exactPickupAddress).toBeNull();
    expect(openList.requests[0].exactDestinationAddress).toBeNull();

    // Partner 1 (via staff dispatcher Chinedu) and Partner 2 submit quotes
    const q1Res = await logisticsRequestActionPost(
      new NextRequest(`http://localhost:3000/api/logistics/requests/${delivReq.id}`, {
        method: 'POST',
        headers: authHeaders('user-chinedu'),
        body: JSON.stringify({
          action: 'submit_quote',
          partnerId: partner1.id,
          baseChargeNgn: 6500,
          distanceChargeNgn: 3000,
          weightChargeNgn: 900,
          handlingFeeNgn: 1500,
          insuranceFeeNgn: 2000,
          customsEstimateNgn: 0,
          expectedCollection: 'Tomorrow 9am',
          estimatedDelivery: '36 hours',
        }),
      }),
      { params: { id: delivReq.id } }
    );
    expect(q1Res.status).toBe(201);
    const q1Data = await q1Res.json();

    await logisticsRequestActionPost(
      new NextRequest(`http://localhost:3000/api/logistics/requests/${delivReq.id}`, {
        method: 'POST',
        headers: authHeaders('user-funke'),
        body: JSON.stringify({
          action: 'submit_quote',
          partnerId: partner2.id,
          baseChargeNgn: 8000,
          distanceChargeNgn: 4000,
          expectedCollection: 'Tomorrow afternoon',
          estimatedDelivery: '48 hours',
        }),
      }),
      { params: { id: delivReq.id } }
    );

    // Customer accepts Partner 1 quote -> unlocks exact address ONLY for Partner 1, keeps Partner 2 masked!
    const accRes = await logisticsRequestActionPost(
      new NextRequest(`http://localhost:3000/api/logistics/requests/${delivReq.id}`, {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify({
          action: 'accept_quote',
          quoteId: q1Data.quote.id,
        }),
      }),
      { params: { id: delivReq.id } }
    );
    expect(accRes.status).toBe(200);
    const { shipment } = await accRes.json();
    expect(shipment.collectionOtpPreview).toMatch(/^\d{6}$/);
    expect(shipment.deliveryOtpPreview).toMatch(/^\d{6}$/);

    // Appointed partner Chinedu now sees exact addresses; unappointed Partner 2 Funke still gets null!
    const p1Detail = await (
      await logisticsRequestDetailGet(
        new NextRequest(`http://localhost:3000/api/logistics/requests/${delivReq.id}`, {
          headers: authHeaders('user-chinedu'),
        }),
        { params: { id: delivReq.id } }
      )
    ).json();
    expect(p1Detail.request.exactPickupAddress).toBe('Shop 44 Suite B, Hidden Alley Street, Ikeja');
    expect(p1Detail.shipment.collectionOtpPreview).toBeNull(); // Partner NEVER sees OTP preview!

    const p2Detail = await (
      await logisticsRequestDetailGet(
        new NextRequest(`http://localhost:3000/api/logistics/requests/${delivReq.id}`, {
          headers: authHeaders('user-funke'),
        }),
        { params: { id: delivReq.id } }
      )
    ).json();
    expect(p2Detail.request.exactPickupAddress).toBeNull();

    // Partner cannot mark COLLECTED without valid Collection OTP
    const badOtpRes = await shipmentActionPost(
      new NextRequest(`http://localhost:3000/api/logistics/shipments/${shipment.id}`, {
        method: 'POST',
        headers: authHeaders('user-chinedu'),
        body: JSON.stringify({
          action: 'advance_status',
          nextStatus: 'COLLECTED',
          otpCode: '000000',
          custodyLocation: 'Ikeja Hub',
        }),
      }),
      { params: { id: shipment.id } }
    );
    expect(badOtpRes.status).toBe(400);

    // Valid Collection OTP & Delivery OTP succeed cleanly
    const colOk = await shipmentActionPost(
      new NextRequest(`http://localhost:3000/api/logistics/shipments/${shipment.id}`, {
        method: 'POST',
        headers: authHeaders('user-chinedu'),
        body: JSON.stringify({
          action: 'advance_status',
          nextStatus: 'COLLECTED',
          otpCode: shipment.collectionOtpPreview,
          custodyLocation: 'Computer Village Pickup Desk',
          conditionNote: 'Sealed in original box',
        }),
      }),
      { params: { id: shipment.id } }
    );
    expect(colOk.status).toBe(200);

    const delOk = await shipmentActionPost(
      new NextRequest(`http://localhost:3000/api/logistics/shipments/${shipment.id}`, {
        method: 'POST',
        headers: authHeaders('user-chinedu'),
        body: JSON.stringify({
          action: 'advance_status',
          nextStatus: 'DELIVERED',
          otpCode: shipment.deliveryOtpPreview,
          custodyLocation: 'Wuse Zone 4',
          podNote: 'Signed by Amina Bello',
        }),
      }),
      { params: { id: shipment.id } }
    );
    expect(delOk.status).toBe(200);
    expect((await delOk.json()).shipment.recipientConfirmed).toBe(true);

    // Unrelated user cannot view shipment (403)
    const unauthShip = await shipmentDetailGet(
      new NextRequest(`http://localhost:3000/api/logistics/shipments/${shipment.id}`, {
        headers: authHeaders('user-funke'),
      }),
      { params: { id: shipment.id } }
    );
    expect(unauthShip.status).toBe(403);

    // Customer raises dispute -> Moderator with disputes.manage resolves with audit log
    const dispRes = await shipmentActionPost(
      new NextRequest(`http://localhost:3000/api/logistics/shipments/${shipment.id}`, {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: JSON.stringify({
          action: 'raise_dispute',
          reason: 'Outer carton corner crushed',
          claimAmountNgn: 15000,
          details: 'Side bumper of carton arrived dented during transit.',
        }),
      }),
      { params: { id: shipment.id } }
    );
    expect(dispRes.status).toBe(201);
    const { dispute } = await dispRes.json();

    const resDisp = await shipmentActionPost(
      new NextRequest(`http://localhost:3000/api/logistics/shipments/${shipment.id}`, {
        method: 'POST',
        headers: authHeaders('staff-mod'),
        body: JSON.stringify({
          action: 'resolve_dispute',
          disputeId: dispute.id,
          decision: 'RESOLVED',
          resolutionNote: 'Partner agreed to packaging fee refund directly.',
        }),
      }),
      { params: { id: shipment.id } }
    );
    expect(resDisp.status).toBe(200);
    expect((await resDisp.json()).disputes[0].status).toBe('RESOLVED');
  });

  it('applies 004_logistics.sql idempotently on real PostgreSQL', async () => {
    const pg = new PGlite();
    try {
      for (const f of ['001_initial.sql', '002_rbac_and_expansion.sql', '003_jobs_services.sql', '004_logistics.sql']) {
        await pg.exec(fs.readFileSync(path.join(process.cwd(), 'migrations', 'postgres', f), 'utf8'));
      }
      await pg.exec(fs.readFileSync(path.join(process.cwd(), 'migrations', 'postgres', '004_logistics.sql'), 'utf8'));
      const res = await pg.query<{ tbl: string | null }>(
        "select to_regclass('public.shipments')::text as tbl"
      );
      expect(res.rows[0]?.tbl).toBe('shipments');
    } finally {
      await pg.close();
    }
  }, 20000);
});
