import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUserId } from '@/lib/server/auth';
import { AppError } from '@/lib/server/errors';
import { handleApiError } from '@/lib/server/http';
import { createServerSupabaseClient, isServerSupabaseEnabled } from '@/lib/supabase/server';

const UPLOAD_DIR =
  process.env.UPLOAD_DIR || path.join(process.cwd(), '.local-data', 'uploads');

const ALLOWED_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

export async function POST(req: NextRequest) {
  try {
    const userId = await getCurrentUserId();
    if (!userId) throw new AppError('Sign in required to upload photos.', 401);

    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      throw new AppError('Missing image file.', 400);
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new AppError('Photo size must be 5MB or less for fast mobile loading.', 400);
    }
    const ext = ALLOWED_MIME[file.type];
    if (!ext) {
      throw new AppError('Supported formats: JPG, PNG, WebP, or SVG.', 400);
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const filename = `${userId}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

    if (isServerSupabaseEnabled()) {
      const supabase = createServerSupabaseClient();
      if (supabase) {
        const { error } = await supabase.storage
          .from('listing-photos')
          .upload(filename, bytes, { contentType: file.type, upsert: false });
        if (error) throw new AppError(error.message, 500);
        const { data: pub } = supabase.storage.from('listing-photos').getPublicUrl(filename);
        return NextResponse.json({
          id: `ph-${crypto.randomUUID().slice(0, 8)}`,
          url: pub.publicUrl,
          name: file.name,
        });
      }
    }

    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), bytes);

    return NextResponse.json({
      id: `ph-${crypto.randomUUID().slice(0, 8)}`,
      url: `/api/uploads/${filename}`,
      name: file.name,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
