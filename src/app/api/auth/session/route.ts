import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  clearLocalSessionCookie,
  getCurrentUserId,
  setLocalSessionCookie,
} from '@/lib/server/auth';
import { AppError } from '@/lib/server/errors';
import { handleApiError } from '@/lib/server/http';
import { assertProductionSecurityConfig } from '@/lib/server/production-guard';
import { getStore, isPostgresEnabled } from '@/lib/server/repository';
import { isServerSupabaseEnabled, createServerSupabaseClient } from '@/lib/supabase/server';

const loginSchema = z.object({
  mode: z.literal('login'),
  emailOrPhone: z.string().min(3),
  password: z.string().min(1),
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
});

const demoSwitchSchema = z.object({
  mode: z.literal('demo_switch'),
  userId: z.string().min(1),
});

const authActionSchema = z.discriminatedUnion('mode', [
  loginSchema,
  registerSchema,
  demoSwitchSchema,
]);

export async function GET() {
  try {
    assertProductionSecurityConfig();
    const store = getStore();
    const userId = await getCurrentUserId();
    const user = userId ? await store.getProfile(userId) : null;
    const unreadAlerts = user
      ? (await store.getSavedSearchesAndAlerts(user.id)).alerts.filter((a) => !a.isRead).length
      : 0;
    const conversations = user ? await store.listUserConversations(user.id) : [];

    const allowDemoSwitcher =
      !isServerSupabaseEnabled() && process.env.NODE_ENV !== 'production';

    const backend = isServerSupabaseEnabled()
      ? 'supabase'
      : isPostgresEnabled()
        ? 'postgres'
        : 'local-sandbox';

    return NextResponse.json({
      user,
      backend,
      demoAccounts: allowDemoSwitcher ? await store.getDemoDirectory() : [],
      unreadAlerts,
      conversationCount: conversations.length,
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

    if (isServerSupabaseEnabled()) {
      const supabase = createServerSupabaseClient();
      if (!supabase) throw new AppError('Supabase client unavailable.', 500);

      if (parsed.mode === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: parsed.emailOrPhone,
          password: parsed.password,
        });
        if (error || !data.user) throw new AppError(error?.message || 'Sign-in failed.', 401);
        const profile = await store.getProfile(data.user.id);
        return NextResponse.json({
          user: profile ?? { id: data.user.id, email: data.user.email },
        });
      }
      if (parsed.mode === 'register') {
        const { data, error } = await supabase.auth.signUp({
          email: parsed.email,
          password: parsed.password,
          options: {
            data: {
              full_name: parsed.fullName,
              state: parsed.state,
              city: parsed.city,
            },
          },
        });
        if (error || !data.user) throw new AppError(error?.message || 'Registration failed.', 400);
        return NextResponse.json({ user: { id: data.user.id, email: data.user.email } });
      }
      throw new AppError('Demo account switcher is disabled when Supabase Auth is active.', 400);
    }

    if (parsed.mode === 'register') {
      const profile = await store.registerUser(parsed);
      setLocalSessionCookie(profile.id, await store.issueSessionClaims(profile.id));
      return NextResponse.json({ user: profile }, { status: 201 });
    }

    if (parsed.mode === 'login') {
      const profile = await store.loginWithCredentials(parsed.emailOrPhone, parsed.password);
      setLocalSessionCookie(profile.id, await store.issueSessionClaims(profile.id));
      return NextResponse.json({ user: profile });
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
    setLocalSessionCookie(profile.id, await store.issueSessionClaims(profile.id));
    return NextResponse.json({ user: profile });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  try {
    if (isServerSupabaseEnabled()) {
      const supabase = createServerSupabaseClient();
      await supabase?.auth.signOut();
    } else {
      clearLocalSessionCookie();
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
