export interface ScamRiskMatch {
  flagged: boolean;
  warnings: string[];
}

const ADVANCE_FEE_REGEX =
  /\b(waybill\s*fee|delivery\s*fee\s*first|pay\s*before\s*delivery|deposit\s*first|commitment\s*fee|booking\s*fee|send\s*half\s*first)\b/i;

const FAKE_ALERT_REGEX =
  /\b(bank\s*alert|sms\s*alert|screenshot\s*of\s*transfer|driver\s*(is\s*)?coming\s*to\s*pick\s*up|check\s*your\s*sms)\b/i;

const OFF_PLATFORM_LINK_REGEX =
  /(https?:\/\/[^\s]+|bit\.ly\/|tinyurl\.com\/|wa\.me\/|whatsapp\s*me\s*on)/i;

export function detectChatScamRisk(message: string): ScamRiskMatch {
  const warnings: string[] = [];

  if (ADVANCE_FEE_REGEX.test(message)) {
    warnings.push(
      'Never pay delivery, waybill, or commitment fees upfront before inspecting the item in person.'
    );
  }
  if (FAKE_ALERT_REGEX.test(message)) {
    warnings.push(
      'Sellers: Confirm money has settled inside your official banking app ledger before handing over any item — never rely on SMS alerts or screenshots.'
    );
  }
  if (OFF_PLATFORM_LINK_REGEX.test(message)) {
    warnings.push(
      'Keep negotiations inside Marketly chat so your offer history and report evidence remain protected.'
    );
  }

  return {
    flagged: warnings.length > 0,
    warnings,
  };
}
