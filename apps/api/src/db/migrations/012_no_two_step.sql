-- Two-step verification is no longer used: password only. Clear it on every account.
UPDATE users SET totp_enabled = false, totp_secret = NULL WHERE totp_enabled OR totp_secret IS NOT NULL;
UPDATE property_settings SET mfa_enforced_roles = '{}';
DELETE FROM mfa_challenges;
