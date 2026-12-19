export function isProductionBuildPhase(env: Record<string, string | undefined> = process.env): boolean {
  return env.NEXT_PHASE === 'phase-production-build';
}

export function assertProductionSecurityConfig(
  env: Record<string, string | undefined> = process.env
): void {
  if (env.NODE_ENV !== 'production') return;
  if (isProductionBuildPhase(env)) return;

  if (env.SEED_DEMO_DATA === 'true') {
    throw new Error(
      'SECURITY ERROR: SEED_DEMO_DATA=true is forbidden when NODE_ENV=production. Disable demo seeding immediately.'
    );
  }

  if (env.MARKETLY_ENABLE_DEMO_ACCOUNTS === 'true') {
    throw new Error(
      'SECURITY ERROR: MARKETLY_ENABLE_DEMO_ACCOUNTS=true is forbidden when NODE_ENV=production.'
    );
  }

  const secret = env.MARKETLY_SESSION_SECRET || '';
  if (
    secret.length < 32 ||
    secret.includes('change-me') ||
    secret.includes('replace-with') ||
    secret.includes('do-not-use')
  ) {
    throw new Error(
      'SECURITY ERROR: MARKETLY_SESSION_SECRET must be configured with at least 32 random characters in production.'
    );
  }
}
