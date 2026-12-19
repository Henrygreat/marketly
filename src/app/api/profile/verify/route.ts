import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const requestSchema = z.object({
  step: z.literal('request'),
  channel: z.enum(['phone', 'email', 'id']),
  targetOverride: z.string().optional(),
});

const confirmSchema = z.object({
  step: z.literal('confirm'),
  challengeId: z.string().min(1),
  code: z.string().min(4),
});

const verifySchema = z.discriminatedUnion('step', [requestSchema, confirmSchema]);

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = verifySchema.parse(body);
    const store = getStore();

    if (parsed.step === 'request') {
      const challenge = await store.requestVerificationChallenge(
        userId,
        parsed.channel,
        parsed.targetOverride
      );
      return NextResponse.json(challenge);
    }

    const user = await store.confirmVerificationChallenge(userId, parsed.challengeId, parsed.code);
    return NextResponse.json({ user });
  } catch (err) {
    return handleApiError(err);
  }
}
