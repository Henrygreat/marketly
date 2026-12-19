import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { generateGroundedListingAssist } from '@/lib/server/ai-assist';
import { handleApiError } from '@/lib/server/http';
import { AppError } from '@/lib/server/store';

const aiAssistSchema = z.object({
  notes: z.string().default(''),
  photoNames: z.array(z.string()).default([]),
  category: z
    .enum(['phones', 'electronics', 'vehicles', 'property', 'furniture', 'fashion', 'services', 'other', ''])
    .optional(),
  condition: z
    .enum(['brand_new', 'foreign_used', 'nigerian_used', 'refurbished', 'not_applicable', ''])
    .optional(),
  state: z.string().optional(),
  city: z.string().optional(),
  attributes: z.record(z.string()).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    if (!userId) throw new AppError('Sign in to use the listing assistant.', 401);
    const body = await req.json();
    const parsed = aiAssistSchema.parse(body);
    const suggestion = await generateGroundedListingAssist(parsed);
    return NextResponse.json({ suggestion });
  } catch (err) {
    return handleApiError(err);
  }
}
