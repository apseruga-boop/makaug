-- Rollback for migration 317. Guarded: only rows still USD, Price on
-- application, return to UGX. Run in a transaction.
BEGIN;
UPDATE properties
   SET price_currency = 'UGX'
 WHERE id IN (
         '36e2f7c0-1db4-4b8c-b35f-3e3110e90f04',
         'ef259295-260a-4312-afc8-fdfd56eff8ca',
         '69728d3c-762c-437d-8c17-03232e76fdf9',
         '2f71fd82-abd6-4482-b053-e2bfd0b8be4e',
         '750a193e-03e9-4116-9b3a-5cc1930a685d',
         '608c3250-2d7c-49c0-8693-7cf4b702d1b3'
       )
   AND price_currency = 'USD'
   AND price_on_application = true;
-- The relaxed currency rule stays: listings approved after this migration may
-- store USD with Price on application, and restoring the UGX-only rule would fail.
COMMIT;
