-- Phase 3: Marketly Logistics Network (Organisations, Delivery Requests, Quotes, Shipments & Custody OTP)
-- Additive & Idempotent

create table if not exists public.logistics_partners (
  id text primary key,
  owner_user_id text not null references public.profiles(id) on delete cascade,
  company_name text not null,
  slug text not null unique,
  cac_number text not null,
  tax_id text not null default '',
  registered_address text not null,
  representative_name text not null,
  licences jsonb not null default '[]'::jsonb,
  insurance_policy text not null default '',
  bank_name text not null default '',
  bank_account_masked text not null default '',
  vehicle_types jsonb not null default '[]'::jsonb,
  service_capabilities jsonb not null default '[]'::jsonb,
  customs_capable boolean not null default false,
  working_hours text not null default 'Mon–Sat 8:00 AM – 6:00 PM',
  max_weight_kg numeric not null default 500,
  parcel_limits text not null default '',
  pricing_model text not null default 'Zone + Weight itemised quote',
  loss_damage_policy text not null default '',
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED')),
  approved_by text references public.profiles(id) on delete set null,
  approved_at timestamptz,
  rejection_reason text,
  completed_deliveries_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.logistics_partner_members (
  id text primary key,
  partner_id text not null references public.logistics_partners(id) on delete cascade,
  user_id text not null references public.profiles(id) on delete cascade,
  member_role text not null default 'DISPATCHER' check (member_role in ('OWNER', 'MANAGER', 'DISPATCHER', 'RIDER')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (partner_id, user_id)
);

create table if not exists public.logistics_coverage (
  id text primary key,
  partner_id text not null references public.logistics_partners(id) on delete cascade,
  origin_state text not null,
  origin_city text not null default '',
  destination_state text not null,
  destination_city text not null default '',
  route_type text not null check (
    route_type in ('SAME_CITY', 'SCHEDULED', 'INTERSTATE', 'HEAVY_ITEM', 'FRAGILE', 'INTERNATIONAL', 'CUSTOMS', 'WAREHOUSING')
  ),
  estimated_hours integer not null default 48,
  is_active boolean not null default true
);

create table if not exists public.delivery_requests (
  id text primary key,
  customer_id text not null references public.profiles(id) on delete cascade,
  reference_type text not null default 'STANDALONE' check (reference_type in ('LISTING', 'JOB_POST', 'ABROAD_REQUEST', 'STANDALONE')),
  reference_id text,
  pickup_state text not null,
  pickup_city text not null,
  pickup_area text not null,
  exact_pickup_address text not null,
  destination_state text not null,
  destination_city text not null,
  destination_area text not null,
  exact_destination_address text not null,
  parcel_category text not null,
  weight_kg numeric not null default 1,
  dimensions_cm text not null default '',
  declared_value_ngn bigint not null default 0,
  is_fragile_or_high_value boolean not null default false,
  preferred_collection_date text,
  urgency text not null default 'standard' check (urgency in ('same_day', 'scheduled', 'standard', 'express')),
  insurance_required boolean not null default false,
  photos jsonb not null default '[]'::jsonb,
  special_instructions text not null default '',
  status text not null default 'QUOTE_REQUESTED' check (status in ('QUOTE_REQUESTED', 'QUOTE_ACCEPTED', 'CANCELLED')),
  appointed_partner_id text references public.logistics_partners(id) on delete set null,
  accepted_quote_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_delivery_requests_status
  on public.delivery_requests (status, pickup_state, destination_state, created_at desc);

create table if not exists public.logistics_quotes (
  id text primary key,
  request_id text not null references public.delivery_requests(id) on delete cascade,
  partner_id text not null references public.logistics_partners(id) on delete cascade,
  submitted_by_user_id text not null references public.profiles(id) on delete cascade,
  base_charge_ngn bigint not null check (base_charge_ngn >= 0),
  distance_charge_ngn bigint not null default 0 check (distance_charge_ngn >= 0),
  weight_charge_ngn bigint not null default 0 check (weight_charge_ngn >= 0),
  handling_fee_ngn bigint not null default 0 check (handling_fee_ngn >= 0),
  insurance_fee_ngn bigint not null default 0 check (insurance_fee_ngn >= 0),
  customs_estimate_ngn bigint not null default 0 check (customs_estimate_ngn >= 0),
  total_cost_ngn bigint not null check (total_cost_ngn > 0),
  duties_mode text not null default 'NOT_APPLICABLE' check (duties_mode in ('INCLUDED', 'PAYABLE_ON_ARRIVAL', 'NOT_APPLICABLE')),
  expected_collection text not null,
  estimated_delivery text not null,
  note text not null default '',
  status text not null default 'PENDING' check (status in ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (request_id, partner_id)
);

create table if not exists public.shipments (
  id text primary key,
  request_id text not null unique references public.delivery_requests(id) on delete cascade,
  quote_id text not null references public.logistics_quotes(id) on delete restrict,
  customer_id text not null references public.profiles(id) on delete cascade,
  partner_id text not null references public.logistics_partners(id) on delete restrict,
  tracking_code text not null unique,
  status text not null default 'QUOTE_ACCEPTED' check (
    status in (
      'QUOTE_REQUESTED', 'QUOTE_ACCEPTED', 'AWAITING_COLLECTION', 'COLLECTED',
      'EXPORT_PROCESSING', 'IN_TRANSIT', 'ARRIVED_IN_NIGERIA', 'CUSTOMS_CLEARANCE',
      'OUT_FOR_DELIVERY', 'DELIVERED', 'DISPUTED', 'RETURNED', 'LOST_OR_DAMAGED'
    )
  ),
  collection_otp_hash text not null,
  delivery_otp_hash text not null,
  collection_otp_preview text,
  delivery_otp_preview text,
  collection_photos jsonb not null default '[]'::jsonb,
  delivery_photos jsonb not null default '[]'::jsonb,
  package_condition_notes text not null default '',
  recipient_confirmed boolean not null default false,
  pod_note text not null default '',
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shipment_events (
  id text primary key,
  shipment_id text not null references public.shipments(id) on delete cascade,
  actor_id text references public.profiles(id) on delete set null,
  status text not null,
  custody_location text not null default '',
  condition_note text not null default '',
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.shipment_documents (
  id text primary key,
  shipment_id text not null references public.shipments(id) on delete cascade,
  uploaded_by text references public.profiles(id) on delete set null,
  doc_type text not null,
  title text not null,
  url text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.shipment_disputes (
  id text primary key,
  shipment_id text not null references public.shipments(id) on delete cascade,
  raised_by text not null references public.profiles(id) on delete cascade,
  reason text not null,
  claim_amount_ngn bigint not null default 0,
  details text not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'REJECTED')),
  resolution_note text,
  resolved_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.logistics_reviews (
  id text primary key,
  shipment_id text not null references public.shipments(id) on delete cascade,
  partner_id text not null references public.logistics_partners(id) on delete cascade,
  reviewer_id text not null references public.profiles(id) on delete cascade,
  rating integer not null check (rating >= 1 and rating <= 5),
  comment text not null,
  created_at timestamptz not null default now(),
  unique (shipment_id, reviewer_id)
);
