import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const updateProfileSchema = z.object({
  fullName: z.string().min(2).optional(),
  phone: z.string().optional(),
  phonePublic: z.boolean().optional(),
  state: z.string().min(2).optional(),
  city: z.string().min(2).optional(),
  area: z.string().optional(),
  accountType: z.enum(['individual', 'business']).optional(),
  businessName: z.string().nullable().optional(),
  businessBio: z.string().nullable().optional(),
  openingHours: z.string().nullable().optional(),
  websiteUrl: z.string().nullable().optional(),
  instagramHandle: z.string().nullable().optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = updateProfileSchema.parse(body);
    const updated = await getStore().updateOwnProfile(userId, parsed);
    return NextResponse.json({ user: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
