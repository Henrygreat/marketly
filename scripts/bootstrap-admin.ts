import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import {
  bootstrapAdminInLocalStore,
  bootstrapAdminPostgres,
  validateBootstrapEnv,
} from '../src/lib/server/admin-bootstrap';
import { createInitialSeedDatabase, type LocalDatabase } from '../src/lib/server/seed-data';

async function main() {
  const input = validateBootstrapEnv(process.env);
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
      const result = await bootstrapAdminPostgres(pool, input);
      console.log(
        `Administrator created in PostgreSQL for ${result.email} (id: ${result.id}, role: ${result.role}).`
      );
      console.log(
        'One-time admin bootstrap is now permanently disabled. Remove ADMIN_PASSWORD from environment variables.'
      );
    } finally {
      await pool.end();
    }
    return;
  }

  if (process.env.MARKETLY_ALLOW_LOCAL_BOOTSTRAP !== 'true') {
    console.error(
      'DATABASE_URL is required to bootstrap a production administrator. (For local sandbox testing only, set MARKETLY_ALLOW_LOCAL_BOOTSTRAP=true.)'
    );
    process.exit(1);
  }

  const dataDir = path.join(process.cwd(), '.local-data');
  const dbFile = path.join(dataDir, 'marketly-db.json');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const db: LocalDatabase = fs.existsSync(dbFile)
    ? (JSON.parse(fs.readFileSync(dbFile, 'utf8')) as LocalDatabase)
    : {
        ...createInitialSeedDatabase(),
        profiles: [],
        listings: [],
        savedListings: [],
        savedSearches: [],
        alerts: [],
        conversations: [],
        messages: [],
        offers: [],
        sellerReviews: [],
        callbackRequests: [],
        blocks: [],
        reports: [],
        appeals: [],
        moderationAuditLogs: [],
        buyerRequests: [],
        buyerRequestResponses: [],
        rateLimitEvents: [],
      };

  const result = bootstrapAdminInLocalStore(db, input);
  const tempFile = `${dbFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempFile, dbFile);

  console.log(
    `Administrator created in local store for ${result.email} (id: ${result.id}, role: ${result.role}).`
  );
  console.log(
    'One-time admin bootstrap is now permanently disabled. Remove ADMIN_PASSWORD from environment variables.'
  );
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : 'Admin bootstrap failed.';
  console.error(`Admin bootstrap failed: ${message}`);
  process.exit(1);
});
