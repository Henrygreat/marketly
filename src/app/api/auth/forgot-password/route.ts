import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { handleApiError } from '@/lib/server/http';
import { assertProductionSecurityConfig } from '@/lib/server/production-guard';
import { getStore } from '@/lib/server/repository';

const forgotSchema = z.object({
  emailOrPhone: z.string().min(3, 'Enter your registered email or +234 phone number.'),
});

export async function POST(req: NextRequest) {
  try {
    assertProductionSecurityConfig();
    const body = await req.json();
    const parsed = forgotSchema.parse(body);

    const result = await getStore().requestPasswordReset(parsed.emailOrPhone);
    return NextResponse.json({
      ok: true,
      message:
        'If an account matches that email or +234 number, a 6-digit password reset code has been sent.',
      devHintCode: result.devHintCode,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
