import * as SecureStore from 'expo-secure-store';
import type { TokenStorageAdapter } from './api';

const SESSION_TOKEN_KEY = 'marketly.mobile.session_token';

export const secureTokenStore: TokenStorageAdapter = {
  async getToken() {
    try {
      return await SecureStore.getItemAsync(SESSION_TOKEN_KEY);
    } catch {
      return null;
    }
  },
  async setToken(token: string) {
    await SecureStore.setItemAsync(SESSION_TOKEN_KEY, token, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  },
  async clearToken() {
    try {
      await SecureStore.deleteItemAsync(SESSION_TOKEN_KEY);
    } catch {
      // Ignore cleanup errors when key is absent
    }
  },
};
