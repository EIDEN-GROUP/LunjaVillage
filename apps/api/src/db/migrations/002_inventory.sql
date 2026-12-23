-- 002_inventory.sql — physical hierarchy, unit types, units, rates, blocks, channels, promotions

CREATE TABLE zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'garden',
  sort_order integer NOT NULL DEFAULT 0,
  UNIQUE (property_id, code)
);

CREATE TABLE buildings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  zone_id uuid REFERENCES zones(id) ON DELETE SET NULL,
  code text NOT NULL,
  name text NOT NULL,
  UNIQUE (property_id, code)
);

CREATE TABLE unit_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  name_fr text NOT NULL,
  name_en text NOT NULL,
  name_ar text NOT NULL,
  short_desc_fr text,
  short_desc_en text,
  short_desc_ar text,
  description_fr text,
  description_en text,
  description_ar text,
  capacity_adults integer NOT NULL DEFAULT 4,
  capacity_children integer NOT NULL DEFAULT 2,
  max_occupancy integer NOT NULL DEFAULT 4,
  bedrooms integer NOT NULL DEFAULT 2,
  beds text,
  size_sqm integer DEFAULT 75,
  amenities jsonb NOT NULL DEFAULT '[]'::jsonb,
  photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  base_rate_minor integer NOT NULL CHECK (base_rate_minor >= 0),
  extra_adult_minor integer NOT NULL DEFAULT 0,
  allocation_mode text NOT NULL DEFAULT 'pooled' CHECK (allocation_mode IN ('pooled', 'physical')),
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_type_id uuid NOT NULL REFERENCES unit_types(id) ON DELETE RESTRICT,
  building_id uuid REFERENCES buildings(id) ON DELETE SET NULL,
  zone_id uuid REFERENCES zones(id) ON DELETE SET NULL,
  code text NOT NULL UNIQUE,
  floor text,
  view_name text,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'out_of_order', 'maintenance', 'owner_use', 'renovation')),
  housekeeping_status text NOT NULL DEFAULT 'clean'
    CHECK (housekeeping_status IN ('clean', 'dirty', 'in_progress', 'inspected', 'do_not_disturb', 'out_of_service')),
  notes_internal text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX units_type_idx ON units(unit_type_id);
CREATE INDEX units_property_status_idx ON units(property_id, status);

CREATE TABLE rate_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  name_fr text NOT NULL,
  name_en text NOT NULL,
  name_ar text NOT NULL,
  description_fr text,
  description_en text,
  description_ar text,
  meal_plan text NOT NULL DEFAULT 'room_only'
    CHECK (meal_plan IN ('room_only', 'breakfast', 'half_board', 'full_board')),
  modifier_percent numeric(6, 2) NOT NULL DEFAULT 0,
  adjustment_minor integer NOT NULL DEFAULT 0,
  refundable boolean NOT NULL DEFAULT true,
  cancellation_hours integer NOT NULL DEFAULT 48,
  penalty_percent numeric(5, 2) NOT NULL DEFAULT 0,
  min_stay integer NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rate_calendar (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_type_id uuid NOT NULL REFERENCES unit_types(id) ON DELETE CASCADE,
  rate_plan_id uuid NOT NULL REFERENCES rate_plans(id) ON DELETE CASCADE,
  stay_date date NOT NULL,
  price_minor integer NOT NULL CHECK (price_minor >= 0),
  closed boolean NOT NULL DEFAULT false,
  min_stay integer,
  max_stay integer,
  closed_to_arrival boolean NOT NULL DEFAULT false,
  closed_to_departure boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (unit_type_id, rate_plan_id, stay_date)
);
CREATE INDEX rate_calendar_lookup_idx ON rate_calendar(unit_type_id, rate_plan_id, stay_date);

CREATE TABLE availability_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_type_id uuid NOT NULL REFERENCES unit_types(id) ON DELETE CASCADE,
  unit_id uuid REFERENCES units(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  kind text NOT NULL DEFAULT 'other'
    CHECK (kind IN ('maintenance', 'owner_use', 'out_of_order', 'renovation', 'other')),
  reason text,
  source text NOT NULL DEFAULT 'dashboard',
  maintenance_ticket_id uuid,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date)
);
CREATE INDEX blocks_dates_idx ON availability_blocks(property_id, start_date, end_date);
CREATE INDEX blocks_type_idx ON availability_blocks(unit_type_id);

CREATE TABLE channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('direct', 'manual', 'ota', 'connector')),
  commission_percent numeric(5, 2) NOT NULL DEFAULT 0,
  connector_type text NOT NULL DEFAULT 'none' CHECK (connector_type IN ('none', 'mock', 'ical', 'api')),
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE channel_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'not_connected'
    CHECK (status IN ('not_connected', 'pending_approval', 'mock', 'active', 'disabled', 'error')),
  external_hotel_id text,
  last_sync_at timestamptz,
  last_error text,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, channel_id)
);

CREATE TABLE channel_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  unit_type_id uuid NOT NULL REFERENCES unit_types(id) ON DELETE CASCADE,
  external_listing_id text,
  external_room_name text NOT NULL,
  external_rate_name text,
  active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  code citext NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  discount_value integer NOT NULL CHECK (discount_value > 0),
  valid_from date,
  valid_to date,
  min_nights integer NOT NULL DEFAULT 1,
  max_uses integer,
  used_count integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
