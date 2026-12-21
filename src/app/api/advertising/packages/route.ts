import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AD_PLACEMENT_SLUGS } from '@/lib/advertising';
import { getCurrentUserId } from '@/lib/server/auth';
import { advertisingStore } from '@/lib/server/domains/advertising';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const updatePackageSchema = z.object({
  packageId: z.string().min(1),
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().min(5).max(400).optional(),
  priceNgn: z.number().int().positive().max(10_000_000).optional(),
  durationDays: z.number().int().min(1).max(90).optional(),
  carouselDays: z.number().int().min(0).max(90).optional(),
  eligiblePlacements: z.array(z.enum(AD_PLACEMENT_SLUGS)).min(1).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const requestedStart = new URL(req.url).searchParams.get('preferredStartAt');
    const data = await advertisingStore.listPackagesAndAvailability(requestedStart);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = updatePackageSchema.parse(body);
    const { packageId, ...updates } = parsed;
    const pkg = await advertisingStore.updatePackage(userId, packageId, updates);
    return NextResponse.json({ package: pkg });
  } catch (err) {
    return handleApiError(err);
  }
}
