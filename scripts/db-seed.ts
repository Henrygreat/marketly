import { seedPostgresDemoExplicit } from '../src/lib/server/postgres-store';

function hasEmergencyProductionOverride(): boolean {
  return (
    process.argv.includes('--i-understand-production-emergency') &&
    process.env.ALLOW_PRODUCTION_DEMO_SEED_EMERGENCY === 'I_ACCEPT_THE_RISK'
  );
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required to seed PostgreSQL.');
    process.exit(1);
  }

  const isProd = process.env.NODE_ENV === 'production';
  const emergencyOverride = isProd && hasEmergencyProductionOverride();

  if (isProd && !emergencyOverride) {
    console.error(
      'REFUSED: db:seed cannot run when NODE_ENV=production. Set NODE_ENV=development or provide --i-understand-production-emergency with ALLOW_PRODUCTION_DEMO_SEED_EMERGENCY=I_ACCEPT_THE_RISK.'
    );
    process.exit(1);
  }

  await seedPostgresDemoExplicit({
    allowProductionEmergency: emergencyOverride,
  });
  console.log(
    'Marketly demonstration listings & non-admin profiles seeded (zero admin accounts created).'
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
