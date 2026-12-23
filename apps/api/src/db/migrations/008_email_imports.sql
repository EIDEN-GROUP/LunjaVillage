-- 008_email_imports.sql — inbound Booking.com email tracking (confirmation / cancellation notifications)

CREATE TABLE email_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  -- RFC 5322 Message-ID header (or a hash of the message when the header is missing): dedupe key per property.
  message_id text,
  -- Where the message came from: dashboard/API upload, the watched inbox folder, or the automation endpoint (n8n).
  source text NOT NULL DEFAULT 'api' CHECK (source IN ('api', 'inbox', 'automation')),
  from_email text,
  subject text,
  kind text NOT NULL DEFAULT 'unknown' CHECK (kind IN ('confirmation', 'cancellation', 'modification', 'unknown')),
  booking_number text,
  -- Overall outcome of the email: processed (booking imported or updated), duplicate (already handled), failed (needs attention), ignored.
  status text NOT NULL DEFAULT 'processed' CHECK (status IN ('processed', 'duplicate', 'failed', 'ignored')),
  import_status text CHECK (import_status IS NULL OR import_status IN ('imported', 'duplicate', 'error')),
  reservation_id uuid REFERENCES reservations(id) ON DELETE SET NULL,
  reference text,
  message text,
  parsed jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX email_imports_message_uidx ON email_imports(property_id, message_id) WHERE message_id IS NOT NULL;
CREATE INDEX email_imports_prop_idx ON email_imports(property_id, created_at DESC);
CREATE INDEX email_imports_booking_idx ON email_imports(property_id, booking_number);
