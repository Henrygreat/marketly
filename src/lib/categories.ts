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
  highRiskVerificationRequired?: boolean;
  minExpectedPriceNgn?: number;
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
    highRiskVerificationRequired: true,
    minExpectedPriceNgn: 15000,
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
    minExpectedPriceNgn: 5000,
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
    description: 'Cars, SUVs, buses, motorcycles & trucks',
    iconName: 'Car',
    supportsCondition: true,
    highRiskVerificationRequired: true,
    minExpectedPriceNgn: 300000,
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
    slug: 'vehicle_parts',
    label: 'Vehicle Parts & Accessories',
    shortLabel: 'Auto Parts',
    description: 'Tyres, batteries, engines, headlights & car electronics',
    iconName: 'Cog',
    supportsCondition: true,
    fields: [
      {
        key: 'part_type',
        label: 'Part Category',
        type: 'select',
        options: ['Tyres & Rims', 'Engine & Drivetrain', 'Battery & Electrical', 'Body & Lights', 'Audio & Dashcam'],
        required: true,
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'compatible_make',
        label: 'Compatible Make',
        type: 'text',
        placeholder: 'e.g. Toyota Corolla 2014–2018',
        filterable: true,
        filterType: 'exact',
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
    highRiskVerificationRequired: true,
    minExpectedPriceNgn: 50000,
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
    label: 'Fashion & Apparel',
    shortLabel: 'Fashion',
    description: 'Footwear, clothing, watches, bags & native wear',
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
    slug: 'health_beauty',
    label: 'Health & Beauty',
    shortLabel: 'Beauty',
    description: 'Skincare, perfumes, hair extensions & grooming kits',
    iconName: 'Sparkles',
    supportsCondition: true,
    fields: [
      {
        key: 'brand',
        label: 'Brand',
        type: 'text',
        placeholder: 'e.g. CeraVe, Dior, Wahl',
        filterable: true,
        filterType: 'exact',
      },
      {
        key: 'product_type',
        label: 'Type',
        type: 'select',
        options: ['Skincare', 'Fragrance', 'Hair & Wigs', 'Grooming & Clippers', 'Supplements'],
        filterable: true,
        filterType: 'select',
      },
    ],
  },
  {
    slug: 'babies_kids',
    label: 'Babies & Kids',
    shortLabel: 'Babies & Kids',
    description: 'Strollers, cribs, toys, school gear & kids wear',
    iconName: 'Baby',
    supportsCondition: true,
    fields: [
      {
        key: 'age_range',
        label: 'Age Group',
        type: 'select',
        options: ['0–12 months', '1–3 years', '4–7 years', '8–12 years'],
        filterable: true,
        filterType: 'select',
      },
    ],
  },
  {
    slug: 'agriculture',
    label: 'Agriculture & Food',
    shortLabel: 'Agriculture',
    description: 'Farm produce, poultry, livestock, feeds & equipment',
    iconName: 'Sprout',
    supportsCondition: false,
    fields: [
      {
        key: 'produce_type',
        label: 'Category',
        type: 'select',
        options: ['Farm Produce & Grains', 'Poultry & Livestock', 'Fishery', 'Feeds & Fertilizer', 'Farm Machinery'],
        required: true,
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'unit_quantity',
        label: 'Unit / Quantity',
        type: 'text',
        placeholder: 'e.g. 50kg bag, per crate, 100 birds',
      },
    ],
  },
  {
    slug: 'commercial_equipment',
    label: 'Commercial Equipment',
    shortLabel: 'Equipment',
    description: 'POS terminals, bakery ovens, printing, salon & industrial tools',
    iconName: 'Factory',
    supportsCondition: true,
    fields: [
      {
        key: 'industry',
        label: 'Industry',
        type: 'select',
        options: ['Restaurant & Bakery', 'Salon & Barber', 'Printing & Branding', 'Construction & Power', 'Retail & POS'],
        required: true,
        filterable: true,
        filterType: 'select',
      },
    ],
  },
  {
    slug: 'jobs',
    label: 'Jobs & CVs',
    shortLabel: 'Jobs',
    description: 'Full-time, part-time, artisan & remote opportunities',
    iconName: 'Briefcase',
    supportsCondition: false,
    fields: [
      {
        key: 'employment_type',
        label: 'Work Type',
        type: 'select',
        options: ['Full-time', 'Part-time', 'Contract / Artisan', 'Internship', 'Seeking Work (CV)'],
        required: true,
        filterable: true,
        filterType: 'select',
      },
      {
        key: 'work_mode',
        label: 'Mode',
        type: 'select',
        options: ['On-site', 'Hybrid', 'Remote'],
        filterable: true,
        filterType: 'select',
      },
    ],
  },
  {
    slug: 'services',
    label: 'Repair & Services',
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
    description: 'Books, sports gear, musical instruments & essentials',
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

export const CATEGORY_SLUGS = CATEGORIES.map((c) => c.slug) as [CategorySlug, ...CategorySlug[]];
