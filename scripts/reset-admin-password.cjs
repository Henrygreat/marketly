#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const LOCK_ID = 92837462;
const COMPROMISED_SEEDED_EMAIL = 'admin@marketly.ng';
const COMPROMISED_SEEDED_ID = 'user-kemi-admin';
const COMPROMISED_PASSWORD_SHA256 = new Set([
  'bec44dcb30f9fc14ab95d81721b72d4f84bd8116e68cac57a738c29e1efa7a31',
]);

function hashScryptPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function isCompromisedPassword(password) {
  const digest = crypto.createHash('sha256').update(password).digest('hex');
  return COMPROMISED_PASSWORD_SHA256.has(digest);
}

function validateResetAdminEnv(env = process.env) {
  const rawPassword = env.NEW_ADMIN_PASSWORD || '';
  if (!rawPassword) {
    throw new Error('NEW_ADMIN_PASSWORD environment variable is required.');
  }
  if (rawPassword.length < 12 || rawPassword.trim().length < 12) {
    throw new Error('NEW_ADMIN_PASSWORD must be at least 12 characters long.');
  }
  if (isCompromisedPassword(rawPassword)) {
    throw new Error('NEW_ADMIN_PASSWORD must not reuse the compromised demo password.');
  }
  const hasLower = /[a-z]/.test(rawPassword);
  const hasUpper = /[A-Z]/.test(rawPassword);
  const hasDigitOrSymbol = /[0-9]|[^a-zA-Z0-9\s]/.test(rawPassword);
  if (!hasLower || !hasUpper || !hasDigitOrSymbol) {
    throw new Error(
      'NEW_ADMIN_PASSWORD must include uppercase, lowercase, and at least one number or symbol.'
    );
  }

  const rawEmail = (env.NEW_ADMIN_EMAIL || env.ADMIN_EMAIL || '').trim().toLowerCase();
  let email = null;
  if (rawEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      throw new Error('ADMIN_EMAIL / NEW_ADMIN_EMAIL must be a valid email address.');
    }
    if (rawEmail === COMPROMISED_SEEDED_EMAIL) {
      throw new Error(
        'Refusing to keep compromised admin@marketly.ng address as administrator. Provide your genuine ADMIN_EMAIL / NEW_ADMIN_EMAIL.'
      );
    }
    email = rawEmail;
  }

  return {
    email,
    password: rawPassword,
    fullName: (env.ADMIN_NAME || '').trim() || 'Marketly Administrator',
    state: (env.ADMIN_STATE || '').trim() || 'Lagos',
    city: (env.ADMIN_CITY || '').trim() || 'Victoria Island',
  };
}

function resetAdminInLocalStore(db, input) {
  const now = new Date().toISOString();
  let seededAdminRevokedCount = 0;

  for (const profile of db.profiles) {
    const isSeededCompromised =
      profile.id === COMPROMISED_SEEDED_ID ||
      String(profile.email || '').toLowerCase() === COMPROMISED_SEEDED_EMAIL;

    if (isSeededCompromised) {
      profile.isAdmin = false;
      profile.role = 'USER';
      profile.isSuspended = true;
      profile.suspensionReason = 'Compromised seeded administrator access permanently revoked.';
      profile.passwordHash = hashScryptPassword(crypto.randomBytes(32).toString('hex'));
      seededAdminRevokedCount += 1;
    }

    profile.tokenVersion = Number(profile.tokenVersion || 1) + 1;
  }

  let target = input.email
    ? db.profiles.find((p) => String(p.email || '').toLowerCase() === input.email)
    : null;

  if (!target && !input.email) {
    const remainingAdmins = db.profiles.filter(
      (p) => (p.isAdmin || p.role === 'ADMIN') && !p.isSuspended
    );
    if (remainingAdmins.length === 1) {
      target = remainingAdmins[0];
    } else {
      throw new Error(
        'Provide ADMIN_EMAIL / NEW_ADMIN_EMAIL to replace admin@marketly.ng with your genuine administrator account.'
      );
    }
  }

  if (target) {
    target.passwordHash = hashScryptPassword(input.password);
    target.role = 'ADMIN';
    target.isAdmin = true;
    target.isSuspended = false;
    target.suspensionReason = null;
    target.emailVerified = true;
    target.idVerified = true;
    target.tokenVersion = Number(target.tokenVersion || 1) + 1;
    target.lastActiveAt = now;
  } else {
    target = {
      id: `admin-${crypto.randomUUID().slice(0, 8)}`,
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
      externalVerified: false,
      externalVerifiedAt: null,
      externalVerificationRef: null,
      role: 'ADMIN',
      isAdmin: true,
      isSuspended: false,
      suspensionReason: null,
      lastActiveAt: now,
      createdAt: now,
      passwordHash: hashScryptPassword(input.password),
      tokenVersion: 1,
    };
    db.profiles.push(target);
  }

  const newEpoch = crypto.randomUUID();
  db.sessionEpoch = newEpoch;
  db.adminBootstrapCompletedAt = db.adminBootstrapCompletedAt || now;

  return {
    adminId: target.id,
    adminEmail: target.email,
    role: 'ADMIN',
    seededAdminRevokedCount,
    sessionEpochRotated: true,
  };
}

async function resetAdminInPostgres(
  pool,
  input,
  migrationPath = path.join(process.cwd(), 'migrations', 'postgres', '001_initial.sql')
) {
  const client = await pool.connect();
  try {
    if (fs.existsSync(migrationPath)) {
      const sql = fs.readFileSync(migrationPath, 'utf8');
      await client.query(sql);
    }

    await client.query('BEGIN');
    await client.query('select pg_advisory_xact_lock($1)', [LOCK_ID]);

    const scrambledHash = hashScryptPassword(crypto.randomBytes(32).toString('hex'));
    const revokeRes = await client.query(
      `update public.profiles
       set is_admin = false,
           role = 'USER',
           is_suspended = true,
           suspension_reason = 'Compromised seeded administrator access permanently revoked.',
           password_hash = $1,
           token_version = coalesce(token_version, 1) + 1,
           updated_at = now()
       where id = $2 or lower(email) = $3`,
      [scrambledHash, COMPROMISED_SEEDED_ID, COMPROMISED_SEEDED_EMAIL]
    );

    const newPasswordHash = hashScryptPassword(input.password);
    const now = new Date().toISOString();
    let adminId;
    let adminEmail = input.email;

    if (adminEmail) {
      const existing = await client.query(
        'select id, email from public.profiles where lower(email) = lower($1) limit 1',
        [adminEmail]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        adminId = existing.rows[0].id;
        adminEmail = existing.rows[0].email;
        await client.query(
          `update public.profiles
           set password_hash = $1,
               role = 'ADMIN',
               is_admin = true,
               is_suspended = false,
               suspension_reason = null,
               email_verified = true,
               id_verified = true,
               token_version = coalesce(token_version, 1) + 1,
               updated_at = $2
           where id = $3`,
          [newPasswordHash, now, adminId]
        );
      } else {
        adminId = `admin-${crypto.randomUUID().slice(0, 8)}`;
        await client.query(
          `insert into public.profiles (
            id, full_name, email, password_hash, phone_e164, phone_public, account_type,
            state, city, area, phone_verified, email_verified, id_verified, external_verified,
            role, is_admin, is_suspended, token_version, last_active_at, created_at, updated_at
          ) values (
            $1, $2, $3, $4, null, false, 'individual',
            $5, $6, $6, false, true, true, false,
            'ADMIN', true, false, 1, $7, $7, $7
          )`,
          [adminId, input.fullName, adminEmail, newPasswordHash, input.state, input.city, now]
        );
      }
    } else {
      const activeAdmins = await client.query(
        `select id, email from public.profiles
         where (is_admin = true or role = 'ADMIN')
           and is_suspended = false
           and id <> $1
           and lower(email) <> $2`,
        [COMPROMISED_SEEDED_ID, COMPROMISED_SEEDED_EMAIL]
      );
      if (activeAdmins.rowCount !== 1) {
        throw new Error(
          'Provide ADMIN_EMAIL / NEW_ADMIN_EMAIL to replace admin@marketly.ng with your genuine administrator account.'
        );
      }
      adminId = activeAdmins.rows[0].id;
      adminEmail = activeAdmins.rows[0].email;
      await client.query(
        `update public.profiles
         set password_hash = $1,
             token_version = coalesce(token_version, 1) + 1,
             updated_at = $2
         where id = $3`,
        [newPasswordHash, now, adminId]
      );
    }

    // Rotate global session epoch & bump every profile token_version so all existing sessions fail validation immediately
    const newSessionEpoch = crypto.randomUUID();
    await client.query(
      'update public.profiles set token_version = coalesce(token_version, 1) + 1'
    );
    await client.query(
      `insert into public.system_settings (key, value, updated_at)
       values ('session_epoch', $1, $2)
       on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at`,
      [newSessionEpoch, now]
    );
    await client.query(
      `insert into public.system_settings (key, value, updated_at)
       values ('admin_bootstrap_completed_at', $1, $1)
       on conflict (key) do nothing`,
      [now]
    );

    await client.query('COMMIT');

    return {
      adminId,
      adminEmail,
      role: 'ADMIN',
      seededAdminRevokedCount: revokeRes.rowCount || 0,
      sessionEpochRotated: true,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function main() {
  const input = validateResetAdminEnv(process.env);
  const connectionString = process.env.DATABASE_URL;

  if (connectionString && process.env.MARKETLY_BACKEND !== 'local') {
    const useSsl =
      process.env.DATABASE_SSL === 'true' || connectionString.includes('sslmode=require');
    const pool = new Pool({
      connectionString,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
      max: 2,
    });
    try {
      const result = await resetAdminInPostgres(pool, input);
      console.log(
        `Administrator credentials rotated for ${result.adminEmail} (id: ${result.adminId}, role: ${result.role}).`
      );
      console.log(
        `Compromised seeded admin rows revoked: ${result.seededAdminRevokedCount}. All existing sessions invalidated.`
      );
      console.log(
        'Important: Rotate MARKETLY_SESSION_SECRET and MARKETLY_VERIFICATION_WEBHOOK_SECRET if previously exposed, and unset NEW_ADMIN_PASSWORD.'
      );
    } finally {
      await pool.end();
    }
    return;
  }

  if (process.env.MARKETLY_ALLOW_LOCAL_RESET !== 'true' || process.env.NODE_ENV === 'production') {
    console.error(
      'DATABASE_URL is required to reset the production administrator password.'
    );
    process.exit(1);
  }

  const dbFile = path.join(process.cwd(), '.local-data', 'marketly-db.json');
  if (!fs.existsSync(dbFile)) {
    console.error('Local sandbox database file does not exist.');
    process.exit(1);
  }
  const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  const result = resetAdminInLocalStore(db, input);
  const tmp = `${dbFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, dbFile);
  console.log(
    `Local admin rotated for ${result.adminEmail} (seeded revoked: ${result.seededAdminRevokedCount}, sessions invalidated).`
  );
}

if (require.main === module) {
  main().catch((err) => {
    const message = err instanceof Error ? err.message : 'Admin password reset failed.';
    console.error(`Reset failed: ${message}`);
    process.exit(1);
  });
}

module.exports = {
  hashScryptPassword,
  validateResetAdminEnv,
  resetAdminInLocalStore,
  resetAdminInPostgres,
};
