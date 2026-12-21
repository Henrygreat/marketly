import { AppError } from '@/lib/server/errors';

const PROHIBITED_TERMS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(fake\s*(?:naira|banknotes|currency)|counterfeit\s*(?:banknotes|notes|currency)|washed\s*notes)\b/i,
    reason: 'Counterfeit currency is strictly prohibited on Marketly.',
  },
  {
    pattern: /\b(forged?\s*(?:passport|nin|driver'?s?\s*licen[cs]e|certificate|transcript)|fake\s*(?:waec|degree|cac))\b/i,
    reason: 'Forged identity or official documents are strictly prohibited.',
  },
  {
    pattern: /\b(unregistered\s*firearm|ak-?47|ghost\s*gun|stolen\s*(?:iphone|imei|phone|car)\s*unlock)\b/i,
    reason: 'Prohibited weapons, stolen goods, and illicit unlocking services are forbidden.',
  },
  {
    pattern: /\b(icloud\s*bypass\s*for\s*stolen|carding\s*tutorial|cvv\s*dumps|bank\s*logs\s*for\s*sale)\b/i,
    reason: 'Fraudulent financial tools and cyber-fraud services are prohibited.',
  },
];

export function evaluateProhibitedContent(text: string): { allowed: boolean; reason?: string } {
  for (const rule of PROHIBITED_TERMS) {
    if (rule.pattern.test(text)) {
      return { allowed: false, reason: rule.reason };
    }
  }
  return { allowed: true };
}

export function assertSafeMarketplaceContent(text: string): void {
  const verdict = evaluateProhibitedContent(text);
  if (!verdict.allowed) {
    throw new AppError(`Prohibited content policy: ${verdict.reason}`, 400);
  }
}

export function validateUploadedBinary(
  bytes: Buffer,
  declaredMime: string,
  filename: string
): void {
  if (!bytes || bytes.length === 0) {
    throw new AppError('Uploaded file is empty.', 400);
  }
  if (bytes.length > 5 * 1024 * 1024) {
    throw new AppError('File exceeds 5MB limit.', 400);
  }
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    throw new AppError('Invalid filename.', 400);
  }

  // Block executable binaries / script shebangs regardless of declared MIME
  const head2 = bytes.subarray(0, 2).toString('ascii');
  const head4 = bytes.subarray(0, 4).toString('hex');
  if (head2 === 'MZ' || head4 === '7f454c46' || head2 === '#!') {
    throw new AppError('Executable or script payloads are blocked by security policy.', 400);
  }

  if (declaredMime === 'image/jpeg') {
    if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      throw new AppError('Invalid JPEG file signature.', 400);
    }
    return;
  }

  if (declaredMime === 'image/png') {
    if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
      throw new AppError('Invalid PNG file signature.', 400);
    }
    return;
  }

  if (declaredMime === 'image/webp') {
    if (
      bytes.subarray(0, 4).toString('ascii') !== 'RIFF' ||
      bytes.subarray(8, 12).toString('ascii') !== 'WEBP'
    ) {
      throw new AppError('Invalid WebP file signature.', 400);
    }
    return;
  }

  if (declaredMime === 'image/svg+xml') {
    const svgText = bytes.toString('utf8');
    if (!/<svg[\s>]/i.test(svgText)) {
      throw new AppError('Invalid SVG payload.', 400);
    }
    if (/<script\b|\bon[a-z]+\s*=|javascript:|<foreignObject\b/i.test(svgText)) {
      throw new AppError('Active scripting inside SVG images is prohibited for XSS safety.', 400);
    }
    return;
  }

  if (declaredMime === 'video/mp4') {
    if (bytes.length > 25 * 1024 * 1024) {
      throw new AppError('Video exceeds 25MB limit.', 400);
    }
    // ISO Base Media File Format: box type "ftyp" at byte offset 4..8
    if (bytes.length < 12 || bytes.subarray(4, 8).toString('ascii') !== 'ftyp') {
      throw new AppError('Invalid MP4 video file signature.', 400);
    }
    return;
  }

  if (declaredMime === 'video/webm') {
    if (bytes.length > 25 * 1024 * 1024) {
      throw new AppError('Video exceeds 25MB limit.', 400);
    }
    // EBML header magic 0x1A45DFA3
    if (bytes.length < 4 || bytes.subarray(0, 4).toString('hex') !== '1a45dfa3') {
      throw new AppError('Invalid WebM video file signature.', 400);
    }
    return;
  }

  throw new AppError('Unsupported file MIME type.', 400);
}

export function sanitizeDestinationUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new AppError('Destination URL is required.', 400);
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      throw new AppError('Protocol-relative destination URLs are not allowed.', 400);
    }
    return trimmed;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError('Destination URL must be an https://, http://, or relative path URL.', 400);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError('Destination URL must use https://, http://, or a relative path.', 400);
  }
  return parsed.toString();
}

export function matchScoreProviderToJob(
  provider: { categories: string[]; skills: string[]; locationsCovered: string[] },
  job: { category: string; requiredSkills: string[]; state: string; city: string }
): number {
  let score = 0;
  if (provider.categories.includes(job.category)) score += 50;
  const provSkills = new Set(provider.skills.map((s) => s.toLowerCase()));
  for (const reqSkill of job.requiredSkills) {
    if (provSkills.has(reqSkill.toLowerCase())) score += 15;
  }
  if (
    provider.locationsCovered.some(
      (loc) =>
        loc.toLowerCase().includes(job.city.toLowerCase()) ||
        loc.toLowerCase().includes(job.state.toLowerCase())
    )
  ) {
    score += 25;
  }
  return Math.min(100, score);
}
