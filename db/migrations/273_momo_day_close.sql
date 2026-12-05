-- Record payments (Arthur, 5 Dec 2026, design B2): each evening staff upload a
-- photo of the MoMo balance (read for free in the browser with Tesseract.js),
-- then log the transfer to the company bank (Absa UGX). King ticks "money
-- arrived" next morning. One row per day per MoMo account.
--
-- Payments themselves are NOT stored here: they stay in payment_sms_proofs /
-- payment_claims / revenue_entries, and King's approval of a claim is unchanged.
-- The existing 17:00 cash check (cash_checks) is not touched.
--
-- Backup: this migration only creates a new, empty table and adds the Absa UGX
-- account row if it is missing (ON CONFLICT DO NOTHING). No existing row is
-- changed, so there is nothing to back up.
-- Rollback:
--   DROP TABLE IF EXISTS momo_day_close;
--   (the money_accounts row is left: it already exists in production)
CREATE TABLE IF NOT EXISTS momo_day_close (
  id BIGSERIAL PRIMARY KEY,
  day DATE NOT NULL,
  account_key TEXT NOT NULL,
  balance_ugx BIGINT,
  balance_read_ugx BIGINT,
  balance_ocr_confidence NUMERIC,
  balance_ocr_text TEXT,
  balance_image_ref TEXT,
  balance_at TIMESTAMPTZ,
  balance_by TEXT,
  opening_ugx BIGINT,
  recorded_ugx BIGINT,
  expected_ugx BIGINT,
  difference_ugx BIGINT,
  transfer_ugx BIGINT,
  transfer_to TEXT,
  transfer_ref TEXT,
  transfer_image_ref TEXT,
  transfer_at TIMESTAMPTZ,
  transfer_by TEXT,
  bank_status TEXT NOT NULL DEFAULT 'none' CHECK (bank_status IN ('none', 'waiting', 'arrived', 'not_arrived')),
  bank_checked_by TEXT,
  bank_checked_at TIMESTAMPTZ,
  bank_note TEXT,
  explained_note TEXT,
  explained_by TEXT,
  explained_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (day, account_key)
);
CREATE INDEX IF NOT EXISTS idx_momo_day_close_day ON momo_day_close (day DESC);

INSERT INTO money_accounts (key, name, kind) VALUES ('absa_ugx', 'Absa — UGX account', 'bank') ON CONFLICT (key) DO NOTHING;
