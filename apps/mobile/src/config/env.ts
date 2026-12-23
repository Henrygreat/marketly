import Constants from 'expo-constants';
import {
  resolveApiBaseUrl,
  resolveMediaUrl as resolveMediaUrlWithBase,
  type MobileAppEnv,
} from './url';

export { resolveApiBaseUrl, type MobileAppEnv };

export interface MobileRuntimeConfig {
  appEnv: MobileAppEnv;
  apiBaseUrl: string;
  androidPackageId: string;
  appVersion: string;
}

export function getMobileConfig(): MobileRuntimeConfig {
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  const rawEnv =
    (typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_APP_ENV : undefined) ||
    (typeof extra.appEnv === 'string' ? extra.appEnv : 'development');
  const appEnv: MobileAppEnv =
    rawEnv === 'production' ? 'production' : rawEnv === 'staging' ? 'staging' : 'development';

  const rawUrl =
    (typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_API_URL : undefined) ||
    (typeof extra.apiUrl === 'string' ? extra.apiUrl : undefined);

  return {
    appEnv,
    apiBaseUrl: resolveApiBaseUrl(appEnv, rawUrl),
    androidPackageId:
      typeof extra.androidPackageId === 'string' ? extra.androidPackageId : 'com.marketly.nigeria',
    appVersion: typeof extra.appVersion === 'string' ? extra.appVersion : '1.0.0',
  };
}

export function resolveMediaUrl(url: string | null | undefined, apiBaseUrl?: string): string | null {
  return resolveMediaUrlWithBase(url, apiBaseUrl || getMobileConfig().apiBaseUrl);
}
