-- Rollback for migration 275 (one payment SMS row per transaction ID). Run only if Arthur asks.
DROP INDEX IF EXISTS ux_money_sms_in_txn;
