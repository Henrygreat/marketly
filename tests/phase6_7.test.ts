import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { POST as postJobApi } from '@/app/api/jobs/route';
import { POST as postServiceApi } from '@/app/api/services/route';
import { POST as uploadPostApi } from '@/app/api/uploads/route';
import { evaluateProhibitedContent, matchScoreProviderToJob, validateUploadedBinary } from '@/lib/safety';
import { signSessionToken } from '@/lib/server/auth';
import { dispatchPlatformNotification, isSmsAllowedEvent } from '@/lib/server/notifications';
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

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'marketly-phase67-'));
process.env.MARKETLY_DATA_DIR = TEST_DIR;
process.env.MARKETLY_BACKEND = 'local';
process.env.MARKETLY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

const DB_FILE = path.join(TEST_DIR, 'marketly-db.json');

function authHeaders(userId: string) {
  const claims = localStore.issueSessionClaims(userId);
  const token = signSessionToken(userId, claims);
  return {
    cookie: `marketly_session=${encodeURIComponent(token)}`,
  };
}

describe('Phases 6 & 7 — Notifications, Matching, Malware-Aware Uploads & Safety', () => {
  beforeEach(() => {
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
    localStore.searchListings({});
  });

  afterAll(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it('strictly reserves SMS for OTPs & critical security alerts while permitting IN_APP & EMAIL for platform events', async () => {
    expect(isSmsAllowedEvent('LOGIN_VERIFICATION_OTP')).toBe(true);
    expect(isSmsAllowedEvent('COLLECTION_OTP')).toBe(true);
    expect(isSmsAllowedEvent('DELIVERY_OTP')).toBe(true);
    expect(isSmsAllowedEvent('CRITICAL_SECURITY_ALERT')).toBe(true);
    expect(isSmsAllowedEvent('JOB_QUOTE')).toBe(false);
    expect(isSmsAllowedEvent('SAVED_SEARCH_MATCH')).toBe(false);

    await expect(
      dispatchPlatformNotification({
        channel: 'SMS',
        eventType: 'JOB_QUOTE',
        recipientPhone: '+2348012345678',
        title: 'Quote alert',
        body: 'You received a quote',
      })
    ).rejects.toThrow(/SMS policy violation/);

    const okEmail = await dispatchPlatformNotification({
      channel: 'EMAIL',
      eventType: 'JOB_QUOTE',
      recipientEmail: 'amina@example.ng',
      title: 'Quote alert',
      body: 'You received a quote',
    });
    expect(okEmail.dispatched).toBe(true);

    const okOtpSms = await dispatchPlatformNotification({
      channel: 'SMS',
      eventType: 'COLLECTION_OTP',
      recipientPhone: '+2348012345678',
      title: 'Collection OTP',
      body: 'Collection OTP is 123456',
    });
    expect(okOtpSms.dispatched).toBe(true);
  });

  it('scores provider-to-job matching across categories, skills, and Nigerian locations', () => {
    const scoreHigh = matchScoreProviderToJob(
      { categories: ['solar_inverter'], skills: ['MPPT wiring', 'Battery banks'], locationsCovered: ['Ikeja, Lagos'] },
      { category: 'solar_inverter', requiredSkills: ['MPPT wiring', 'Battery banks'], state: 'Lagos', city: 'Ikeja' }
    );
    const scoreZero = matchScoreProviderToJob(
      { categories: ['plumbing'], skills: ['PVC'], locationsCovered: ['Kano'] },
      { category: 'solar_inverter', requiredSkills: ['MPPT wiring'], state: 'Lagos', city: 'Ikeja' }
    );
    expect(scoreHigh).toBeGreaterThanOrEqual(90);
    expect(scoreZero).toBe(0);
  });

  it('blocks malicious binary signatures, active-script SVGs, and prohibited listings/jobs/services', async () => {
    // Reject PE/EXE disguised as JPEG
    expect(() =>
      validateUploadedBinary(Buffer.from('MZfake-exe-payload'), 'image/jpeg', 'photo.jpg')
    ).toThrow(/Executable or script/);

    // Reject SVG XSS payload
    expect(() =>
      validateUploadedBinary(Buffer.from('<svg><script>alert(1)</script></svg>'), 'image/svg+xml', 'bad.svg')
    ).toThrow(/XSS/);

    // Valid PNG magic header passes cleanly
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(() => validateUploadedBinary(validPng, 'image/png', 'good.png')).not.toThrow();

    // HTTP upload endpoint rejects disguised EXE
    const fd = new FormData();
    fd.append('file', new Blob([Buffer.from('MZexe')], { type: 'image/jpeg' }), 'evil.jpg');
    const badUp = await uploadPostApi(
      new NextRequest('http://localhost:3000/api/uploads', {
        method: 'POST',
        headers: authHeaders('user-amina'),
        body: fd,
      })
    );
    expect(badUp.status).toBe(400);

    // Prohibited content rejected on jobs & services APIs
    expect(evaluateProhibitedContent('Counterfeit banknotes for sale').allowed).toBe(false);
    const badJob = await postJobApi(
      new NextRequest('http://localhost:3000/api/jobs', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeaders('user-amina') },
        body: JSON.stringify({
          title: 'Forged passport document setup needed urgently',
          description: 'Looking for fake official document printing.',
          category: 'admin_support',
          state: 'Lagos',
          city: 'Ikeja',
          publish: false,
        }),
      })
    );
    expect(badJob.status).toBe(400);

    const badSrv = await postServiceApi(
      new NextRequest('http://localhost:3000/api/services', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeaders('user-amina') },
        body: JSON.stringify({
          title: 'Stolen iPhone IMEI unlock service fast',
          description: 'Guaranteed iCloud bypass for stolen handsets.',
          category: 'phone_computer_repair',
          pricingType: 'fixed',
          priceNgn: 15000,
          workMode: 'on_site',
          state: 'Lagos',
          city: 'Ikeja',
        }),
      })
    );
    expect(badSrv.status).toBe(400);
  });

  it('applies 007_notifications_safety.sql cleanly on real PostgreSQL', async () => {
    const pg = new PGlite();
    try {
      for (const f of [
        '001_initial.sql',
        '002_rbac_and_expansion.sql',
        '003_jobs_services.sql',
        '004_logistics.sql',
        '005_protected_payments.sql',
        '006_abroad.sql',
        '007_notifications_safety.sql',
      ]) {
        await pg.exec(fs.readFileSync(path.join(process.cwd(), 'migrations', 'postgres', f), 'utf8'));
      }
      await pg.exec(
        fs.readFileSync(path.join(process.cwd(), 'migrations', 'postgres', '007_notifications_safety.sql'), 'utf8')
      );
      const res = await pg.query<{ tbl: string | null }>(
        "select to_regclass('public.fraud_flags')::text as tbl"
      );
      expect(res.rows[0]?.tbl).toBe('fraud_flags');
    } finally {
      await pg.close();
    }
  }, 25000);
});
