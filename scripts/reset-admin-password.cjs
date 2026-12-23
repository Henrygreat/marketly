#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const LOCK_ID = 92837462;
const COMPROMISED_SEEDED_EMAIL = 'admin@marketly.ng';
const COMPROMISED_PASSWORD_SHA256 = new Set([
  'bec44dcb30f9fc14ab95d81721b72d4f84bd8116e68cac57a738c29e1efa7a31',
]);

function hashScryptPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyScryptPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function describeDatabaseTarget(connectionString) {
  try {
    const parsed = new URL(connectionString);
    const dbName = parsed.pathname.replace(/^\/+/, '') || 'postgres';
    const portPart = parsed.port ? `:${parsed.port}` : '';
    return `${parsed.hostname}${portPart}/${dbName}`;
  } catch {
    return 'configured PostgreSQL database';
  }
}

function isCompromisedPassword(password) {
  const digest = crypto.createHash('sha256').update(password).digest('hex');
  return COMPROMISED_PASSWORD_SHA256.has(digest);
}

const ADMIN_RECOVERY_ROLES = new Set([
  'SUPER_ADMIN',
  'MODERATOR',
  'VERIFICATION_OFFICER',
  'SUPPORT',
  'ADMIN',
]);

function validateResetAdminEnv(env = process.env) {
  const currentEmail = (env.CURRENT_ADMIN_EMAIL || '').trim().toLowerCase();
  if (!currentEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(currentEmail)) {
    throw new Error('CURRENT_ADMIN_EMAIL environment variable must be a valid email address.');
  }

  const rawNewEmail = (env.NEW_ADMIN_EMAIL || '').trim().toLowerCase();
  const newEmail =
    rawNewEmail || (currentEmail !== COMPROMISED_SEEDED_EMAIL ? currentEmail : '');
  if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
    throw new Error('NEW_ADMIN_EMAIL environment variable must be a valid email address.');
  }
  if (newEmail === COMPROMISED_SEEDED_EMAIL) {
    throw new Error(
      'NEW_ADMIN_EMAIL cannot be the compromised admin@marketly.ng address. Supply your genuine administrator email.'
    );
  }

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

  const fullName = (env.NEW_ADMIN_NAME || '').trim() || 'Marketly Administrator';
  const state = (env.NEW_ADMIN_STATE || '').trim() || 'Lagos';
  const city = (env.NEW_ADMIN_CITY || '').trim() || 'Victoria Island';
  const area = (env.NEW_ADMIN_AREA || '').trim() || city;

  return {
    currentEmail,
    newEmail,
    password: rawPassword,
    fullName,
    state,
    city,
    area,
  };
}

function resetAdminInLocalStore(db, input) {
  const now = new Date().toISOString();

  // 1. Locate existing administrator by CURRENT_ADMIN_EMAIL
  const target = db.profiles.find(
    (p) => String(p.email || '').toLowerCase() === input.currentEmail
  );
  if (!target) {
    throw new Error(`No account found for CURRENT_ADMIN_EMAIL (${input.currentEmail}).`);
  }

  // 2. Validate that target holds an administrative role
  if (!ADMIN_RECOVERY_ROLES.has(String(target.role || 'USER'))) {
    throw new Error(
      `Account ${input.currentEmail} does not hold an administrator role; refusing recovery.`
    );
  }

  // 3. Ensure NEW_ADMIN_EMAIL is not already registered on another profile
  const duplicate = db.profiles.find(
    (p) => p.id !== target.id && String(p.email || '').toLowerCase() === input.newEmail
  );
  if (duplicate) {
    throw new Error(`NEW_ADMIN_EMAIL (${input.newEmail}) is already registered.`);
  }

  // 4 & 5. Update email, hashed password, and replace demonstration profile details
  const previousEmail = target.email;
  target.fullName = input.fullName;
  target.email = input.newEmail;
  target.passwordHash = hashScryptPassword(input.password);
  target.phoneE164 = null;
  target.phonePublic = false;
  target.accountType = 'individual';
  target.businessName = null;
  target.businessSlug = null;
  target.businessBio = null;
  target.openingHours = null;
  target.websiteUrl = null;
  target.instagramHandle = null;
  target.state = input.state;
  target.city = input.city;
  target.area = input.area;
  target.avatarUrl = null;
  target.phoneVerified = false;
  target.emailVerified = true;
  target.idVerified = true;
  target.externalVerified = false;
  target.externalVerifiedAt = null;
  target.externalVerificationRef = null;
  target.role = 'SUPER_ADMIN';
  target.isSuspended = false;
  target.suspensionReason = null;
  target.lastActiveAt = now;

  // 6. Invalidate all existing sessions across every account
  for (const profile of db.profiles) {
    profile.tokenVersion = Number(profile.tokenVersion || 1) + 1;
  }
  db.sessionEpoch = crypto.randomUUID();
  db.adminBootstrapCompletedAt = now;
  db.verificationChallenges = (db.verificationChallenges || []).filter(
    (vc) => vc.userId !== target.id
  );

  // 7. Record security audit event
  const auditId = `audit-${crypto.randomUUID().slice(0, 12)}`;
  db.moderationAuditLogs = db.moderationAuditLogs || [];
  db.moderationAuditLogs.unshift({
    id: auditId,
    actorId: target.id,
    action: 'security_admin_recovery',
    targetListingId: null,
    targetUserId: target.id,
    reportId: null,
    reason:
      'Production administrator recovery: replaced compromised account details, rotated password, and invalidated all sessions.',
    metadata: {
      previousEmail,
      newEmail: input.newEmail,
      sessionEpochRotated: true,
    },
    createdAt: now,
  });

  return {
    adminId: target.id,
    previousEmail,
    newEmail: target.email,
    role: 'SUPER_ADMIN',
    sessionsInvalidated: true,
    auditLogId: auditId,
  };
}

async function resetAdminInPostgres(
  pool,
  input,
  options = {}
) {
  const migrationPath =
    options.migrationPath || path.join(process.cwd(), 'migrations', 'postgres', '001_initial.sql');
  const client = await pool.connect();

  try {
    if (fs.existsSync(migrationPath)) {
      const sql = fs.readFileSync(migrationPath, 'utf8');
      await client.query(sql);
    }

    await client.query('BEGIN');
    await client.query('select pg_advisory_xact_lock($1::bigint)', [LOCK_ID]);

    // 1. Locate existing administrator by CURRENT_ADMIN_EMAIL
    const locateRes = await client.query(
      `select id, email, role
       from public.profiles
       where lower(email) = lower($1::text)
       limit 1
       for update`,
      [input.currentEmail]
    );
    if (!locateRes.rowCount || locateRes.rowCount === 0) {
      throw new Error(`No account found for CURRENT_ADMIN_EMAIL (${input.currentEmail}).`);
    }
    const target = locateRes.rows[0];
    const targetId = String(target.id);
    const previousEmail = String(target.email);

    // 2. Validate that the located target holds an administrative role
    const isAdminAccount = ADMIN_RECOVERY_ROLES.has(String(target.role || 'USER'));
    if (!isAdminAccount) {
      throw new Error(
        `Account ${previousEmail} is not an administrator; aborting recovery without modifications.`
      );
    }

    // 3. Verify that NEW_ADMIN_EMAIL is not already registered on any other profile
    const duplicateRes = await client.query(
      `select id
       from public.profiles
       where lower(email) = lower($1::text)
         and id <> $2::text
       limit 1`,
      [input.newEmail, targetId]
    );
    if (duplicateRes.rowCount && duplicateRes.rowCount > 0) {
      throw new Error(`NEW_ADMIN_EMAIL (${input.newEmail}) is already registered.`);
    }

    // 4 & 5. Update admin email, new scrypt password hash, and replace demonstration profile details
    const newPasswordHash = hashScryptPassword(input.password);
    const now = new Date().toISOString();

    const updRes = await client.query(
      `update public.profiles
       set full_name = $1::text,
           email = $2::text,
           password_hash = $3::text,
           phone_e164 = null,
           phone_public = false,
           account_type = 'individual',
           business_name = null,
           business_slug = null,
           business_bio = null,
           opening_hours = null,
           website_url = null,
           instagram_handle = null,
           state = $4::text,
           city = $5::text,
           area = $6::text,
           avatar_url = null,
           phone_verified = false,
           email_verified = true,
           id_verified = true,
           external_verified = false,
           external_verified_at = null,
           external_verification_ref = null,
           role = 'SUPER_ADMIN',
           is_suspended = false,
           suspension_reason = null,
           last_active_at = $7::timestamptz,
           updated_at = $8::timestamptz
       where id = $9::text
       returning id, email, role, is_suspended, password_hash`,
      [
        input.fullName,
        input.newEmail,
        newPasswordHash,
        input.state,
        input.city,
        input.area,
        now,
        now,
        targetId,
      ]
    );
    const updatedRow = updRes.rows[0];
    if (
      updRes.rowCount !== 1 ||
      !updatedRow ||
      String(updatedRow.email).toLowerCase() !== input.newEmail ||
      updatedRow.role !== 'SUPER_ADMIN' ||
      Boolean(updatedRow.is_suspended) ||
      !verifyScryptPassword(input.password, updatedRow.password_hash)
    ) {
      throw new Error('Post-update credential self-verification failed; rolling back.');
    }

    // 6. Invalidate all existing sessions across all profiles and rotate global session_epoch
    const newSessionEpoch = crypto.randomUUID();
    await client.query(
      'update public.profiles set token_version = coalesce(token_version, 1) + 1'
    );
    await client.query(
      `insert into public.system_settings (key, value, updated_at)
       values ($1::text, $2::text, $3::timestamptz)
       on conflict (key) do update
         set value = excluded.value,
             updated_at = excluded.updated_at`,
      ['session_epoch', newSessionEpoch, now]
    );
    await client.query(
      `insert into public.system_settings (key, value, updated_at)
       values ($1::text, $2::text, $3::timestamptz)
       on conflict (key) do update
         set value = excluded.value,
             updated_at = excluded.updated_at`,
      ['admin_bootstrap_completed_at', now, now]
    );
    await client.query(
      'delete from public.verification_challenges where user_id = $1::text',
      [targetId]
    );

    // 7. Record security audit event inside the same transaction
    const auditId = `audit-${crypto.randomUUID().slice(0, 12)}`;
    const auditMetadata = JSON.stringify({
      previousEmail,
      newEmail: input.newEmail,
      sessionEpochRotated: true,
      recoveryMode: 'cli',
    });

    await client.query(
      `insert into public.moderation_audit_logs (
        id, actor_id, action, target_listing_id, target_user_id, report_id, reason, metadata, created_at
      ) values (
        $1::text, $2::text, $3::text, null, $4::text, null, $5::text, $6::jsonb, $7::timestamptz
      )`,
      [
        auditId,
        targetId,
        'security_admin_recovery',
        targetId,
        'Production administrator recovery: replaced compromised account details, rotated password, and invalidated all sessions.',
        auditMetadata,
        now,
      ]
    );

    // Optional hook strictly for verifying atomic transaction rollback on failure during tests
    if (typeof options.beforeCommit === 'function') {
      await options.beforeCommit(client);
    }

    await client.query('COMMIT');

    return {
      adminId: targetId,
      previousEmail,
      newEmail: input.newEmail,
      role: 'SUPER_ADMIN',
      sessionsInvalidated: true,
      auditLogId: auditId,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function promptHiddenPassword(label) {
  const readline = require('node:readline');
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: Boolean(process.stdin.isTTY),
    });
    const origWrite = rl._writeToOutput;
    rl._writeToOutput = function (str) {
      if (str.startsWith(label)) {
        rl.output.write(label);
      } else if (str.includes('\n') || str.includes('\r')) {
        rl.output.write('\n');
      } else {
        rl.output.write('*');
      }
    };
    rl.question(label, (answer) => {
      rl._writeToOutput = origWrite;
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  const wantsPrompt = process.argv.includes('--prompt');
  let effectiveEnv = process.env;
  if (wantsPrompt) {
    const pw1 = await promptHiddenPassword('Enter NEW_ADMIN_PASSWORD (12+ chars): ');
    const pw2 = await promptHiddenPassword('Confirm NEW_ADMIN_PASSWORD: ');
    if (pw1 !== pw2) {
      throw new Error('Password confirmation did not match.');
    }
    effectiveEnv = { ...process.env, NEW_ADMIN_PASSWORD: pw1 };
  }
  const input = validateResetAdminEnv(effectiveEnv);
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
      const safeTarget = describeDatabaseTarget(connectionString);
      console.log(
        `Administrator recovered on PostgreSQL (${safeTarget}): ${result.previousEmail} -> ${result.newEmail} (id: ${result.adminId}, role: ${result.role}).`
      );
      console.log(
        `All existing sessions invalidated cleanly. Security audit event recorded (auditId: ${result.auditLogId}).`
      );
      console.log(
        'Sign in at /account?next=/admin using your recovered email. Unset NEW_ADMIN_PASSWORD if exported.'
      );
    } finally {
      await pool.end();
    }
    return;
  }

  if (process.env.MARKETLY_ALLOW_LOCAL_RESET !== 'true' || process.env.NODE_ENV === 'production') {
    console.error(
      'DATABASE_URL is required to recover the production administrator account.'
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
    `Local admin recovered: ${result.previousEmail} -> ${result.newEmail} (auditId: ${result.auditLogId}).`
  );
}

if (require.main === module) {
  main().catch((err) => {
    const message = err instanceof Error ? err.message : 'Admin recovery failed.';
    console.error(`Recovery failed (transaction rolled back): ${message}`);
    process.exit(1);
  });
}

module.exports = {
  hashScryptPassword,
  validateResetAdminEnv,
  resetAdminInLocalStore,
  resetAdminInPostgres,
};
