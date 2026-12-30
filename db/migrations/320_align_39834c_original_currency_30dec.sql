-- 320: align the original currency of listing 39834C with its USD price.
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '60s';

UPDATE properties
   SET price_original_currency = 'USD'
 WHERE current_setting('app.country_code', true) = 'UG'
   AND id = '608c3250-2d7c-49c0-8693-7cf4b702d1b3'
   AND inquiry_reference = 'MK-20261227-39834C'
   AND price_original_currency = 'UGX'
   AND price_currency = 'USD'
   AND price_on_application = true;
