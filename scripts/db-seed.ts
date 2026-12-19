import { migratePostgresExplicit } from '../src/lib/server/postgres-store';

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required to seed PostgreSQL.');
    process.exit(1);
  }
  await migratePostgresExplicit(true);
  console.log('Marketly PostgreSQL schema + seed data applied.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
