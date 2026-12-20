export const DELIVERY_SCOPES = ['within_nigeria', 'international'] as const;
export type DeliveryScope = (typeof DELIVERY_SCOPES)[number];

export const INTERNATIONAL_DELIVERY_ORIGINS = [
  'United Kingdom',
  'United States',
  'China',
] as const;
export type InternationalDeliveryOrigin = (typeof INTERNATIONAL_DELIVERY_ORIGINS)[number];

export const ALL_DELIVERY_ORIGIN_COUNTRIES = [
  'Nigeria',
  'United Kingdom',
  'United States',
  'China',
] as const;
export type DeliveryOriginCountry = (typeof ALL_DELIVERY_ORIGIN_COUNTRIES)[number];

export const LOGISTICS_CAPABILITIES = [
  { value: 'SAME_CITY', label: 'Same-City Delivery' },
  { value: 'SCHEDULED', label: 'Scheduled Delivery' },
  { value: 'INTERSTATE', label: 'Interstate Delivery' },
  { value: 'HEAVY_ITEM', label: 'Heavy-Item Delivery' },
  { value: 'FRAGILE', label: 'Fragile / High-Value Handling' },
  { value: 'INTERNATIONAL', label: 'International Freight' },
  { value: 'CUSTOMS', label: 'Customs Clearance' },
  { value: 'WAREHOUSING', label: 'Warehousing & Hubs' },
] as const;

export type LogisticsCapability = (typeof LOGISTICS_CAPABILITIES)[number]['value'];

export const SHIPMENT_STATUSES = [
  'QUOTE_REQUESTED',
  'QUOTE_ACCEPTED',
  'AWAITING_COLLECTION',
  'COLLECTED',
  'EXPORT_PROCESSING',
  'IN_TRANSIT',
  'ARRIVED_IN_NIGERIA',
  'CUSTOMS_CLEARANCE',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'DISPUTED',
  'RETURNED',
  'LOST_OR_DAMAGED',
] as const;

export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

/**
 * Abstraction for plugging in external courier rate/tracking APIs later
 * alongside approved manual Marketly logistics partners.
 */
export interface CourierRateEstimate {
  providerCode: string;
  baseChargeNgn: number;
  distanceChargeNgn: number;
  weightChargeNgn: number;
  handlingFeeNgn: number;
  insuranceFeeNgn: number;
  estimatedDays: number;
}

export interface CourierRateAdapter {
  readonly code: string;
  estimateRate(input: {
    pickupState: string;
    destinationState: string;
    weightKg: number;
    declaredValueNgn: number;
    isFragileOrHighValue: boolean;
    insuranceRequired: boolean;
  }): CourierRateEstimate;
}

export const ManualPartnerCourierAdapter: CourierRateAdapter = {
  code: 'marketly_partner_manual',
  estimateRate(input) {
    const sameState = input.pickupState === input.destinationState;
    const baseChargeNgn = sameState ? 2500 : 6500;
    const distanceChargeNgn = sameState ? 1000 : 4500;
    const weightChargeNgn = Math.max(0, Math.round(input.weightKg * 450));
    const handlingFeeNgn = input.isFragileOrHighValue ? 2000 : 0;
    const insuranceFeeNgn = input.insuranceRequired
      ? Math.max(1000, Math.round(input.declaredValueNgn * 0.015))
      : 0;
    return {
      providerCode: 'marketly_partner_manual',
      baseChargeNgn,
      distanceChargeNgn,
      weightChargeNgn,
      handlingFeeNgn,
      insuranceFeeNgn,
      estimatedDays: sameState ? 1 : 3,
    };
  },
};
