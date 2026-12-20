export const ABROAD_ORIGIN_COUNTRIES = [
  'United Kingdom',
  'United States',
  'China',
] as const;

export type AbroadOriginCountry = (typeof ABROAD_ORIGIN_COUNTRIES)[number];

export const ABROAD_ORIGIN_META: Record<
  AbroadOriginCountry,
  {
    shortLabel: string;
    retailHint: string;
    currencyCode: 'GBP' | 'USD' | 'CNY';
    taxLabel: string;
  }
> = {
  'United Kingdom': {
    shortLabel: 'UK',
    retailHint: 'Apple UK, Amazon UK, John Lewis, Currys, Argos...',
    currencyCode: 'GBP',
    taxLabel: 'UK VAT / Taxes',
  },
  'United States': {
    shortLabel: 'USA',
    retailHint: 'Amazon US, Best Buy, Apple US, Walmart, B&H...',
    currencyCode: 'USD',
    taxLabel: 'US Sales Tax',
  },
  China: {
    shortLabel: 'China',
    retailHint: '1688, Alibaba, Taobao, JD.com, Shenzhen Direct...',
    currencyCode: 'CNY',
    taxLabel: 'Export / Handling Fee',
  },
};

export function normalizeAbroadOrigin(value: string | null | undefined): AbroadOriginCountry {
  if (value === 'United States' || value === 'China' || value === 'United Kingdom') {
    return value;
  }
  return 'United Kingdom';
}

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
  'Get help buying items from the UK, USA or China through approved professional purchasing agents (open traveller carriage is disabled).';
