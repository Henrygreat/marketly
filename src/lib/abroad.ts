export const ABROAD_REQUEST_STATUSES = [
  'DRAFT',
  'OPEN',
  'QUOTING',
  'AGENT_SELECTED',
  'PAYMENT_PENDING',
  'PAYMENT_PROTECTED',
  'PURCHASED',
  'INSPECTED',
  'LOGISTICS_ASSIGNED',
  'SHIPPED',
  'CUSTOMS_CLEARANCE',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'COMPLETED',
  'DISPUTED',
  'CANCELLED',
] as const;

export type AbroadRequestStatus = (typeof ABROAD_REQUEST_STATUSES)[number];

export const ABROAD_CUSTOMS_DISCLAIMER =
  'Customs duties and VAT are non-guaranteed estimates based on prevailing Nigerian Customs tariffs. Any final difference at Nigerian Customs clearance is settled strictly per the selected quote adjustment terms.';

export const ABROAD_CORRIDOR_NOTE =
  'Marketly Abroad currently supports UK-to-Nigeria sourcing strictly through approved professional purchasing agents (open traveller carriage is disabled).';
