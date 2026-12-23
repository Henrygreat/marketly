import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  clearLocalSessionCookie,
  getCurrentUserId,
  setLocalSessionCookie,
  signSessionToken,
} from '@/lib/server/auth';
import { AppError } from '@/lib/server/errors';
import { handleApiError } from '@/lib/server/http';
import { assertProductionSecurityConfig } from '@/lib/server/production-guard';
import { getStore, isPostgresEnabled } from '@/lib/server/repository';

const loginSchema = z.object({
  mode: z.literal('login'),
  emailOrPhone: z.string().min(3),
  password: z.string().min(1),
  issueToken: z.boolean().optional(),
});

const registerSchema = z.object({
  mode: z.literal('register'),
  fullName: z.string().min(2, 'Full name is required'),
  email: z.string().email('Valid email is required'),
  phone: z.string().optional(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  state: z.string().min(2),
  city: z.string().min(2),
  area: z.string().optional(),
  accountType: z.enum(['individual', 'business']).optional(),
  businessName: z.string().optional(),
  businessBio: z.string().optional(),
  openingHours: z.string().optional(),
  issueToken: z.boolean().optional(),
});

const demoSwitchSchema = z.object({
  mode: z.literal('demo_switch'),
  userId: z.string().min(1),
  issueToken: z.boolean().optional(),
});

const authActionSchema = z.discriminatedUnion('mode', [
  loginSchema,
  registerSchema,
  demoSwitchSchema,
]);

export async function GET(req: NextRequest) {
  try {
    assertProductionSecurityConfig();
    const store = getStore();
    const userId = await getCurrentUserId(req);
    const user = userId ? await store.getProfile(userId) : null;
    const unreadAlerts = user
      ? (await store.getSavedSearchesAndAlerts(user.id)).alerts.filter((a) => !a.isRead).length
      : 0;
    const conversations = user ? await store.listUserConversations(user.id) : [];

    const allowDemoSwitcher =
      process.env.NODE_ENV !== 'production' &&
      process.env.MARKETLY_ENABLE_DEMO_ACCOUNTS === 'true';

    const backend = isPostgresEnabled() ? 'postgres' : 'local-sandbox';

    return NextResponse.json({
      user,
      backend,
      demoAccounts: allowDemoSwitcher ? await store.getDemoDirectory() : [],
      unreadAlerts,
      conversationCount: conversations.length,
      apiVersion: '1',
      minSupportedMobileVersion: '1.0.0',
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertProductionSecurityConfig();
    const body = await req.json();
    const parsed = authActionSchema.parse(body);
    const store = getStore();
    const wantsBearerToken =
      parsed.issueToken === true ||
      req.headers.get('x-marketly-client')?.trim().toLowerCase() === 'mobile';

    const buildAuthPayload = async (userId: string, user: Awaited<ReturnType<typeof store.getProfile>>) => {
      const claims = await store.issueSessionClaims(userId);
      setLocalSessionCookie(userId, claims);
      if (!wantsBearerToken) {
        return { user };
      }
      const ttlSeconds = 60 * 60 * 24 * 14;
      const accessToken = signSessionToken(userId, claims, ttlSeconds);
      return {
        user,
        accessToken,
        tokenType: 'Bearer' as const,
        expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
        apiVersion: '1',
      };
    };

    if (parsed.mode === 'register') {
      const profile = await store.registerUser(parsed);
      return NextResponse.json(await buildAuthPayload(profile.id, profile), { status: 201 });
    }

    if (parsed.mode === 'login') {
      const profile = await store.loginWithCredentials(parsed.emailOrPhone, parsed.password);
      return NextResponse.json(await buildAuthPayload(profile.id, profile));
    }

    // demo_switch (strictly disabled in production)
    if (process.env.NODE_ENV === 'production') {
      throw new AppError('Demo account switcher is disabled in production.', 403);
    }
    const profile = await store.getProfile(parsed.userId);
    if (!profile) throw new AppError('Demo account not found.', 404);
    if (profile.isSuspended) {
      throw new AppError(
        `This account is suspended${profile.suspensionReason ? `: ${profile.suspensionReason}` : '.'}`,
        403
      );
    }
    return NextResponse.json(await buildAuthPayload(profile.id, profile));
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  try {
    clearLocalSessionCookie();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
