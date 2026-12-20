import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { jobsServicesStore } from '@/lib/server/domains/jobs-services';
import { handleApiError } from '@/lib/server/http';

const serviceReviewSchema = z.object({
  contextType: z.enum(['SERVICE', 'JOB']),
  jobId: z.string().optional(),
  serviceId: z.string().optional(),
  targetUserId: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(5).max(1000),
});

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    const body = await req.json();
    const parsed = serviceReviewSchema.parse(body);
    const review = await jobsServicesStore.submitServiceReview(userId, parsed);
    return NextResponse.json({ review }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
