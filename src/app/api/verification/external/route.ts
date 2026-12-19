import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AppError } from '@/lib/server/errors';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const externalVerifySchema = z.object({
  userId: z.string().optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  verified: z.boolean(),
  referenceId: z.string().min(2, 'referenceId is required'),
});

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Webhook / API for the separate external identity verification app.
 * Authenticates via:
 *  - Authorization: Bearer <MARKETLY_VERIFICATION_WEBHOOK_SECRET>
 *  - OR X-Marketly-Signature: sha256=<hmac_hex_of_raw_body>
 */
export async function POST(req: NextRequest) {
  try {
    const secret = process.env.MARKETLY_VERIFICATION_WEBHOOK_SECRET;
    if (!secret) {
      throw new AppError(
        'External verification webhook secret (MARKETLY_VERIFICATION_WEBHOOK_SECRET) is not configured.',
        503
      );
    }

    const rawBody = await req.text();
    const authHeader = req.headers.get('authorization') || '';
    const sigHeader = req.headers.get('x-marketly-signature') || '';

    let authorized = false;
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      authorized = timingSafeMatch(token, secret);
    } else if (sigHeader) {
      const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
      const provided = sigHeader.startsWith('sha256=') ? sigHeader.slice(7) : sigHeader;
      authorized = timingSafeMatch(provided.trim(), expectedHex);
    }

    if (!authorized) {
      throw new AppError('Invalid external verification signature or bearer token.', 401);
    }

    const parsed = externalVerifySchema.parse(JSON.parse(rawBody));
    if (!parsed.userId && !parsed.email && !parsed.phone) {
      throw new AppError('Provide userId, email, or phone to identify the user.', 400);
    }

    const user = await getStore().setExternalVerificationStatus(parsed);
    return NextResponse.json({ ok: true, user });
  } catch (err) {
    return handleApiError(err);
  }
}
