-- 003_booking.sql — guests, holds, reservations, folios, payments, invoices, cash shifts

CREATE TABLE guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  first_name text NOT NULL,
  last_name text NOT NULL,
  email citext,
  phone text,
  country text,
  city text,
  address_line text,
  postal_code text,
  preferred_language text NOT NULL DEFAULT 'fr',
  document_type text CHECK (document_type IN ('cin', 'passport', 'other')),
  document_number_masked text,
  document_nationality text,
  document_expires_on date,
  marketing_consent boolean NOT NULL DEFAULT false,
  vip boolean NOT NULL DEFAULT false,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX guests_property_email_uq ON guests(property_id, email) WHERE email IS NOT NULL;

CREATE SEQUENCE reservation_ref_seq START 1;

CREATE TABLE inventory_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  unit_type_id uuid NOT NULL REFERENCES unit_types(id) ON DELETE CASCADE,
  rate_plan_id uuid NOT NULL REFERENCES rate_plans(id) ON DELETE RESTRICT,
  check_in date NOT NULL,
  check_out date NOT NULL,
  nights integer NOT NULL CHECK (nights > 0),
  adults integer NOT NULL CHECK (adults > 0),
  children integer NOT NULL DEFAULT 0 CHECK (children >= 0),
  rooms integer NOT NULL DEFAULT 1 CHECK (rooms > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'converted', 'expired', 'released')),
  guest_first_name text,
  guest_last_name text,
  guest_email citext,
  guest_phone text,
  guest_country text,
  preferred_language text NOT NULL DEFAULT 'fr',
  promo_code text,
  currency char(3) NOT NULL DEFAULT 'MAD',
  room_total_minor integer NOT NULL,
  discount_minor integer NOT NULL DEFAULT 0,
  vat_minor integer NOT NULL DEFAULT 0,
  tourist_tax_minor integer NOT NULL DEFAULT 0,
  total_minor integer NOT NULL,
  price_snapshot jsonb NOT NULL,
  idempotency_key text,
  reservation_id uuid,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (check_out > check_in)
);
CREATE INDEX inventory_holds_active_idx ON inventory_holds(unit_type_id, check_in, check_out) WHERE status = 'active';
CREATE INDEX inventory_holds_expiry_idx ON inventory_holds(status, expires_at);

CREATE TABLE reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reference text NOT NULL UNIQUE,
  public_token text UNIQUE,
  channel_id uuid NOT NULL REFERENCES channels(id) ON DELETE RESTRICT,
  channel_code text NOT NULL,
  external_ref text,
  status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show')),
  payment_status text NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'partially_refunded', 'refunded')),
  guest_id uuid NOT NULL REFERENCES guests(id) ON DELETE RESTRICT,
  unit_type_id uuid NOT NULL REFERENCES unit_types(id) ON DELETE RESTRICT,
  unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  rate_plan_id uuid NOT NULL REFERENCES rate_plans(id) ON DELETE RESTRICT,
  check_in date NOT NULL,
  check_out date NOT NULL,
  nights integer NOT NULL CHECK (nights > 0),
  adults integer NOT NULL CHECK (adults > 0),
  children integer NOT NULL DEFAULT 0 CHECK (children >= 0),
  rooms integer NOT NULL DEFAULT 1 CHECK (rooms > 0),
  currency char(3) NOT NULL DEFAULT 'MAD',
  room_total_minor integer NOT NULL,
  discount_minor integer NOT NULL DEFAULT 0,
  vat_minor integer NOT NULL DEFAULT 0,
  tourist_tax_minor integer NOT NULL DEFAULT 0,
  extras_minor integer NOT NULL DEFAULT 0,
  total_minor integer NOT NULL,
  paid_minor integer NOT NULL DEFAULT 0,
  commission_minor integer NOT NULL DEFAULT 0,
  promo_code text,
  price_snapshot jsonb NOT NULL,
  special_requests text,
  internal_notes text,
  source text NOT NULL DEFAULT 'dashboard' CHECK (source IN ('website', 'dashboard', 'channel', 'import')),
  hold_id uuid REFERENCES inventory_holds(id) ON DELETE SET NULL,
  idempotency_key text,
  terms_accepted_at timestamptz,
  declaration_status text NOT NULL DEFAULT 'pending'
    CHECK (declaration_status IN ('pending', 'exported', 'reconciled', 'not_required')),
  checked_in_at timestamptz,
  checked_in_by uuid REFERENCES users(id) ON DELETE SET NULL,
  checked_out_at timestamptz,
  checked_out_by uuid REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  cancel_reason text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (check_out > check_in)
);
CREATE INDEX reservations_property_status_idx ON reservations(property_id, status);
CREATE INDEX reservations_dates_idx ON reservations(check_in, check_out);
CREATE INDEX reservations_guest_idx ON reservations(guest_id);
CREATE INDEX reservations_type_idx ON reservations(unit_type_id);
CREATE INDEX reservations_channel_idx ON reservations(channel_code);
CREATE INDEX reservations_created_idx ON reservations(created_at);
CREATE UNIQUE INDEX reservations_external_uq ON reservations(channel_id, external_ref) WHERE external_ref IS NOT NULL;
CREATE UNIQUE INDEX reservations_idempotency_uq ON reservations(idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE reservation_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_type_id uuid NOT NULL REFERENCES unit_types(id) ON DELETE RESTRICT,
  unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  rate_plan_id uuid NOT NULL REFERENCES rate_plans(id) ON DELETE RESTRICT,
  check_in date NOT NULL,
  check_out date NOT NULL,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  nightly jsonb NOT NULL DEFAULT '[]'::jsonb,
  room_total_minor integer NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (check_out > check_in)
);
CREATE INDEX reservation_items_res_idx ON reservation_items(reservation_id);
CREATE INDEX reservation_items_type_dates_idx ON reservation_items(unit_type_id, check_in, check_out) WHERE active;
ALTER TABLE reservation_items
  ADD CONSTRAINT reservation_items_unit_no_overlap
  EXCLUDE USING gist (unit_id WITH =, daterange(check_in, check_out, '[)') WITH &&)
  WHERE (active AND unit_id IS NOT NULL);

CREATE TABLE reservation_status_events (
  id bigserial PRIMARY KEY,
  reservation_id uuid NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  from_status text,
  to_status text NOT NULL,
  reason text,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_type text NOT NULL DEFAULT 'user' CHECK (actor_type IN ('user', 'system', 'guest', 'connector')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rse_reservation_idx ON reservation_status_events(reservation_id);

CREATE TABLE idempotency_keys (
  scope text NOT NULL,
  key text NOT NULL,
  status_code integer NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, key)
);

CREATE TABLE folios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL UNIQUE REFERENCES reservations(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

CREATE TABLE folio_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  folio_id uuid NOT NULL REFERENCES folios(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('room', 'vat', 'tourist_tax', 'extra', 'adjustment', 'pos')),
  description text NOT NULL,
  quantity integer NOT NULL DEFAULT 1,
  unit_price_minor integer NOT NULL,
  amount_minor integer NOT NULL,
  stay_date date,
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX folio_lines_folio_idx ON folio_lines(folio_id);

CREATE TABLE cash_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opened_by uuid REFERENCES users(id) ON DELETE SET NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  opening_float_minor integer NOT NULL DEFAULT 0,
  closed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  closed_at timestamptz,
  expected_cash_minor integer,
  counted_cash_minor integer,
  difference_minor integer,
  notes text
);

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  folio_id uuid REFERENCES folios(id) ON DELETE SET NULL,
  direction text NOT NULL DEFAULT 'payment' CHECK (direction IN ('payment', 'refund')),
  method text NOT NULL CHECK (method IN ('cash', 'bank_transfer', 'card_terminal', 'payment_link', 'ota_collect', 'other')),
  amount_minor integer NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL DEFAULT 'MAD',
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'failed')),
  reference text,
  notes text,
  received_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  cash_shift_id uuid REFERENCES cash_shifts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_reservation_idx ON payments(reservation_id);
CREATE INDEX payments_shift_idx ON payments(cash_shift_id);
CREATE INDEX payments_received_idx ON payments(property_id, received_at);

CREATE TABLE invoice_counters (
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  series text NOT NULL,
  year integer NOT NULL,
  last_number integer NOT NULL DEFAULT 0,
  PRIMARY KEY (property_id, series, year)
);

CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL REFERENCES reservations(id) ON DELETE RESTRICT,
  series text NOT NULL,
  number integer NOT NULL,
  invoice_number text NOT NULL UNIQUE,
  issued_at timestamptz NOT NULL DEFAULT now(),
  issued_by uuid REFERENCES users(id) ON DELETE SET NULL,
  currency char(3) NOT NULL DEFAULT 'MAD',
  subtotal_minor integer NOT NULL,
  discount_minor integer NOT NULL DEFAULT 0,
  vat_minor integer NOT NULL,
  tourist_tax_minor integer NOT NULL DEFAULT 0,
  total_minor integer NOT NULL,
  paid_minor integer NOT NULL DEFAULT 0,
  customer_name text NOT NULL,
  customer_address text,
  customer_email text,
  customer_country text,
  lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  legal_footer text,
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'cancelled')),
  cancelled_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoices_reservation_idx ON invoices(reservation_id);
