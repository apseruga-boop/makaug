-- One payment SMS row per transaction ID (Arthur, 6 Dec 2026). A repeat forward of the same MoMo text
-- (another sender label, other spacing) must never become a second payment row. The code already checks
-- before inserting; this index is the backstop for two forwards arriving at the same moment.
--
-- Backup: none needed. This only adds an index; no row is changed or removed. It is created ONLY if there
-- are no repeated IDs today (production had 0 forwarded texts when this was written), so it can never
-- stop the app from starting; otherwise it skips and the code check still applies.
-- Rollback:
--   DROP INDEX IF EXISTS ux_money_sms_in_txn;
DO $$
BEGIN
  IF to_regclass('money_sms_inbox') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM money_sms_inbox WHERE direction = 'in' AND reference IS NOT NULL
     GROUP BY LOWER(reference) HAVING COUNT(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS ux_money_sms_in_txn ON money_sms_inbox (LOWER(reference)) WHERE direction = 'in' AND reference IS NOT NULL;
  END IF;
END $$;
