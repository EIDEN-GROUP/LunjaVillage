-- Where a website booking came from: UTM tags, ad click id, referring site, landing page.
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS attribution jsonb;
CREATE INDEX IF NOT EXISTS reservations_attr_source_idx ON reservations ((attribution->>'source'));
