export type MobileAppEnv = 'development' | 'staging' | 'production';

const DEFAULT_DEV_API_URL = 'http://10.0.2.2:3000';
const DEFAULT_STAGING_API_URL = 'https://staging.marketly.encif.com';
const DEFAULT_PROD_API_URL = 'https://marketly.encif.com';

export function resolveApiBaseUrl(appEnv: MobileAppEnv, explicitUrl?: string | null): string {
  const raw =
    explicitUrl?.trim() ||
    (appEnv === 'production'
      ? DEFAULT_PROD_API_URL
      : appEnv === 'staging'
        ? DEFAULT_STAGING_API_URL
        : DEFAULT_DEV_API_URL);

  const normalized = raw.replace(/\/+$/, '');
  if (appEnv !== 'development' && !normalized.startsWith('https://')) {
    throw new Error(
      `Security policy: ${appEnv} builds must communicate over HTTPS. Received "${normalized}".`
    );
  }
  return normalized;
}

export function resolveMediaUrl(
  url: string | null | undefined,
  apiBaseUrl: string
): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('file://') || trimmed.startsWith('content://')) {
    return trimmed;
  }
  const base = apiBaseUrl.replace(/\/+$/, '');
  return trimmed.startsWith('/') ? `${base}${trimmed}` : `${base}/${trimmed}`;
}
