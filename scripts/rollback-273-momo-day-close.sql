-- Rollback for migration 273 (Record payments day close). Run only if Arthur asks.
DROP TABLE IF EXISTS momo_day_close;
