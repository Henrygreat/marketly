import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AD_PLACEMENT_SLUGS } from '@/lib/advertising';
import { getCurrentUserId } from '@/lib/server/auth';
import { advertisingStore } from '@/lib/server/domains/advertising';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const updatePlacementSchema = z.object({
  slug: z.enum(AD_PLACEMENT_SLUGS),
  isEnabled: z.boolean().optional(),
  maxVisibleAds: z.number().int().min(0).max(20).optional(),
  rotationMode: z.enum(['ROTATE', 'FIXED', 'RECENCY']).optional(),
  frequencyEveryN: z.number().int().min(1).max(50).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get('scope');
    if (scope === 'packages') {
      const requestedStart = searchParams.get('preferredStartAt');
      const data = await advertisingStore.listPackagesAndAvailability(requestedStart);
      return NextResponse.json(data);
    }

    const surfaceParam = searchParams.get('surface') || 'homepage';
    const surface =
      surfaceParam === 'category' ||
      surfaceParam === 'buyer_requests' ||
      surfaceParam === 'abroad'
        ? surfaceParam
        : 'homepage';

    const idsParam = searchParams.get('candidateIds');
    const candidateIds = idsParam
      ? idsParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;

    const data = await advertisingStore.resolvePublicPlacements({
      surface,
      category: searchParams.get('category') || undefined,
      state: searchParams.get('state') || undefined,
      originCountry: searchParams.get('originCountry') || undefined,
      q: searchParams.get('q') || undefined,
      candidateIds,
    });
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = updatePlacementSchema.parse(body);
    const { slug, ...updates } = parsed;
    const placement = await advertisingStore.updatePlacement(userId, slug, updates);
    return NextResponse.json({ placement });
  } catch (err) {
    return handleApiError(err);
  }
}
