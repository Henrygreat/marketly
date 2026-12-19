import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUserId } from '@/lib/server/auth';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

export async function POST(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const userId = await getCurrentUserId();
    const result = await getStore().toggleSavedListing(userId, params.id);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
