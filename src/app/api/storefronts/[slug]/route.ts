import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUserId } from '@/lib/server/auth';
import { AppError } from '@/lib/server/errors';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

export async function GET(
  _req: NextRequest,
  { params }: { params: { slug: string } }
) {
  try {
    const viewerId = await getCurrentUserId();
    const storefront = await getStore().getStorefrontBySlugOrId(params.slug, viewerId);
    if (!storefront) throw new AppError('Storefront not found.', 404);
    return NextResponse.json(storefront);
  } catch (err) {
    return handleApiError(err);
  }
}
