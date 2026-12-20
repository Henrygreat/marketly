import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GET as getAdminUsersApi } from '@/app/api/admin/users/route';
import { POST as postAdminVerificationApi } from '@/app/api/admin/verification/route';
import { maskEmail, maskPhone } from '@/lib/privacy';
import { hasPermission, PERMISSIONS, ROLE_PERMISSIONS } from '@/lib/rbac';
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

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'marketly-phase1-'));
process.env.MARKETLY_DATA_DIR = TEST_DIR;
process.env.MARKETLY_BACKEND = 'local';
process.env.MARKETLY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

const DB_FILE = path.join(TEST_DIR, 'marketly-db.json');

function mkStaff(id: string, email: string, role: 'SUPPORT' | 'VERIFICATION_OFFICER' | 'MODERATOR' | 'SUPER_ADMIN') {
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
    passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
    tokenVersion: 1,
  });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function authHeaderFor(userId: string) {
  const claims = localStore.issueSessionClaims(userId);
  const token = signSessionToken(userId, claims);
  return { cookie: `marketly_session=${encodeURIComponent(token)}` };
}

describe('Phase 1 — Expanded RBAC, Verification Badges & Masked Admin Users', () => {
  beforeEach(() => {
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
    localStore.searchListings({});
  });

  afterAll(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it('defines all 16 permissions with strict role separation', () => {
    expect(PERMISSIONS).toContain('verification.revoke');
    expect(PERMISSIONS).toContain('jobs.moderate');
    expect(PERMISSIONS).toContain('logistics.verify');
    expect(PERMISSIONS).toContain('disputes.manage');
    expect(PERMISSIONS).toContain('payments.view');
    expect(PERMISSIONS.length).toBe(16);

    expect(ROLE_PERMISSIONS.SUPPORT).toEqual(['users.view']);
    expect(hasPermission('SUPPORT', 'users.suspend')).toBe(false);
    expect(hasPermission('SUPPORT', 'verification.grant')).toBe(false);

    expect(hasPermission('VERIFICATION_OFFICER', 'verification.review')).toBe(true);
    expect(hasPermission('VERIFICATION_OFFICER', 'verification.grant')).toBe(true);
    expect(hasPermission('VERIFICATION_OFFICER', 'verification.revoke')).toBe(true);
    expect(hasPermission('VERIFICATION_OFFICER', 'logistics.verify')).toBe(true);
    expect(hasPermission('VERIFICATION_OFFICER', 'users.suspend')).toBe(false);
    expect(hasPermission('VERIFICATION_OFFICER', 'admins.manage')).toBe(false);

    expect(hasPermission('MODERATOR', 'jobs.moderate')).toBe(true);
    expect(hasPermission('MODERATOR', 'disputes.manage')).toBe(true);
    expect(hasPermission('MODERATOR', 'verification.grant')).toBe(false);
    expect(hasPermission('MODERATOR', 'admins.manage')).toBe(false);

    for (const perm of PERMISSIONS) {
      expect(hasPermission('SUPER_ADMIN', perm)).toBe(true);
    }
  });

  it('masks contacts on GET /api/admin/users, sorts newest first, searches and paginates', async () => {
    mkStaff('staff-support', 'support1@marketly.ng', 'SUPPORT');

    const headers = authHeaderFor('staff-support');
    const req = new NextRequest('http://localhost:3000/api/admin/users?page=1&pageSize=2', {
      headers,
    });
    const res = await getAdminUsersApi(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.items).toHaveLength(2);
    expect(data.total).toBeGreaterThanOrEqual(5);
    expect(data.totalPages).toBeGreaterThanOrEqual(3);

    // Ordered newest first
    expect(new Date(data.items[0].createdAt).getTime()).toBeGreaterThanOrEqual(
      new Date(data.items[1].createdAt).getTime()
    );

    // Raw emails & +234 phones must be masked
    for (const item of data.items) {
      expect(item.email).toContain('***@');
      if (item.phoneE164) {
        expect(item.phoneE164).toContain('***');
      }
    }

    // Search filter works
    const searchReq = new NextRequest('http://localhost:3000/api/admin/users?q=TechHub', {
      headers,
    });
    const searchRes = await getAdminUsersApi(searchReq);
    const searchData = await searchRes.json();
    expect(searchData.items.some((u: { businessName: string | null }) => u.businessName === 'TechHub Ikeja')).toBe(
      true
    );
    expect(maskEmail('chinedu@marketly.ng')).toBe('ch***@marketly.ng');
    expect(maskPhone('+2348012345678')).toBe('+23480***678');

    // Ordinary user rejected 403
    const userRes = await getAdminUsersApi(
      new NextRequest('http://localhost:3000/api/admin/users', {
        headers: authHeaderFor('user-chinedu'),
      })
    );
    expect(userRes.status).toBe(403);
  });

  it('keeps OTP checks separate from manually granted/revoked public badges and enforces Verification Officer perms', async () => {
    mkStaff('staff-ver', 'ver@marketly.ng', 'VERIFICATION_OFFICER');
    mkStaff('staff-mod', 'mod@marketly.ng', 'MODERATOR');
    mkStaff('staff-sup', 'sup@marketly.ng', 'SUPER_ADMIN');

    // Amina passes email OTP: emailVerified changes, NO public badges change
    const ch = await localStore.requestVerificationChallenge('user-amina', 'email');
    const verifiedAmina = localStore.confirmVerificationChallenge(
      'user-amina',
      ch.challengeId,
      ch.devHintCode!
    );
    expect(verifiedAmina.emailVerified).toBe(true);
    expect(verifiedAmina.verifiedSeller).toBe(false);
    expect(verifiedAmina.verifiedProvider).toBe(false);
    expect(verifiedAmina.verifiedLogisticsPartner).toBe(false);
    expect(verifiedAmina.verifiedOverseasAgent).toBe(false);
    expect(verifiedAmina.businessVerified).toBe(false);

    // Moderator blocked from granting badges on HTTP
    const modRes = await postAdminVerificationApi(
      new NextRequest('http://localhost:3000/api/admin/verification', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeaderFor('staff-mod') },
        body: JSON.stringify({
          targetUserId: 'user-amina',
          badgeType: 'verified_provider',
          grant: true,
          reason: 'Moderator should not be allowed to verify',
        }),
      })
    );
    expect(modRes.status).toBe(403);

    // Verification Officer grants verified_provider and verified_overseas_agent
    const grantRes = await postAdminVerificationApi(
      new NextRequest('http://localhost:3000/api/admin/verification', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeaderFor('staff-ver') },
        body: JSON.stringify({
          targetUserId: 'user-amina',
          badgeType: 'verified_provider',
          grant: true,
          reason: 'Trade certificates & references checked',
        }),
      })
    );
    expect(grantRes.status).toBe(200);
    expect((await grantRes.json()).user.verifiedProvider).toBe(true);

    // Verification Officer cannot modify Super Admin
    const higherRes = await postAdminVerificationApi(
      new NextRequest('http://localhost:3000/api/admin/verification', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeaderFor('staff-ver') },
        body: JSON.stringify({
          targetUserId: 'staff-sup',
          badgeType: 'verified_seller',
          grant: true,
          reason: 'Should reject equal/higher role',
        }),
      })
    );
    expect(higherRes.status).toBe(403);

    // Verification Officer revokes badge cleanly
    const revokeRes = await postAdminVerificationApi(
      new NextRequest('http://localhost:3000/api/admin/verification', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeaderFor('staff-ver') },
        body: JSON.stringify({
          targetUserId: 'user-amina',
          badgeType: 'verified_provider',
          grant: false,
          reason: 'Badge expired pending renewal',
        }),
      })
    );
    expect(revokeRes.status).toBe(200);
    expect((await revokeRes.json()).user.verifiedProvider).toBe(false);
  });

  it('applies 002_rbac_and_expansion.sql cleanly on real PostgreSQL preserving existing verified sellers', async () => {
    const pg = new PGlite();
    try {
      const m001 = fs.readFileSync(
        path.join(process.cwd(), 'migrations', 'postgres', '001_initial.sql'),
        'utf8'
      );
      const m002 = fs.readFileSync(
        path.join(process.cwd(), 'migrations', 'postgres', '002_rbac_and_expansion.sql'),
        'utf8'
      );
      await pg.exec(m001);
      await pg.query(
        `insert into public.profiles (
          id, full_name, email, password_hash, external_verified, role
        ) values ($1, $2, $3, $4, true, 'USER')`,
        ['pg-seller-1', 'Existing Seller', 'seller@example.ng', hashPassword(crypto.randomBytes(12).toString('hex'))]
      );
      await pg.exec(m002);
      // Idempotent second execution
      await pg.exec(m002);

      const res = await pg.query<{ verified_seller: boolean; verified_provider: boolean }>(
        'select verified_seller, verified_provider from public.profiles where id = $1',
        ['pg-seller-1']
      );
      expect(res.rows[0]?.verified_seller).toBe(true);
      expect(res.rows[0]?.verified_provider).toBe(false);
    } finally {
      await pg.close();
    }
  }, 20000);
});
