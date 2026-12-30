'use strict';

// The properties columns are the single source of truth for price provenance.
// The staff editor and the approval integrity check both read through this
// helper. extra_fields is only a legacy fallback when a column is null.
function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function currency(value) {
  return String(value ?? '').trim().toUpperCase();
}

function listingSourcePrice(record = {}) {
  const extra = object(record.extra_fields);
  return {
    sourceCurrency: String(
      record.price_original_currency
        || extra.price_original_currency
        || extra.source_price_currency
        || ''
    ),
    original: record.price_original ?? extra.price_original ?? null,
    rate: record.price_fx_rate_ugx ?? extra.price_fx_rate_ugx ?? null
  };
}

function retainedUsdSourceAmount(existing = {}) {
  const source = listingSourcePrice(existing);
  if (currency(source.sourceCurrency) !== 'USD') return null;
  if (existing.price_original == null) {
    const extraCurrency = currency(object(existing.extra_fields).price_original_currency
      || object(existing.extra_fields).source_price_currency);
    // Never carry a legacy amount in another currency over as dollars.
    if (extraCurrency !== 'USD') return null;
  }
  if (source.original == null || source.original === '') return null;
  const amount = Number(String(source.original).replace(/,/g, ''));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

// A saved Price on application listing has no converted price, so saving it
// clears the FX rate. Leftover harvest labels alone do not qualify.
function isExplicitPoaWithoutPrice(record = {}) {
  const price = Number(record.price);
  if (Number.isFinite(price) && price > 0) return false;
  return record.price_on_application === true
    || record.priceOnApplication === true
    || String(record.price_period || '').trim().toLowerCase() === 'poa';
}

// Approval reads the stored columns directly; the same UPDATE writes the copy.
const APPROVED_PRICE_EXTRA_SYNC_SQL = `jsonb_build_object('price_currency', price_currency)
  || CASE WHEN price_currency = 'USD' THEN
       jsonb_build_object(
         'price_original_currency', COALESCE(price_original_currency, extra_fields->>'price_original_currency'),
         'price_original', COALESCE(to_jsonb(price_original), NULLIF(extra_fields->'price_original', 'null'::jsonb), 'null'::jsonb),
         'price_fx_rate_ugx', COALESCE(to_jsonb(price_fx_rate_ugx), NULLIF(extra_fields->'price_fx_rate_ugx', 'null'::jsonb), 'null'::jsonb)
       )
     ELSE '{}'::jsonb END`;

// Add a mirror of the price columns to one staff UPDATE. PostgreSQL evaluates
// every SET expression against the old row, so use the new bound values.
function appendStaffPriceExtraSync(setParts, changed, existing = {}) {
  const assignments = new Map();
  for (const part of setParts) {
    const match = /^(price|price_currency|price_original_currency|price_original|price_fx_rate_ugx|price_fx_as_of|price_on_application|price_period) = (\$\d+)(?:::[a-z]+)?$/.exec(part);
    if (match) assignments.set(match[1], match[2]);
  }
  const usdPoa = currency(existing.price_currency) === 'USD' && existing.price_on_application === true;
  if (!assignments.size && !usdPoa) return;
  if (!setParts.length) return;

  const entries = [];
  entries.push(assignments.has('price_currency')
    ? `'price_currency', COALESCE(${assignments.get('price_currency')}::text, price_currency)`
    : "'price_currency', price_currency");
  const sourceTypes = {
    price_original_currency: 'text',
    price_original: 'numeric',
    price_fx_rate_ugx: 'numeric'
  };
  for (const [key, type] of Object.entries(sourceTypes)) {
    if (assignments.has(key)) entries.push(`'${key}', ${assignments.get(key)}::${type}`);
  }

  const sync = `jsonb_build_object(${entries.join(', ')})`;
  const index = setParts.findIndex((part) => part.startsWith('extra_fields = '));
  if (index >= 0) {
    setParts[index] = setParts[index] + ' || ' + sync;
  } else {
    setParts.push(`extra_fields = COALESCE(extra_fields, '{}'::jsonb) || ${sync}`);
    changed.push('extra_fields');
  }
}

module.exports = {
  listingSourcePrice,
  retainedUsdSourceAmount,
  isExplicitPoaWithoutPrice,
  APPROVED_PRICE_EXTRA_SYNC_SQL,
  appendStaffPriceExtraSync
};
