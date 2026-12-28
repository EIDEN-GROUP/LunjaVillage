-- 011_user_profile.sql — each staff member can set a profile photo and a job title.
-- The photo is small (a 320 px square, a few dozen KB), so it lives in the database:
-- no file storage to lose when the server is redeployed.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar bytea;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_type text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_updated_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS job_title text;
