import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { hashPassword } from './password';
import { AppError } from './errors';
import type { LocalDatabase, StoredProfile } from './seed-data';

export const ADMIN_BOOTSTRAP_SETTING_KEY = 'admin_bootstrap_completed_at';
const BOOTSTRAP_LOCK_ID = 92837461;

export interface BootstrapAdminInput {
  email: string;
  password: string;
  fullName: string;
  state: string;
  city: string;
}

export interface BootstrapAdminResult {
  id: string;
  email: string;
  fullName: string;
  role: 'SUPER_ADMIN';
  bootstrappedAt: string;
}

const emailSchema = z.string().trim().toLowerCase().email('ADMIN_EMAIL must be a valid email address.');

const COMPROMISED_PASSWORD_SHA256 = new Set([
  // SHA-256 of known leaked repository demo password — never store plaintext literals here
  'bec44dcb30f9fc14ab95d81721b72d4f84bd8116e68cac57a738c29e1efa7a31',
]);

function isCompromisedPassword(password: string): boolean {
  const digest = crypto.createHash('sha256').update(password).digest('hex');
  return COMPROMISED_PASSWORD_SHA256.has(digest);
}

export function validateBootstrapEnv(
  env: Record<string, string | undefined> = process.env
): BootstrapAdminInput {
  const rawEmail = env.ADMIN_EMAIL;
  const rawPassword = env.ADMIN_PASSWORD;

  if (!rawEmail) {
    throw new AppError('ADMIN_EMAIL environment variable is required.', 400);
  }
  const emailParsed = emailSchema.safeParse(rawEmail);
  if (!emailParsed.success) {
    throw new AppError(emailParsed.error.issues[0]?.message || 'Invalid ADMIN_EMAIL.', 400);
  }

  if (!rawPassword) {
    throw new AppError('ADMIN_PASSWORD environment variable is required.', 400);
  }
  if (rawPassword.length < 12) {
    throw new AppError('ADMIN_PASSWORD must be at least 12 characters long.', 400);
  }
  if (rawPassword.trim().length < 12) {
    throw new AppError('ADMIN_PASSWORD must contain at least 12 non-whitespace characters.', 400);
  }
  if (isCompromisedPassword(rawPassword)) {
    throw new AppError('ADMIN_PASSWORD must not reuse a compromised or demo password.', 400);
  }
  if (emailParsed.data === 'admin@marketly.ng') {
    throw new AppError(
      'ADMIN_EMAIL must not reuse the compromised demo admin@marketly.ng address.',
      400
    );
  }

  const fullName = env.ADMIN_NAME?.trim() || 'Marketly Administrator';
  const state = env.ADMIN_STATE?.trim() || 'Lagos';
  const city = env.ADMIN_CITY?.trim() || 'Victoria Island';

  return {
    email: emailParsed.data,
    password: rawPassword,
    fullName,
    state,
    city,
  };
}

export function bootstrapAdminInLocalStore(
  db: LocalDatabase,
  input: BootstrapAdminInput
): BootstrapAdminResult {
  if (db.adminBootstrapCompletedAt) {
    throw new AppError(
      'Admin bootstrap is permanently disabled because an administrator has already been bootstrapped.',
      409
    );
  }

  if (db.profiles.some((p) => p.role !== 'USER')) {
    throw new AppError(
      'Admin bootstrap is disabled because an administrator account already exists.',
      409
    );
  }

  if (db.profiles.some((p) => p.email.toLowerCase() === input.email)) {
    throw new AppError(
      'An account with ADMIN_EMAIL already exists; aborting admin bootstrap.',
      409
    );
  }

  const now = new Date().toISOString();
  const id = `admin-${crypto.randomUUID().slice(0, 8)}`;
  const passwordHash = hashPassword(input.password);

  const adminProfile: StoredProfile = {
    id,
    fullName: input.fullName,
    email: input.email,
    phoneE164: null,
    phonePublic: false,
    accountType: 'individual',
    businessName: null,
    businessSlug: null,
    businessBio: null,
    openingHours: null,
    websiteUrl: null,
    instagramHandle: null,
    state: input.state,
    city: input.city,
    area: input.city,
    avatarUrl: null,
    phoneVerified: false,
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
    role: 'SUPER_ADMIN',
    isSuspended: false,
    suspensionReason: null,
    lastLoginAt: null,
    lastReauthenticatedAt: null,
    mfaEnabled: false,
    lastActiveAt: now,
    createdAt: now,
    passwordHash,
    tokenVersion: 1,
  };

  db.profiles.push(adminProfile);
  db.adminBootstrapCompletedAt = now;

  return {
    id,
    email: adminProfile.email,
    fullName: adminProfile.fullName,
    role: 'SUPER_ADMIN',
    bootstrappedAt: now,
  };
}

export async function bootstrapAdminPostgres(
  pool: Pool,
  input: BootstrapAdminInput,
  migrationPath = path.join(process.cwd(), 'migrations', 'postgres', '001_initial.sql')
): Promise<BootstrapAdminResult> {
  const client = await pool.connect();
  try {
    if (fs.existsSync(migrationPath)) {
      const sql = fs.readFileSync(migrationPath, 'utf8');
      await client.query(sql);
    }

    await client.query('BEGIN');
    await client.query('select pg_advisory_xact_lock($1::bigint)', [BOOTSTRAP_LOCK_ID]);

    const lockRes = await client.query<{ value: string }>(
      'select value from public.system_settings where key = $1::text limit 1',
      [ADMIN_BOOTSTRAP_SETTING_KEY]
    );
    if (lockRes.rowCount && lockRes.rowCount > 0) {
      throw new AppError(
        'Admin bootstrap is permanently disabled because it has already been completed.',
        409
      );
    }

    const adminCountRes = await client.query<{ count: number }>(
      "select count(*)::int as count from public.profiles where role in ('SUPER_ADMIN', 'MODERATOR', 'VERIFICATION_OFFICER', 'SUPPORT')"
    );
    if ((adminCountRes.rows[0]?.count ?? 0) > 0) {
      throw new AppError(
        'Admin bootstrap is disabled because an administrator account already exists.',
        409
      );
    }

    const emailDupRes = await client.query<{ id: string }>(
      'select id from public.profiles where lower(email) = lower($1::text) limit 1',
      [input.email]
    );
    if (emailDupRes.rowCount && emailDupRes.rowCount > 0) {
      throw new AppError(
        'An account with ADMIN_EMAIL already exists; aborting admin bootstrap.',
        409
      );
    }

    const now = new Date().toISOString();
    const id = `admin-${crypto.randomUUID().slice(0, 8)}`;
    const passwordHash = hashPassword(input.password);

    await client.query(
      `insert into public.profiles (
        id, full_name, email, password_hash, phone_e164, phone_public, account_type,
        state, city, area, phone_verified, email_verified, id_verified, external_verified,
        role, is_suspended, token_version, mfa_enabled, last_active_at, created_at, updated_at
      ) values (
        $1::text, $2::text, $3::text, $4::text, null, false, 'individual',
        $5::text, $6::text, $7::text, false, true, true, false,
        'SUPER_ADMIN', false, 1, false, $8::timestamptz, $9::timestamptz, $10::timestamptz
      )`,
      [
        id,
        input.fullName,
        input.email,
        passwordHash,
        input.state,
        input.city,
        input.city,
        now,
        now,
        now,
      ]
    );

    await client.query(
      `insert into public.system_settings (key, value, updated_at)
       values ($1::text, $2::text, $3::timestamptz)
       on conflict (key) do nothing`,
      [ADMIN_BOOTSTRAP_SETTING_KEY, now, now]
    );

    await client.query('COMMIT');

    return {
      id,
      email: input.email,
      fullName: input.fullName,
      role: 'SUPER_ADMIN',
      bootstrappedAt: now,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
