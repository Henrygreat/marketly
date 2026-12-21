import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AD_PLACEMENT_SLUGS } from '@/lib/advertising';
import { getCurrentUserId } from '@/lib/server/auth';
import { advertisingStore } from '@/lib/server/domains/advertising';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const campaignSchema = z.object({
  id: z.string().min(1).optional(),
  advertiserName: z.string().trim().min(2).max(120),
  placementSlug: z.enum(AD_PLACEMENT_SLUGS),
  mediaType: z.enum(['IMAGE', 'VIDEO']),
  mediaUrl: z.string().trim().min(1).max(600),
  mobileMediaUrl: z.string().trim().max(600).optional(),
  posterUrl: z.string().trim().max(600).optional(),
  altText: z.string().trim().min(3).max(240),
  headline: z.string().trim().max(160).optional(),
  ctaLabel: z.string().trim().min(2).max(48),
  destinationUrl: z.string().trim().min(1).max(600),
  targetCategory: z.string().trim().max(64).optional(),
  targetState: z.string().trim().max(64).optional(),
  targetOriginCountry: z.string().trim().max(64).optional(),
  status: z.enum(['DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'ENDED']).default('ACTIVE'),
  startsAt: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
});

const statusSchema = z.object({
  campaignId: z.string().min(1),
  status: z.enum(['DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'ENDED']),
});

export async function GET(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const dashboard = await advertisingStore.getAdminDashboard(userId);
    return NextResponse.json({ campaigns: dashboard.campaigns });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = campaignSchema.parse(body);
    const campaign = await advertisingStore.createOrUpdateCampaign(userId, parsed);
    return NextResponse.json({ campaign }, { status: parsed.id ? 200 : 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = statusSchema.parse(body);
    const campaign = await advertisingStore.setCampaignStatus(userId, parsed.campaignId, parsed.status);
    return NextResponse.json({ campaign });
  } catch (err) {
    return handleApiError(err);
  }
}
