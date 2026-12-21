import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { validateUploadedBinary } from '@/lib/safety';
import { getCurrentUserId } from '@/lib/server/auth';
import { AppError } from '@/lib/server/errors';
import { handleApiError } from '@/lib/server/http';

const UPLOAD_DIR =
  process.env.UPLOAD_DIR || path.join(process.cwd(), '.local-data', 'uploads');

const ALLOWED_MIME: Record<string, { ext: string; maxBytes: number }> = {
  'image/jpeg': { ext: 'jpg', maxBytes: 5 * 1024 * 1024 },
  'image/png': { ext: 'png', maxBytes: 5 * 1024 * 1024 },
  'image/webp': { ext: 'webp', maxBytes: 5 * 1024 * 1024 },
  'image/svg+xml': { ext: 'svg', maxBytes: 5 * 1024 * 1024 },
  'video/mp4': { ext: 'mp4', maxBytes: 25 * 1024 * 1024 },
  'video/webm': { ext: 'webm', maxBytes: 25 * 1024 * 1024 },
};

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId(req);
    if (!userId) throw new AppError('Sign in required to upload media.', 401);

    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof Blob)) {
      throw new AppError('Missing media file.', 400);
    }
    const spec = ALLOWED_MIME[file.type];
    if (!spec) {
      throw new AppError('Supported formats: JPG, PNG, WebP, SVG, MP4, or WebM.', 400);
    }
    if (file.size > spec.maxBytes) {
      throw new AppError(
        `File exceeds limit (${Math.round(spec.maxBytes / (1024 * 1024))}MB max).`,
        400
      );
    }
    const ext = spec.ext;

    const bytes = Buffer.from(await file.arrayBuffer());
    const originalName = typeof (file as File).name === 'string' ? (file as File).name : `upload.${ext}`;
    validateUploadedBinary(bytes, file.type, originalName);
    const filename = `${userId}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), bytes);

    return NextResponse.json({
      id: `ph-${crypto.randomUUID().slice(0, 8)}`,
      url: `/api/uploads/${filename}`,
      name: originalName,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
