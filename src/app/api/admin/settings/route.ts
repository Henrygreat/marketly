import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const settingsSchema = z.object({
  maxSponsoredSlots: z.number().int().min(0).max(6).optional(),
  requirePhoneForHighRisk: z.boolean().optional(),
  maintenanceBanner: z.string().max(300).optional(),
  reason: z.string().min(5, 'Provide an audit reason for settings changes.').max(500),
});

export async function GET(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const settings = await getStore().getSystemSettings(userId);
    return NextResponse.json({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = settingsSchema.parse(body);
    const settings = await getStore().updateSystemSettings(userId, parsed);
    return NextResponse.json({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}
