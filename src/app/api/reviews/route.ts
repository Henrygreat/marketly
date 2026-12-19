import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUserId } from '@/lib/server/auth';
import { AppError } from '@/lib/server/errors';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

const submitReviewSchema = z.object({
  conversationId: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().min(5, 'Share a short honest review (at least 5 characters).').max(800),
});

const replyReviewSchema = z.object({
  reviewId: z.string().min(1),
  reply: z.string().min(2).max(600),
});

export async function GET(req: NextRequest) {
  try {
    const sellerId = new URL(req.url).searchParams.get('sellerId');
    if (!sellerId) throw new AppError('sellerId is required.', 400);
    const reviews = await getStore().listSellerReviews(sellerId);
    return NextResponse.json({ reviews });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = submitReviewSchema.parse(body);
    const review = await getStore().submitSellerReview(userId, parsed);
    return NextResponse.json({ review }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    const body = await req.json();
    const parsed = replyReviewSchema.parse(body);
    const review = await getStore().replyToSellerReview(userId, parsed.reviewId, parsed.reply);
    return NextResponse.json({ review });
  } catch (err) {
    return handleApiError(err);
  }
}
