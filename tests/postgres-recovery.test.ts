import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GET as adminGet } from '@/app/api/admin/route';
import { POST as authSessionPost } from '@/app/api/auth/session/route';
import { bootstrapAdminPostgres, validateBootstrapEnv } from '@/lib/server/admin-bootstrap';
import { hashPassword, signSessionToken, verifyPassword } from '@/lib/server/auth';
import {
  closePostgresPool,
  migratePostgresSchemaExplicit,
  postgresStore,
} from '@/lib/server/postgres-store';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { resetAdminInPostgres, validateResetAdminEnv } = require('../scripts/reset-admin-password.cjs');

const execFileAsync = promisify(execFile);

if (typeof globalThis.CustomEvent === 'undefined') {
  globalThis.CustomEvent = class CustomEvent<T = unknown> extends Event {
    detail: T;
    constructor(type: string, params?: CustomEventInit<T>) {
      super(type, params);
      this.detail = params?.detail as T;
    }
  } as unknown as typeof CustomEvent;
}

describe('Real PostgreSQL Admin Recovery CLI & Transaction Integration', () => {
  let pgDb: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let connectionString: string;
  let prevDatabaseUrl: string | undefined;
  let prevSessionSecret: string | undefined;
  let prevBackend: string | undefined;

  beforeAll(async () => {
    prevDatabaseUrl = process.env.DATABASE_URL;
    prevSessionSecret = process.env.MARKETLY_SESSION_SECRET;
    prevBackend = process.env.MARKETLY_BACKEND;

    pgDb = new PGlite();
    socketServer = new PGLiteSocketServer({
      db: pgDb,
      host: '127.0.0.1',
      port: 0,
      maxConnections: 10,
    });
    await socketServer.start();
    connectionString = `postgresql://postgres@${socketServer.getServerConn()}/postgres`;

    process.env.DATABASE_URL = connectionString;
    process.env.DATABASE_SSL = 'false';
    process.env.MARKETLY_BACKEND = 'auto';
    process.env.MARKETLY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

    pool = new Pool({ connectionString, max: 4 });
    await migratePostgresSchemaExplicit();
  }, 25_000);

  afterAll(async () => {
    await closePostgresPool().catch(() => {});
    await pool?.end().catch(() => {});
    await socketServer?.stop().catch(() => {});
    await pgDb?.close().catch(() => {});

    if (prevDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDatabaseUrl;
    if (prevSessionSecret === undefined) delete process.env.MARKETLY_SESSION_SECRET;
    else process.env.MARKETLY_SESSION_SECRET = prevSessionSecret;
    if (prevBackend === undefined) delete process.env.MARKETLY_BACKEND;
    else process.env.MARKETLY_BACKEND = prevBackend;
  });

  beforeEach(async () => {
    await pool.query('truncate table public.moderation_audit_logs, public.verification_challenges, public.system_settings, public.profiles cascade');
  });

  it('recovers compromised seeded admin via real CLI against temporary PostgreSQL, replaces demo details, invalidates all sessions, and writes audit event', async () => {
    const legacyPassword = `Legacy-${crypto.randomBytes(10).toString('hex')}`;
    const buyerPassword = `Buyer-${crypto.randomBytes(10).toString('hex')}`;
    const now = new Date().toISOString();

    await pool.query(
      `insert into public.profiles (
        id, full_name, email, password_hash, phone_e164, phone_public, account_type,
        business_name, business_slug, business_bio, state, city, area,
        phone_verified, email_verified, id_verified, external_verified, external_verification_ref,
        role, is_suspended, token_version, last_active_at, created_at, updated_at
      ) values (
        $1::text, $2::text, $3::text, $4::text, $5::text, false, 'business',
        $6::text, $7::text, $8::text, 'Lagos', 'Victoria Island', 'Adeola Odeku',
        true, true, true, true, 'EXT-DEMO-ADMIN',
        'SUPER_ADMIN', false, 1, $9::timestamptz, $10::timestamptz, $11::timestamptz
      )`,
      [
        'user-kemi-admin',
        'Kemi Adeola (Moderator)',
        'admin@marketly.ng',
        hashPassword(legacyPassword),
        '+2348050001122',
        'Marketly Demo Store',
        'marketly-demo-store',
        'Demonstration staff bio',
        now,
        now,
        now,
      ]
    );

    await pool.query(
      `insert into public.profiles (
        id, full_name, email, password_hash, phone_e164, account_type,
        state, city, area, role, is_suspended, token_version, last_active_at, created_at, updated_at
      ) values (
        $1::text, $2::text, $3::text, $4::text, $5::text, 'individual',
        'Lagos', 'Yaba', 'Sabo', 'USER', false, 3, $6::timestamptz, $7::timestamptz, $8::timestamptz
      )`,
      [
        'user-regular-1',
        'Seyi Buyer',
        'seyi.buyer@example.ng',
        hashPassword(buyerPassword),
        '+2348090001234',
        now,
        now,
        now,
      ]
    );

    await pool.query(
      `insert into public.verification_challenges (id, user_id, channel, target, code_hash, expires_at, created_at)
       values ($1::text, $2::text, 'email', $3::text, $4::text, $5::timestamptz, $6::timestamptz)`,
      ['vc-1', 'user-kemi-admin', 'admin@marketly.ng', 'hash123', now, now]
    );

    await pool.query(
      `insert into public.system_settings (key, value, updated_at)
       values ($1::text, $2::text, $3::timestamptz)`,
      ['session_epoch', 'initial-epoch-001', now]
    );

    // Pre-recovery sessions are valid for both admin and regular user
    const priorAdminClaims = await postgresStore.issueSessionClaims('user-kemi-admin');
    const priorBuyerClaims = await postgresStore.issueSessionClaims('user-regular-1');
    expect(signSessionToken('user-kemi-admin', priorAdminClaims)).toBeTruthy();
    expect(
      await postgresStore.validateSessionClaims(
        'user-kemi-admin',
        priorAdminClaims.tokenVersion,
        priorAdminClaims.epoch
      )
    ).toBe(true);
    expect(
      await postgresStore.validateSessionClaims(
        'user-regular-1',
        priorBuyerClaims.tokenVersion,
        priorBuyerClaims.epoch
      )
    ).toBe(true);

    // Execute the ACTUAL production CLI script as a subprocess against the live temporary PostgreSQL server
    const newSecret = `OwnerProd-${crypto.randomBytes(12).toString('hex')}!9`;
    const cliPath = path.join(process.cwd(), 'scripts', 'reset-admin-password.cjs');
    const { stdout, stderr } = await execFileAsync(process.execPath, [cliPath], {
      env: {
        ...process.env,
        DATABASE_URL: connectionString,
        DATABASE_SSL: 'false',
        MARKETLY_BACKEND: 'auto',
        CURRENT_ADMIN_EMAIL: 'admin@marketly.ng',
        NEW_ADMIN_EMAIL: 'owner@marketly.ng',
        NEW_ADMIN_PASSWORD: newSecret,
        NEW_ADMIN_NAME: 'Henry Owner',
        NEW_ADMIN_STATE: 'Lagos',
        NEW_ADMIN_CITY: 'Lekki',
        NEW_ADMIN_AREA: 'Lekki Phase 1',
      },
    });

    expect(stderr).toBe('');
    expect(stdout).toContain('owner@marketly.ng');
    expect(stdout).not.toContain(newSecret);

    // Verify email, password hash, and replacement of demo profile details in PostgreSQL
    const adminRes = await pool.query('select * from public.profiles where id = $1::text', [
      'user-kemi-admin',
    ]);
    expect(adminRes.rowCount).toBe(1);
    const recovered = adminRes.rows[0];
    expect(recovered.email).toBe('owner@marketly.ng');
    expect(recovered.full_name).toBe('Henry Owner');
    expect(recovered.role).toBe('SUPER_ADMIN');
    expect(recovered.account_type).toBe('individual');
    expect(recovered.phone_e164).toBeNull();
    expect(recovered.business_name).toBeNull();
    expect(recovered.business_slug).toBeNull();
    expect(recovered.business_bio).toBeNull();
    expect(recovered.external_verified).toBe(false);
    expect(recovered.external_verification_ref).toBeNull();
    expect(recovered.state).toBe('Lagos');
    expect(recovered.city).toBe('Lekki');
    expect(recovered.area).toBe('Lekki Phase 1');
    expect(recovered.password_hash).not.toBe(newSecret);
    expect(verifyPassword(newSecret, recovered.password_hash)).toBe(true);
    expect(verifyPassword(legacyPassword, recovered.password_hash)).toBe(false);

    // Old admin@marketly.ng login fails; new owner@marketly.ng login succeeds
    await expect(
      postgresStore.loginWithCredentials('admin@marketly.ng', legacyPassword)
    ).rejects.toThrow();
    const loggedInAdmin = await postgresStore.loginWithCredentials('owner@marketly.ng', newSecret);
    expect(loggedInAdmin.role).toBe('SUPER_ADMIN');

    // All existing sessions (both admin and regular users) were invalidated; pending challenges deleted
    expect(
      await postgresStore.validateSessionClaims(
        'user-kemi-admin',
        priorAdminClaims.tokenVersion,
        priorAdminClaims.epoch
      )
    ).toBe(false);
    expect(
      await postgresStore.validateSessionClaims(
        'user-regular-1',
        priorBuyerClaims.tokenVersion,
        priorBuyerClaims.epoch
      )
    ).toBe(false);

    const newClaims = await postgresStore.issueSessionClaims('user-kemi-admin');
    expect(newClaims.epoch).not.toBe('initial-epoch-001');
    expect(
      await postgresStore.validateSessionClaims(
        'user-kemi-admin',
        newClaims.tokenVersion,
        newClaims.epoch
      )
    ).toBe(true);

    const vcRes = await pool.query(
      'select count(*)::int as c from public.verification_challenges where user_id = $1::text',
      ['user-kemi-admin']
    );
    expect(vcRes.rows[0].c).toBe(0);

    // Verify security audit log entry was persisted
    const auditRes = await pool.query(
      "select * from public.moderation_audit_logs where action = 'security_admin_recovery'"
    );
    expect(auditRes.rowCount).toBe(1);
    expect(auditRes.rows[0].actor_id).toBe('user-kemi-admin');
    expect(auditRes.rows[0].target_user_id).toBe('user-kemi-admin');
    expect(auditRes.rows[0].metadata.previousEmail).toBe('admin@marketly.ng');
    expect(auditRes.rows[0].metadata.newEmail).toBe('owner@marketly.ng');
  });

  it('rejects non-admin targets, already-registered new emails, and rolls back completely if any step fails', async () => {
    const now = new Date().toISOString();
    const adminHash = hashPassword(`AdminOld-${crypto.randomBytes(10).toString('hex')}!1`);
    const buyerHash = hashPassword(`BuyerPass-${crypto.randomBytes(10).toString('hex')}!1`);

    await pool.query(
      `insert into public.profiles (
        id, full_name, email, password_hash, role, token_version, created_at, updated_at
      ) values
        ($1::text, $2::text, $3::text, $4::text, 'SUPER_ADMIN', 1, $5::timestamptz, $6::timestamptz),
        ($7::text, $8::text, $9::text, $10::text, 'USER', 2, $11::timestamptz, $12::timestamptz)`,
      [
        'admin-1',
        'Demo Admin',
        'admin@marketly.ng',
        adminHash,
        now,
        now,
        'user-1',
        'Existing User',
        'taken@marketly.ng',
        buyerHash,
        now,
        now,
      ]
    );
    await pool.query(
      "insert into public.system_settings (key, value, updated_at) values ($1::text, $2::text, $3::timestamptz)",
      ['session_epoch', 'stable-epoch', now]
    );

    const replacementSecret = `StrongNew-${crypto.randomBytes(12).toString('hex')}!2`;

    // 1. Fails if target located by CURRENT_ADMIN_EMAIL is not an administrator
    await expect(
      resetAdminInPostgres(
        pool,
        validateResetAdminEnv({
          CURRENT_ADMIN_EMAIL: 'taken@marketly.ng',
          NEW_ADMIN_EMAIL: 'fresh@marketly.ng',
          NEW_ADMIN_PASSWORD: replacementSecret,
        })
      )
    ).rejects.toThrow(/not an administrator/i);

    // 2. Fails if NEW_ADMIN_EMAIL is already registered to another user
    await expect(
      resetAdminInPostgres(
        pool,
        validateResetAdminEnv({
          CURRENT_ADMIN_EMAIL: 'admin@marketly.ng',
          NEW_ADMIN_EMAIL: 'taken@marketly.ng',
          NEW_ADMIN_PASSWORD: replacementSecret,
        })
      )
    ).rejects.toThrow(/already registered/i);

    // 3. Simulated failure at end of transaction rolls back all profile, session_epoch, and audit changes atomically
    await expect(
      resetAdminInPostgres(
        pool,
        validateResetAdminEnv({
          CURRENT_ADMIN_EMAIL: 'admin@marketly.ng',
          NEW_ADMIN_EMAIL: 'owner.valid@marketly.ng',
          NEW_ADMIN_PASSWORD: replacementSecret,
        }),
        {
          beforeCommit: async () => {
            throw new Error('Simulated crash before COMMIT');
          },
        }
      )
    ).rejects.toThrow('Simulated crash before COMMIT');

    // Database state must remain completely untouched after rollbacks
    const adminRow = (
      await pool.query('select email, full_name, password_hash, token_version from public.profiles where id = $1::text', [
        'admin-1',
      ])
    ).rows[0];
    expect(adminRow.email).toBe('admin@marketly.ng');
    expect(adminRow.full_name).toBe('Demo Admin');
    expect(adminRow.password_hash).toBe(adminHash);
    expect(adminRow.token_version).toBe(1);

    const epochRow = (
      await pool.query("select value from public.system_settings where key = 'session_epoch'")
    ).rows[0];
    expect(epochRow.value).toBe('stable-epoch');

    const auditCount = (
      await pool.query('select count(*)::int as c from public.moderation_audit_logs')
    ).rows[0].c;
    expect(auditCount).toBe(0);
  });

  it('executes bootstrapAdminPostgres cleanly with explicit casts and enforces one-time lock on real Postgres', async () => {
    const bootInput = validateBootstrapEnv({
      ADMIN_EMAIL: 'first.prod.admin@marketly.ng',
      ADMIN_PASSWORD: `BootSecret-${crypto.randomBytes(12).toString('hex')}!8`,
      ADMIN_NAME: 'Production Boot Admin',
    });

    const created = await bootstrapAdminPostgres(pool, bootInput);
    expect(created.email).toBe('first.prod.admin@marketly.ng');
    expect(created.role).toBe('SUPER_ADMIN');

    await expect(
      bootstrapAdminPostgres(
        pool,
        validateBootstrapEnv({
          ADMIN_EMAIL: 'second.prod.admin@marketly.ng',
          ADMIN_PASSWORD: `BootSecret2-${crypto.randomBytes(12).toString('hex')}!8`,
        })
      )
    ).rejects.toThrow(/disabled/i);

    expect(fs.existsSync(path.join(process.cwd(), 'scripts', 'reset-admin-password.cjs'))).toBe(
      true
    );
  });

  it('migrates legacy is_admin Boolean schema cleanly to RBAC preserving existing Super Admin without elevating ordinary users, and enforces Postgres RBAC + re-auth', async () => {
    // Build an isolated legacy PostgreSQL database that still uses `is_admin boolean`
    const legacyPg = new PGlite();
    await legacyPg.exec(`
      create table public.profiles (
        id text primary key,
        full_name text not null,
        email text not null unique,
        password_hash text not null,
        phone_e164 text,
        is_admin boolean not null default false,
        is_suspended boolean not null default false,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      insert into public.profiles (id, full_name, email, password_hash, is_admin) values
        ('legacy-super', 'Legacy Owner', 'legacy.owner@marketly.ng', 'dummy', true),
        ('legacy-user', 'Ordinary Seller', 'ordinary@marketly.ng', 'dummy', false);
    `);

    const migrationSql = fs.readFileSync(
      path.join(process.cwd(), 'migrations', 'postgres', '001_initial.sql'),
      'utf8'
    );
    await legacyPg.exec(migrationSql);

    const colCheck = await legacyPg.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_admin'"
    );
    expect(colCheck.rows).toHaveLength(0);

    const rolesRes = await legacyPg.query<{ id: string; role: string }>(
      'select id, role from public.profiles order by id asc'
    );
    expect(rolesRes.rows).toEqual([
      { id: 'legacy-super', role: 'SUPER_ADMIN' },
      { id: 'legacy-user', role: 'USER' },
    ]);
    await legacyPg.close();

    // Test PostgreSQL RBAC re-authentication, role change, self/hierarchy guard, and settings update
    const superPass = `PgSuper-${crypto.randomBytes(12).toString('hex')}!7`;
    const now = new Date().toISOString();
    await pool.query(
      `insert into public.profiles (id, full_name, email, password_hash, role, created_at, updated_at)
       values
         ($1::text, $2::text, $3::text, $4::text, 'SUPER_ADMIN', $5::timestamptz, $6::timestamptz),
         ($7::text, $8::text, $9::text, $10::text, 'USER', $11::timestamptz, $12::timestamptz)`,
      [
        'pg-super-1',
        'PG Super',
        'pg.super@marketly.ng',
        hashPassword(superPass),
        now,
        now,
        'pg-user-1',
        'PG User',
        'pg.user@marketly.ng',
        hashPassword(`User-${crypto.randomBytes(10).toString('hex')}!1`),
        now,
        now,
      ]
    );

    // Requires password re-authentication before role change
    await expect(
      postgresStore.changeUserRole('pg-super-1', {
        targetUserId: 'pg-user-1',
        newRole: 'MODERATOR',
        confirmed: true,
        reason: 'Missing reauth check',
      })
    ).rejects.toThrow(/re-authentication/i);

    await postgresStore.reauthenticateUser('pg-super-1', superPass);
    const updated = await postgresStore.changeUserRole('pg-super-1', {
      targetUserId: 'pg-user-1',
      newRole: 'MODERATOR',
      confirmed: true,
      reason: 'Promote verified moderator in Postgres',
    });
    expect(updated.role).toBe('MODERATOR');

    // Moderator cannot view administrators directory or mutate settings
    await expect(postgresStore.getAdministratorsState('pg-user-1')).rejects.toThrow(/admins\.manage/);
    await expect(
      postgresStore.updateSystemSettings('pg-user-1', {
        maxSponsoredSlots: 5,
        reason: 'Unauthorized moderator setting try',
      })
    ).rejects.toThrow(/settings\.manage/);

    // Super Admin updates settings cleanly
    const cfg = await postgresStore.updateSystemSettings('pg-super-1', {
      maxSponsoredSlots: 4,
      reason: 'Super Admin approved setting update',
    });
    expect(cfg.maxSponsoredSlots).toBe(4);

    // Postgres listing sponsorship preservation + protected promotion + forgot-password flow
    const sellerPass = `Seller-${crypto.randomBytes(8).toString('hex')}!1`;
    const seller = await postgresStore.registerUser({
      fullName: 'PG Seller',
      email: 'pg.seller@marketly.ng',
      password: sellerPass,
      state: 'Lagos',
      city: 'Ikeja',
    });
    const pgListing = await postgresStore.createListing(seller.id, {
      title: 'Samsung S24 Ultra 512GB',
      description: 'Clean Samsung Galaxy S24 Ultra with box in Ikeja.',
      category: 'electronics',
      condition: 'foreign_used',
      priceNgn: 1350000,
      isNegotiable: true,
      state: 'Lagos',
      city: 'Ikeja',
      area: 'Computer Village',
      attributes: {},
      photos: [],
      status: 'active',
    });

    // Moderator promotes via dedicated endpoint method
    const promotedListing = await postgresStore.setListingPromotion('pg-user-1', pgListing.id, {
      isPromoted: true,
      durationDays: 10,
      reason: 'PG billing approved promotion',
    });
    expect(promotedListing.isPromoted).toBe(true);

    // Ordinary seller edits normal fields and preserves existing promotion cleanly
    const sellerEdited = await postgresStore.updateListing(seller.id, pgListing.id, {
      title: 'Samsung S24 Ultra 512GB Updated',
    });
    expect(sellerEdited.isPromoted).toBe(true);
    expect(sellerEdited.promotedUntil).toBe(promotedListing.promotedUntil);

    // Ordinary seller cannot alter promotion via updateListing
    await expect(
      postgresStore.updateListing(seller.id, pgListing.id, { isPromoted: false })
    ).rejects.toThrow(/promotion management permission/i);

    // Ordinary user self-service forgot-password flow on Postgres
    const priorSellerClaims = await postgresStore.issueSessionClaims(seller.id);
    const resetReq = await postgresStore.requestPasswordReset('pg.seller@marketly.ng');
    expect(resetReq.devHintCode).toMatch(/^\d{6}$/);
    const nextSellerPass = `SellerNew-${crypto.randomBytes(8).toString('hex')}!2`;
    await postgresStore.confirmPasswordReset(
      'pg.seller@marketly.ng',
      resetReq.devHintCode!,
      nextSellerPass
    );
    expect(
      await postgresStore.validateSessionClaims(
        seller.id,
        priorSellerClaims.tokenVersion,
        priorSellerClaims.epoch
      )
    ).toBe(false);
    expect((await postgresStore.loginWithCredentials('pg.seller@marketly.ng', nextSellerPass)).id).toBe(
      seller.id
    );
  }, 15_000);

  it('executes npm run admin:bootstrap inside a standalone container layout without tsx or .ts scripts against real PostgreSQL', async () => {
    const tmpApp = fs.mkdtempSync(path.join(os.tmpdir(), 'marketly-container-boot-'));
    try {
      fs.mkdirSync(path.join(tmpApp, 'scripts'), { recursive: true });
      fs.mkdirSync(path.join(tmpApp, 'dist-scripts'), { recursive: true });
      fs.mkdirSync(path.join(tmpApp, 'node_modules'), { recursive: true });

      const rootPkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
      fs.writeFileSync(
        path.join(tmpApp, 'package.json'),
        JSON.stringify({ name: rootPkg.name, version: rootPkg.version, scripts: rootPkg.scripts }, null, 2)
      );
      fs.copyFileSync(
        path.join(process.cwd(), 'scripts', 'bootstrap-admin.cjs'),
        path.join(tmpApp, 'scripts', 'bootstrap-admin.cjs')
      );

      // Link only pg runtime dependencies (deliberately NO tsx or bootstrap-admin.ts)
      const rootNm = path.join(process.cwd(), 'node_modules');
      for (const entry of fs.readdirSync(rootNm)) {
        if (entry === 'pg' || entry.startsWith('pg-') || entry === 'pgpass' || entry === 'postgres-array' || entry === 'postgres-bytea' || entry === 'postgres-date' || entry === 'postgres-interval' || entry === 'split2' || entry === 'xtend') {
          fs.symlinkSync(
            path.join(rootNm, entry),
            path.join(tmpApp, 'node_modules', entry),
            process.platform === 'win32' ? 'junction' : 'dir'
          );
        }
      }

      const esbuildBin = path.join(
        rootNm,
        '.bin',
        process.platform === 'win32' ? 'esbuild.cmd' : 'esbuild'
      );
      await execFileAsync(
        esbuildBin,
        [
          path.join(process.cwd(), 'scripts', 'bootstrap-admin.ts'),
          '--bundle',
          '--platform=node',
          '--format=cjs',
          '--external:pg',
          `--outfile=${path.join(tmpApp, 'dist-scripts', 'bootstrap-admin.cjs')}`,
        ],
        { cwd: process.cwd(), shell: process.platform === 'win32' }
      );

      const adminEmail = 'staging.ops@marketly.ng';
      const adminPass = `StageAdmin-${crypto.randomBytes(8).toString('hex')}!9`;
      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

      const firstRun = await execFileAsync(npmCmd, ['run', 'admin:bootstrap'], {
        cwd: tmpApp,
        shell: process.platform === 'win32',
        env: {
          ...process.env,
          NODE_ENV: 'production',
          DATABASE_URL: connectionString,
          DATABASE_SSL: 'false',
          MARKETLY_BACKEND: 'auto',
          ADMIN_EMAIL: adminEmail,
          ADMIN_PASSWORD: adminPass,
          ADMIN_NAME: 'Staging Operations Admin',
        },
      });
      expect(firstRun.stdout).toContain(`Administrator created in PostgreSQL for ${adminEmail}`);

      const dbUser = await pool.query<{ email: string; role: string; password_hash: string }>(
        'select email, role, password_hash from public.profiles where email = $1',
        [adminEmail]
      );
      expect(dbUser.rows[0]?.role).toBe('SUPER_ADMIN');
      expect(verifyPassword(adminPass, dbUser.rows[0].password_hash)).toBe(true);

      const lockRow = await pool.query<{ value: string }>(
        "select value from public.system_settings where key = 'admin_bootstrap_completed_at'"
      );
      expect(lockRow.rows[0]?.value).toBeTruthy();

      await expect(
        execFileAsync(npmCmd, ['run', 'admin:bootstrap'], {
          cwd: tmpApp,
          shell: process.platform === 'win32',
          env: {
            ...process.env,
            NODE_ENV: 'production',
            DATABASE_URL: connectionString,
            DATABASE_SSL: 'false',
            MARKETLY_BACKEND: 'auto',
            ADMIN_EMAIL: 'second.ops@marketly.ng',
            ADMIN_PASSWORD: adminPass,
          },
        })
      ).rejects.toThrow();
    } finally {
      fs.rmSync(tmpApp, { recursive: true, force: true });
    }
  }, 30_000);

  it('recovers a bootstrapped SUPER_ADMIN with the same email and special characters, signs in via POST /api/auth/session, and loads /api/admin', async () => {
    const adminEmail = 'disp.bootstrap@marketly.ng';
    const initialPw = `BootInit-${crypto.randomBytes(6).toString('hex')}!1`;
    const rotatedPw = `Rot$Pass!#${crypto.randomBytes(6).toString('hex')}9Z`;

    const bootstrapped = await bootstrapAdminPostgres(
      pool,
      validateBootstrapEnv({
        ADMIN_EMAIL: adminEmail,
        ADMIN_PASSWORD: initialPw,
        ADMIN_NAME: 'Bootstrapped Admin',
      })
    );
    expect(bootstrapped.id.startsWith('admin-')).toBe(true);

    // Rotate password in-place keeping the exact same non-compromised email
    const cliPath = path.join(process.cwd(), 'scripts', 'reset-admin-password.cjs');
    const { stdout } = await execFileAsync(process.execPath, [cliPath], {
      env: {
        ...process.env,
        DATABASE_URL: connectionString,
        DATABASE_SSL: 'false',
        MARKETLY_BACKEND: 'auto',
        CURRENT_ADMIN_EMAIL: adminEmail,
        NEW_ADMIN_EMAIL: adminEmail,
        NEW_ADMIN_PASSWORD: rotatedPw,
        NEW_ADMIN_NAME: 'Recovered Same-Email Admin',
      },
    });
    expect(stdout).toContain(`-> ${adminEmail}`);
    expect(stdout).toContain('PostgreSQL (');
    expect(stdout).not.toContain(rotatedPw);
    expect(stdout).not.toContain('postgres@');

    // Old password fails with 401
    const oldLoginRes = await authSessionPost(
      new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'login', emailOrPhone: adminEmail, password: initialPw }),
      })
    );
    expect(oldLoginRes.status).toBe(401);

    // Recovered password succeeds via actual POST /api/auth/session handler and authenticates GET /api/admin
    const newLoginRes = await authSessionPost(
      new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'login',
          emailOrPhone: adminEmail,
          password: rotatedPw,
          issueToken: true,
        }),
      })
    );
    expect(newLoginRes.status).toBe(200);
    const loginBody = await newLoginRes.json();
    expect(loginBody.user.id).toBe(bootstrapped.id);
    expect(loginBody.user.role).toBe('SUPER_ADMIN');
    expect(loginBody.accessToken).toBeTruthy();

    const adminRes = await adminGet(
      new NextRequest('http://localhost:3000/api/admin', {
        headers: { authorization: `Bearer ${loginBody.accessToken}` },
      })
    );
    expect(adminRes.status).toBe(200);
    const adminData = await adminRes.json();
    expect(adminData.actorRole).toBe('SUPER_ADMIN');
  }, 20_000);
});
