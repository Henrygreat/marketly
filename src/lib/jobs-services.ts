export const SERVICE_CATEGORIES = [
  { slug: 'building_trades', label: 'Building & Trades' },
  { slug: 'plumbing', label: 'Plumbing' },
  { slug: 'electrical', label: 'Electrical' },
  { slug: 'carpentry', label: 'Carpentry' },
  { slug: 'painting', label: 'Painting' },
  { slug: 'cleaning', label: 'Cleaning' },
  { slug: 'ac_refrigeration', label: 'AC & Refrigeration' },
  { slug: 'solar_inverter', label: 'Solar & Inverter Installation' },
  { slug: 'generator_repair', label: 'Generator Repair' },
  { slug: 'auto_repair', label: 'Auto Repair' },
  { slug: 'phone_computer_repair', label: 'Phone / Computer Repair' },
  { slug: 'logistics_delivery', label: 'Logistics & Delivery' },
  { slug: 'photography_video', label: 'Photography / Video' },
  { slug: 'events_catering', label: 'Events / Catering' },
  { slug: 'beauty', label: 'Beauty' },
  { slug: 'tailoring_fashion', label: 'Tailoring / Fashion' },
  { slug: 'graphic_design', label: 'Graphic Design' },
  { slug: 'web_software_dev', label: 'Web / Software Development' },
  { slug: 'digital_marketing', label: 'Digital Marketing' },
  { slug: 'admin_support', label: 'Administrative Support' },
  { slug: 'lessons_training', label: 'Lessons / Training' },
] as const;

export type ServiceCategorySlug = (typeof SERVICE_CATEGORIES)[number]['slug'];

export const SERVICE_PRICING_TYPES = [
  { value: 'fixed', label: 'Fixed Price' },
  { value: 'starting_from', label: 'Starting From' },
  { value: 'hourly', label: 'Hourly Rate' },
  { value: 'daily', label: 'Daily Rate' },
  { value: 'request_quote', label: 'Request a Quote' },
] as const;

export type ServicePricingType = (typeof SERVICE_PRICING_TYPES)[number]['value'];

export const JOB_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'OPEN',
  'QUOTING',
  'ASSIGNED',
  'IN_PROGRESS',
  'COMPLETION_REQUESTED',
  'COMPLETED',
  'CANCELLED',
  'DISPUTED',
  'REMOVED',
] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

export type QuoteStatus =
  | 'PENDING'
  | 'SHORTLISTED'
  | 'REVISION_REQUESTED'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'WITHDRAWN';

export const NON_PAYMENT_AGREEMENT_NOTICE =
  'Marketly records this agreement but does not currently collect or hold payment. Confirm the scope, price and payment arrangements carefully.';

export function getServiceCategoryLabel(slug: string): string {
  return SERVICE_CATEGORIES.find((c) => c.slug === slug)?.label ?? slug;
}

export function getPricingTypeLabel(pricingType: string): string {
  return SERVICE_PRICING_TYPES.find((p) => p.value === pricingType)?.label ?? pricingType;
}
