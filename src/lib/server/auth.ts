import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { isServerSupabaseEnabled, createServerSupabaseClient } from '@/lib/supabase/server';
import { getSessionSecret, hashCode, hashPassword, verifyPassword } from './password';
import { getStore } from './repository';

export { hashCode, hashPassword, verifyPassword };

const SESSION_COOKIE_NAME = 'marketly_session';

export interface SessionPayload {
  userId: string;
  exp: number;
  ver?: number;
  epoch?: string | null;
}

export interface SessionClaims {
  tokenVersion?: number;
  epoch?: string | null;
}

export function signSessionToken(
  userId: string,
  claims: SessionClaims = {},
  ttlSeconds = 60 * 60 * 24 * 14
): string {
  const payload: SessionPayload = {
    userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    ver: claims.tokenVersion ?? 1,
    epoch: claims.epoch ?? null,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.userId || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setLocalSessionCookie(userId: string, claims: SessionClaims = {}): void {
  const token = signSessionToken(userId, claims);
  cookies().set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 14,
  });
}

export function clearLocalSessionCookie(): void {
  cookies().delete(SESSION_COOKIE_NAME);
}

function readCookieFromRequest(req: Request | undefined, name: string): string | undefined {
  if (!req) return undefined;
  const withCookies = req as Request & { cookies?: { get: (k: string) => { value?: string } | undefined } };
  if (typeof withCookies.cookies?.get === 'function') {
    const val = withCookies.cookies.get(name)?.value;
    if (val) return val;
  }
  const cookieHeader = req.headers.get('cookie');
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return undefined;
}

export async function getCurrentUserId(req?: Request): Promise<string | null> {
  if (isServerSupabaseEnabled()) {
    const supabase = createServerSupabaseClient();
    if (!supabase) return null;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user?.id ?? null;
  }
  let cookieValue = readCookieFromRequest(req, SESSION_COOKIE_NAME);
  if (!cookieValue) {
    try {
      cookieValue = cookies().get(SESSION_COOKIE_NAME)?.value;
    } catch {
      cookieValue = undefined;
    }
  }
  const verified = verifySessionToken(cookieValue);
  if (!verified) return null;

  const isValidInStore = await getStore().validateSessionClaims(
    verified.userId,
    verified.ver ?? 1,
    verified.epoch ?? null
  );
  return isValidInStore ? verified.userId : null;
}
