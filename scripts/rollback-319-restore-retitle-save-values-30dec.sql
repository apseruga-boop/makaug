-- Rollback for migration 319. Run in a transaction.
BEGIN;
UPDATE properties
   SET price_currency = 'UGX'
 WHERE id = '608c3250-2d7c-49c0-8693-7cf4b702d1b3'
   AND price_currency = 'USD'
   AND price_original_currency = 'UGX'
   AND price_on_application = true
   AND price IS NULL;

UPDATE properties
   SET extra_fields = extra_fields - 'staff_edited_title'
 WHERE id = '36e2f7c0-1db4-4b8c-b35f-3e3110e90f04'
   AND extra_fields->>'staff_edited_title' = '4-bedroom duplex penthouse for rent in Kololo, near Acacia Mall';
COMMIT;
