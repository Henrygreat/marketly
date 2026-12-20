import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUserId } from '@/lib/server/auth';
import {
  AVATAR_MAX_BYTES,
  processAndWriteAvatar,
  removeOwnedAvatarFile,
} from '@/lib/server/avatar';
import { AppError } from '@/lib/server/errors';
import { handleApiError } from '@/lib/server/http';
import { getStore } from '@/lib/server/repository';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    if (!userId) {
      throw new AppError('Sign in required to update your profile picture.', 401);
    }

    const store = getStore();
    const existing = await store.getProfile(userId);
    if (!existing) {
      throw new AppError('Account not found.', 404);
    }
    const previousAvatarUrl = existing.avatarUrl;

    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof Blob)) {
      throw new AppError('Missing image file.', 400);
    }
    if (file.size > AVATAR_MAX_BYTES) {
      throw new AppError('Profile picture must be 2MB or smaller.', 400);
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const originalName = typeof (file as File).name === 'string' ? (file as File).name : 'avatar.png';
    const written = processAndWriteAvatar(userId, bytes, file.type, originalName);

    let updated;
    try {
      updated = await store.updateOwnAvatar(userId, written.url);
    } catch (err) {
      // Keep the existing saved photo intact if DB update fails
      removeOwnedAvatarFile(userId, written.url);
      throw err;
    }

    if (previousAvatarUrl && previousAvatarUrl !== written.url) {
      removeOwnedAvatarFile(userId, previousAvatarUrl);
    }

    return NextResponse.json({
      user: updated,
      avatarUrl: updated.avatarUrl,
      width: written.width,
      height: written.height,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    if (!userId) {
      throw new AppError('Sign in required to remove your profile picture.', 401);
    }

    const store = getStore();
    const existing = await store.getProfile(userId);
    if (!existing) {
      throw new AppError('Account not found.', 404);
    }
    const previousAvatarUrl = existing.avatarUrl;

    const updated = await store.updateOwnAvatar(userId, null);
    if (previousAvatarUrl) {
      removeOwnedAvatarFile(userId, previousAvatarUrl);
    }

    return NextResponse.json({
      user: updated,
      avatarUrl: null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
