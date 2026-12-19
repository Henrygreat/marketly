import crypto from 'node:crypto';
import { assertProductionSecurityConfig, isProductionBuildPhase } from './production-guard';

const globalForSecret = globalThis as typeof globalThis & { __marketlyDevSessionSecret?: string };

export function getSessionSecret(): string {
  const configured = process.env.MARKETLY_SESSION_SECRET;
  if (
    configured &&
    configured.length >= 32 &&
    !configured.includes('change-me') &&
    !configured.includes('replace-with') &&
    !configured.includes('do-not-use')
  ) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production' && !isProductionBuildPhase()) {
    assertProductionSecurityConfig();
    throw new Error('MARKETLY_SESSION_SECRET must be set to at least 32 characters in production.');
  }

  if (!globalForSecret.__marketlyDevSessionSecret) {
    globalForSecret.__marketlyDevSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForSecret.__marketlyDevSessionSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashCode(code: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(code).digest('hex');
}
