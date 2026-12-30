-- 317: USD Price on application listings approved on 30 Dec 2026 were stored
-- with price_currency = 'UGX'. Record USD as their currency.
-- Only price_currency changes. Prices, amounts, POA flags and source
-- currencies are not changed.
-- The rows are named explicitly so no older listing can match. A row is
-- updated only while it is still Price on application with currency UGX.

SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '60s';

UPDATE properties
   SET price_currency = 'USD'
 WHERE id IN (
         '36e2f7c0-1db4-4b8c-b35f-3e3110e90f04',
         'ef259295-260a-4312-afc8-fdfd56eff8ca',
         '69728d3c-762c-437d-8c17-03232e76fdf9',
         '2f71fd82-abd6-4482-b053-e2bfd0b8be4e',
         '750a193e-03e9-4116-9b3a-5cc1930a685d'
       )
   AND price_original_currency = 'USD'
   AND price_on_application = true
   AND price_currency = 'UGX'
   AND approved_at >= TIMESTAMPTZ '2026-12-29 21:00:00+00'
   AND approved_at <  TIMESTAMPTZ '2026-12-30 23:00:00+00';

-- One Price on application sale approved the same day: USD was picked with no
-- amount, and both stored currencies became UGX. Only price_currency changes.
UPDATE properties
   SET price_currency = 'USD'
 WHERE id = '608c3250-2d7c-49c0-8693-7cf4b702d1b3'
   AND price_on_application = true
   AND price IS NULL
   AND price_currency = 'UGX'
   AND approved_at >= TIMESTAMPTZ '2026-12-29 21:00:00+00'
   AND approved_at <  TIMESTAMPTZ '2026-12-30 23:00:00+00';
