-- Rollback for migration 320. Run for Uganda in a transaction.
BEGIN;
UPDATE properties
   SET price_original_currency = 'UGX'
 WHERE id = '608c3250-2d7c-49c0-8693-7cf4b702d1b3'
   AND inquiry_reference = 'MK-20261227-39834C'
   AND price_original_currency = 'USD'
   AND price_currency = 'USD'
   AND price_on_application = true
   AND price_original IS NULL;
COMMIT;
