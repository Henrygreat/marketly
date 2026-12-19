import { migratePostgresSchemaExplicit } from '../src/lib/server/postgres-store';

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required to run PostgreSQL migrations.');
    process.exit(1);
  }
  await migratePostgresSchemaExplicit();
  console.log('Marketly PostgreSQL schema migration complete (no demo accounts seeded).');
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
