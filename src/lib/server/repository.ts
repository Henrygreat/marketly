import { localStore } from './store';
import { postgresStore } from './postgres-store';

export function isPostgresEnabled(): boolean {
  if (process.env.MARKETLY_BACKEND === 'local') return false;
  return Boolean(process.env.DATABASE_URL);
}

export function getStore() {
  return isPostgresEnabled() ? postgresStore : localStore;
}
