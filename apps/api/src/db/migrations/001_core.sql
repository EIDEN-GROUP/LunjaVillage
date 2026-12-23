-- 001_core.sql — extensions, tenancy, identity, RBAC, sessions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  legal_name text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  legal_name text,
  address_line text,
  city text,
  region text,
  postal_code text,
  country text NOT NULL DEFAULT 'MA',
  phone text,
  email text,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  timezone text NOT NULL DEFAULT 'Africa/Casablanca',
  currency char(3) NOT NULL DEFAULT 'MAD',
  default_locale text NOT NULL DEFAULT 'fr',
  supported_locales text[] NOT NULL DEFAULT '{fr,en,ar}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE property_settings (
  property_id uuid PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  check_in_time text NOT NULL DEFAULT '15:00',
  check_out_time text NOT NULL DEFAULT '11:00',
  vat_rate_percent numeric(5, 2) NOT NULL DEFAULT 10.00,
  tourist_tax_minor integer NOT NULL DEFAULT 2200,
  deposit_percent numeric(5, 2) NOT NULL DEFAULT 20.00,
  hold_ttl_minutes integer NOT NULL DEFAULT 20,
  pending_booking_ttl_hours integer NOT NULL DEFAULT 24,
  free_cancel_hours integer NOT NULL DEFAULT 48,
  booking_window_days integer NOT NULL DEFAULT 540,
  min_nights integer NOT NULL DEFAULT 1,
  max_nights integer NOT NULL DEFAULT 21,
  max_guests_per_booking integer NOT NULL DEFAULT 8,
  invoice_series text NOT NULL DEFAULT 'FAC',
  invoice_footer text,
  terms_fr text,
  terms_en text,
  terms_ar text,
  privacy_fr text,
  privacy_en text,
  privacy_ar text,
  cancellation_policy_fr text,
  cancellation_policy_en text,
  cancellation_policy_ar text,
  mfa_enforced_roles text[] NOT NULL DEFAULT '{}',
  card_gateway_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL UNIQUE,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  phone text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  totp_secret text,
  totp_enabled boolean NOT NULL DEFAULT false,
  last_login_at timestamptz,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_property_roles (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, property_id, role_id)
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE mfa_challenges (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
