import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { handleApiError } from '@/lib/server/http';
import { assertProductionSecurityConfig } from '@/lib/server/production-guard';
import { getStore } from '@/lib/server/repository';

const resetSchema = z.object({
  emailOrPhone: z.string().min(3, 'Enter your email or +234 phone number.'),
  code: z.string().min(4, 'Enter the 6-digit reset code.'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
});

export async function POST(req: NextRequest) {
  try {
    assertProductionSecurityConfig();
    const body = await req.json();
    const parsed = resetSchema.parse(body);
    await getStore().confirmPasswordReset(parsed.emailOrPhone, parsed.code, parsed.newPassword);
    return NextResponse.json({
      ok: true,
      message: 'Your password has been reset. You can now sign in with your new password.',
    });
  } catch (err) {
    return handleApiError(err);
  }
}
