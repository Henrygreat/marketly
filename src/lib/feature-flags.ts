export function isProtectedPaymentsEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.MARKETLY_ENABLE_PROTECTED_PAYMENTS === 'true';
}

export function isAbroadEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.MARKETLY_ENABLE_ABROAD !== 'false';
}

export const PROTECTED_PAYMENT_BRANDING = 'Marketly Protected Payment';
export const PROTECTED_PAYMENT_NOTICE =
  'Marketly Protected Payment routes funds through a licensed banking/payment partner rather than Marketly’s operating account. This feature remains disabled until licensed provider approvals are active.';
