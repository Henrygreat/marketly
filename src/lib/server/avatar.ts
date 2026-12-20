import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { validateUploadedBinary } from '@/lib/safety';
import { AppError } from '@/lib/server/errors';

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const AVATAR_TARGET_SIZE = 256; // 256x256px max output

export function getUploadDir(): string {
  return process.env.UPLOAD_DIR || path.join(process.cwd(), '.local-data', 'uploads');
}

const ALLOWED_AVATAR_MIMES = new Set(['image/jpeg', 'image/png']);

interface RawRgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

function decodeRasterImage(bytes: Buffer, declaredMime: string): RawRgbaImage {
  if (declaredMime === 'image/png') {
    const png = PNG.sync.read(bytes);
    return {
      width: png.width,
      height: png.height,
      data: new Uint8Array(png.data),
    };
  }
  if (declaredMime === 'image/jpeg') {
    const decoded = jpeg.decode(bytes, { useTArray: true, maxResolutionInMP: 25 });
    return {
      width: decoded.width,
      height: decoded.height,
      data: new Uint8Array(decoded.data),
    };
  }
  throw new AppError('Supported avatar formats are JPG and PNG.', 400);
}

/**
 * Center-crops and bilinear-resizes a decoded RGBA image to at most AVATAR_TARGET_SIZE x AVATAR_TARGET_SIZE.
 */
function resizeSquareAvatar(src: RawRgbaImage, maxSize = AVATAR_TARGET_SIZE): PNG {
  if (src.width <= 0 || src.height <= 0 || src.width > 8000 || src.height > 8000) {
    throw new AppError('Invalid image dimensions for profile picture.', 400);
  }
  const side = Math.min(src.width, src.height);
  const offsetX = Math.floor((src.width - side) / 2);
  const offsetY = Math.floor((src.height - side) / 2);
  const targetSize = Math.min(maxSize, side);

  const dst = new PNG({ width: targetSize, height: targetSize });
  const scale = side / targetSize;

  for (let y = 0; y < targetSize; y++) {
    const sy = offsetY + (y + 0.5) * scale - 0.5;
    const y0 = Math.max(offsetY, Math.min(offsetY + side - 1, Math.floor(sy)));
    const y1 = Math.max(offsetY, Math.min(offsetY + side - 1, y0 + 1));
    const fy = sy - Math.floor(sy);

    for (let x = 0; x < targetSize; x++) {
      const sx = offsetX + (x + 0.5) * scale - 0.5;
      const x0 = Math.max(offsetX, Math.min(offsetX + side - 1, Math.floor(sx)));
      const x1 = Math.max(offsetX, Math.min(offsetX + side - 1, x0 + 1));
      const fx = sx - Math.floor(sx);

      const i00 = (y0 * src.width + x0) * 4;
      const i10 = (y0 * src.width + x1) * 4;
      const i01 = (y1 * src.width + x0) * 4;
      const i11 = (y1 * src.width + x1) * 4;

      const outIdx = (y * targetSize + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = src.data[i00 + c] * (1 - fx) + src.data[i10 + c] * fx;
        const bot = src.data[i01 + c] * (1 - fx) + src.data[i11 + c] * fx;
        dst.data[outIdx + c] = Math.round(top * (1 - fy) + bot * fy);
      }
    }
  }

  return dst;
}

export function processAndWriteAvatar(
  userId: string,
  bytes: Buffer,
  declaredMime: string,
  originalName: string
): { filename: string; url: string; width: number; height: number } {
  if (!ALLOWED_AVATAR_MIMES.has(declaredMime)) {
    throw new AppError('Profile pictures must be JPG or PNG images.', 400);
  }
  if (!bytes || bytes.length === 0) {
    throw new AppError('Uploaded avatar image is empty.', 400);
  }
  if (bytes.length > AVATAR_MAX_BYTES) {
    throw new AppError('Profile picture must be 2MB or smaller.', 400);
  }

  validateUploadedBinary(bytes, declaredMime, originalName);

  let decoded: RawRgbaImage;
  try {
    decoded = decodeRasterImage(bytes, declaredMime);
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('Unable to decode image file. Please upload a valid JPG or PNG photo.', 400);
  }

  const resized = resizeSquareAvatar(decoded, AVATAR_TARGET_SIZE);
  const outBuffer = PNG.sync.write(resized, { colorType: 6 });

  const uploadDir = getUploadDir();
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `avatar-${safeUser}-${crypto.randomUUID().slice(0, 8)}.png`;
  fs.writeFileSync(path.join(uploadDir, filename), outBuffer);

  return {
    filename,
    url: `/api/uploads/${filename}`,
    width: resized.width,
    height: resized.height,
  };
}

export function removeOwnedAvatarFile(userId: string, avatarUrl: string | null | undefined): void {
  if (!avatarUrl || !avatarUrl.startsWith('/api/uploads/')) return;
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '');
  const basename = path.basename(avatarUrl);
  const expectedPrefix = `avatar-${safeUser}-`;
  if (!basename.startsWith(expectedPrefix)) return;
  const fullPath = path.join(getUploadDir(), basename);
  try {
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  } catch {
    // Ignore file cleanup failures after DB update succeeds
  }
}
