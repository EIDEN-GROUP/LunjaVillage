-- 007_allocations.sql — Operating Model B: channel allocation pools, pace alerts and transfer approvals
--
-- An `allocation_days` row switches ONE (unit type, stay date) to allocated mode: only channels that hold a
-- channel_allocations row may sell that night, capped by their pool. Category-dates without an allocation_days
-- row stay in shared mode (the legacy behaviour) — the two methods are never mixed on the same category-date.

CREATE TABLE allocation_days (
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_type_id uuid NOT NULL REFERENCES unit_types(id) ON DELETE CASCADE,
  stay_date date NOT NULL,
  direct_safety_stock integer NOT NULL DEFAULT 0 CHECK (direct_safety_stock >= 0),
  version integer NOT NULL DEFAULT 1,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (property_id, unit_type_id, stay_date)
);
CREATE INDEX allocation_days_date_idx ON allocation_days(property_id, stay_date);

-- One pool per channel (OTAs/connectors) or per direct family (kind direct + manual share the anchor pool).
CREATE TABLE channel_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL,
  unit_type_id uuid NOT NULL,
  channel_id uuid NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  stay_date date NOT NULL,
  allocated integer NOT NULL CHECK (allocated >= 0),
  version integer NOT NULL DEFAULT 1,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, unit_type_id, channel_id, stay_date),
  FOREIGN KEY (property_id, unit_type_id, stay_date)
    REFERENCES allocation_days(property_id, unit_type_id, stay_date) ON DELETE CASCADE
);
CREATE INDEX channel_allocations_day_idx ON channel_allocations(property_id, stay_date, unit_type_id);

CREATE TABLE allocation_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_type_id uuid NOT NULL REFERENCES unit_types(id) ON DELETE CASCADE,
  from_channel_id uuid NOT NULL REFERENCES channels(id) ON DELETE RESTRICT,
  to_channel_id uuid NOT NULL REFERENCES channels(id) ON DELETE RESTRICT,
  start_date date NOT NULL,
  end_date date NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'applied', 'rejected', 'cancelled')),
  note text,
  reason text,
  calculation jsonb,
  applied jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejected_by uuid REFERENCES users(id) ON DELETE SET NULL,
  rejected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date),
  CHECK (from_channel_id <> to_channel_id)
);
CREATE INDEX allocation_transfers_prop_idx ON allocation_transfers(property_id, created_at DESC);
CREATE INDEX allocation_transfers_status_idx ON allocation_transfers(property_id, status);

-- Policy row per property: kill switch, big-transfer threshold, direct safety stock and the 70/85/95 thresholds.
CREATE TABLE allocation_settings (
  property_id uuid PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  transfers_enabled boolean NOT NULL DEFAULT true,
  large_transfer_threshold integer NOT NULL DEFAULT 10 CHECK (large_transfer_threshold >= 0),
  direct_safety_stock integer NOT NULL DEFAULT 0 CHECK (direct_safety_stock >= 0),
  warn_percent integer NOT NULL DEFAULT 70 CHECK (warn_percent BETWEEN 1 AND 100),
  suggest_percent integer NOT NULL DEFAULT 85 CHECK (suggest_percent BETWEEN 1 AND 100),
  critical_percent integer NOT NULL DEFAULT 95 CHECK (critical_percent BETWEEN 1 AND 100),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (warn_percent <= suggest_percent AND suggest_percent <= critical_percent)
);
