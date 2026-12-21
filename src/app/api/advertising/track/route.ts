import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { advertisingStore } from '@/lib/server/domains/advertising';
import { handleApiError } from '@/lib/server/http';

const trackSchema = z.object({
  eventKind: z.enum([
    'CAMPAIGN_IMPRESSION',
    'CAMPAIGN_CLICK',
    'CAMPAIGN_VIDEO_PLAY',
    'BOOST_IMPRESSION',
    'BOOST_OPEN',
    'BOOST_ENQUIRY',
    'SHARE_TAP',
    'SHARED_VISIT',
  ]),
  entityType: z.string().min(2).max(40),
  entityId: z.string().min(1).max(120),
  placementSlug: z.string().max(64).optional(),
  channel: z.string().max(48).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = trackSchema.parse(body);
    const res = await advertisingStore.trackEvent({
      ...parsed,
      actorId: userId,
    });
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
