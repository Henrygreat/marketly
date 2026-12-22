import { getMobileConfig } from '@/config/env';
import { createMarketlyClient } from './api';
import { secureTokenStore } from './secureTokenStore';

const cfg = getMobileConfig();

export const marketlyApi = createMarketlyClient({
  baseUrl: cfg.apiBaseUrl,
  appVersion: cfg.appVersion,
  tokenStore: secureTokenStore,
});
