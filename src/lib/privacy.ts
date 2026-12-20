/**
 * Contact & address masking helpers to enforce server-side PII protection.
 */

export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (local.length <= 2) {
    return `${local[0] ?? '*'}***@${domain}`;
  }
  return `${local.slice(0, 2)}***@${domain}`;
}

export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (trimmed.length <= 6) return '***';
  return `${trimmed.slice(0, 6)}***${trimmed.slice(-3)}`;
}

export function formatApproximateLocation(
  area: string | null | undefined,
  city: string,
  state: string
): string {
  return [area, city, state].filter(Boolean).join(', ');
}
