import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { logisticsStore } from '@/lib/server/domains/logistics';
import { handleApiError } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const createRequestSchema = z.object({
  referenceType: z.enum(['LISTING', 'JOB_POST', 'ABROAD_REQUEST', 'STANDALONE']).default('STANDALONE'),
  referenceId: z.string().nullable().optional(),
  pickupState: z.string().min(2),
  pickupCity: z.string().min(2),
  pickupArea: z.string().trim().min(2).max(120),
  exactPickupAddress: z.string().trim().min(5).max(300),
  destinationState: z.string().min(2),
  destinationCity: z.string().min(2),
  destinationArea: z.string().trim().min(2).max(120),
  exactDestinationAddress: z.string().trim().min(5).max(300),
  parcelCategory: z.string().trim().min(2).max(100),
  weightKg: z.number().positive(),
  dimensionsCm: z.string().trim().max(80).optional(),
  declaredValueNgn: z.number().nonnegative(),
  isFragileOrHighValue: z.boolean().default(false),
  preferredCollectionDate: z.string().nullable().optional(),
  urgency: z.enum(['same_day', 'scheduled', 'standard', 'express']).default('standard'),
  insuranceRequired: z.boolean().default(false),
  photos: z.array(z.string()).max(6).optional(),
  specialInstructions: z.string().trim().max(500).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get('scope') === 'open' ? 'open_for_partners' : 'mine';
    const requests = await logisticsStore.listRequests(userId, scope);
    return NextResponse.json({ requests });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = createRequestSchema.parse(body);
    const request = await logisticsStore.createDeliveryRequest(userId, parsed);
    return NextResponse.json({ request }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
