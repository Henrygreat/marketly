import type { CategorySlug, ListingCondition } from './types';

export interface CategoryFieldDefinition {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select';
  placeholder?: string;
  options?: string[];
  unit?: string;
  required?: boolean;
  filterable?: boolean;
  filterType?: 'select' | 'max_number' | 'min_number' | 'exact';
}

export interface CategoryDefinition {
  slug: CategorySlug;
  label: string;
  shortLabel: string;
  description: string;
  iconName: string;
  supportsCondition: boolean;
  fields: CategoryFieldDefinition[];
}

export const CATEGORIES: CategoryDefinition[] = [
  {
    slug: 'phones',
    label: 'Phones & Tablets',
    shortLabel: 'Phones',
    description: 'Smartphones, tablets, smartwatches & accessories',
    iconName: 'Smartphone',
    supportsCondition: true,
    fields: [
      {
        key: 'brand',
        label: 'Brand',
        type: 'select',
        options: ['Apple', 'Samsung', 'Tecno', 'Infinix', 'Xiaomi', 'Google', 'itel', 'Other'],
        required: true,
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'model',
        label: 'Model',
        type: 'text',
        placeholder: 'e.g. iPhone 14 Pro, Galaxy A54',
        required: true,
      },
      {
        key: 'storage_gb',
        label: 'Storage (GB)',
        type: 'select',
        options: ['32', '64', '128', '256', '512', '1024'],
        unit: 'GB',
        required: true,
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'ram_gb',
        label: 'RAM (GB)',
        type: 'select',
        options: ['2', '3', '4', '6', '8', '12', '16'],
        unit: 'GB',
      },
      {
        key: 'battery_health',
        label: 'Battery Health (%)',
        type: 'number',
        placeholder: 'e.g. 91',
        unit: '%',
      },
    ],
  },
  {
    slug: 'electronics',
    label: 'Electronics & Tech',
    shortLabel: 'Electronics',
    description: 'Laptops, TVs, solar inverters, generators & audio',
    iconName: 'Laptop',
    supportsCondition: true,
    fields: [
      {
        key: 'brand',
        label: 'Brand',
        type: 'text',
        placeholder: 'e.g. HP, LG, Apple, Hisense, EcoFlow',
        required: true,
        filterable: true,
        filterType: 'exact',
      },
      {
        key: 'subcategory',
        label: 'Item Type',
        type: 'select',
        options: ['Laptop', 'Television', 'Audio & Speakers', 'Power & Solar', 'Camera', 'Console', 'Other'],
        required: true,
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'warranty',
        label: 'Warranty',
        type: 'select',
        options: ['None', 'Seller 7-day check', '1 month', '6 months', '1 year manufacturer'],
      },
    ],
  },
  {
    slug: 'vehicles',
    label: 'Vehicles',
    shortLabel: 'Vehicles',
    description: 'Cars, SUVs, buses, motorcycles & spare parts',
    iconName: 'Car',
    supportsCondition: true,
    fields: [
      {
        key: 'make',
        label: 'Make',
        type: 'select',
        options: ['Toyota', 'Honda', 'Lexus', 'Mercedes-Benz', 'Hyundai', 'Kia', 'Ford', 'Nissan', 'Other'],
        required: true,
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'model',
        label: 'Model',
        type: 'text',
        placeholder: 'e.g. Corolla, Accord, RX 350',
        required: true,
      },
      {
        key: 'year',
        label: 'Year',
        type: 'number',
        placeholder: 'e.g. 2016',
        required: true,
        filterable: true,
        filterType: 'min_number',
      },
      {
        key: 'mileage_km',
        label: 'Mileage (km)',
        type: 'number',
        placeholder: 'e.g. 88000',
        unit: 'km',
        required: true,
        filterable: true,
        filterType: 'max_number',
      },
      {
        key: 'transmission',
        label: 'Transmission',
        type: 'select',
        options: ['Automatic', 'Manual'],
        required: true,
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'fuel_type',
        label: 'Fuel Type',
        type: 'select',
        options: ['Petrol', 'Hybrid', 'Diesel', 'Electric'],
      },
    ],
  },
  {
    slug: 'property',
    label: 'Property & Rentals',
    shortLabel: 'Property',
    description: 'Flats, houses, shops, offices & verified land',
    iconName: 'Home',
    supportsCondition: false,
    fields: [
      {
        key: 'listing_purpose',
        label: 'Listing Type',
        type: 'select',
        options: ['For Rent (Yearly)', 'For Sale', 'Shortlet'],
        required: true,
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'property_type',
        label: 'Property Type',
        type: 'select',
        options: ['Mini Flat / Self-Contain', 'Apartment / Flat', 'Duplex / House', 'Commercial Shop / Office', 'Land'],
        required: true,
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'bedrooms',
        label: 'Bedrooms',
        type: 'select',
        options: ['0 (Studio / Commercial)', '1', '2', '3', '4', '5+'],
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'servicing',
        label: 'Power / Servicing',
        type: 'text',
        placeholder: 'e.g. Prepaid meter, borehole, 24hr estate security',
      },
    ],
  },
  {
    slug: 'furniture',
    label: 'Home & Furniture',
    shortLabel: 'Furniture',
    description: 'Sofas, beds, wardrobes, kitchen & home appliances',
    iconName: 'Armchair',
    supportsCondition: true,
    fields: [
      {
        key: 'material',
        label: 'Material',
        type: 'text',
        placeholder: 'e.g. Solid mahogany, fabric, steel',
      },
      {
        key: 'dimensions',
        label: 'Dimensions / Size',
        type: 'text',
        placeholder: 'e.g. 6x6 King size, 3-seater',
      },
    ],
  },
  {
    slug: 'fashion',
    label: 'Fashion & Beauty',
    shortLabel: 'Fashion',
    description: 'Footwear, clothing, watches, bags & fragrances',
    iconName: 'Shirt',
    supportsCondition: true,
    fields: [
      {
        key: 'brand',
        label: 'Brand',
        type: 'text',
        placeholder: 'e.g. Nike, Adidas, Zara, Custom Tailor',
      },
      {
        key: 'size',
        label: 'Size',
        type: 'text',
        placeholder: 'e.g. EU 43, UK 10, Large',
        filterable: true,
        filterType: 'exact',
      },
    ],
  },
  {
    slug: 'services',
    label: 'Local Services',
    shortLabel: 'Services',
    description: 'Repairs, plumbing, AC servicing, logistics & design',
    iconName: 'Wrench',
    supportsCondition: false,
    fields: [
      {
        key: 'service_mode',
        label: 'Service Mode',
        type: 'select',
        options: ['On-site (Home / Office)', 'Workshop / Drop-off', 'Remote'],
        required: true,
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'availability',
        label: 'Availability',
        type: 'text',
        placeholder: 'e.g. Mon–Sat, 8am–6pm',
      },
    ],
  },
  {
    slug: 'other',
    label: 'Other Goods',
    shortLabel: 'Other',
    description: 'Books, sports gear, baby items & everyday essentials',
    iconName: 'Package',
    supportsCondition: true,
    fields: [
      {
        key: 'item_note',
        label: 'Key Detail',
        type: 'text',
        placeholder: 'e.g. Edition, weight, or compatibility',
      },
    ],
  },
];

export const CATEGORY_MAP: Record<CategorySlug, CategoryDefinition> = Object.fromEntries(
  CATEGORIES.map((c) => [c.slug, c])
) as Record<CategorySlug, CategoryDefinition>;

export const CONDITION_LABELS: Record<ListingCondition, string> = {
  brand_new: 'Brand New',
  foreign_used: 'Foreign Used (Tokunbo)',
  nigerian_used: 'Nigerian Used',
  refurbished: 'Refurbished',
  not_applicable: 'Not Applicable',
};
