'use strict';

/**
 * 19 Dec 2026, 15:24 in Kampala. An agent sent five photos and "House at
 * kololo. 4bedrooms, seating and dinning room ... Price: $2500 per month." It
 * went live as a 4-bed house for sale at USD 2,500. An advert that opens with
 * the building ("House at ...") was only read as a rent when it said "for
 * rent". A price by the month is a rent too, when nothing says it is sold and
 * no other price stands beside it. What a property earns is still not its
 * price, and a sale that says what rent the place fetches is still a sale.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const route = require('../routes/whatsapp').__test;

const facts = (caption) => route.employeePropertyFacts(caption, {});

test('a house priced by the month is to rent, at that price a month', () => {
  const kololo = facts("House at kololo. 4bedrooms, seating and dinning room, wellfanced, cctv cameras, bathrooms, inside toilets, good neighbourhood and we'll constructed access roads. Price: $2500 per month.");
  assert.strictEqual(kololo.listingType, 'rent');
  assert.strictEqual(kololo.pricePeriod, 'month');
  assert.strictEqual(kololo.priceMetadata.price_original_currency, 'USD');
  assert.strictEqual(kololo.priceMetadata.price_original, 2500);

  for (const caption of [
    'House at Kira, 3 bedrooms, 1.5m a month',
    'A bungalow in Najjera, 3 bedrooms, UGX 1,200,000 monthly, 3 months deposit',
    'Duplex in Muyenga, 4 bedrooms, USD 2,000 per month, viewing fee 50k'
  ]) {
    const read = facts(caption);
    assert.strictEqual(read.listingType, 'rent', caption);
    assert.strictEqual(read.pricePeriod, 'month', caption);
  }
});

test('a sale stays a sale: sale words, another price beside the rent, or what it earns', () => {
  for (const caption of [
    'House at Kira selling at 450m, currently rented at 1.5m per month',
    'House at Kira 450m, rent 1.5m per month',
    'Apartment block in Kira, 6 units, generates 2.7m monthly, 450m',
    'Rentals on sale 230m in Kiteezi, 10 double rooms self contained, income 3m, plot 50ftx100ft',
    'House in Kira, 4 bedrooms, sold at 350m',
    'Mansion in Muyenga, 6 bedrooms, 2.5bn, viewing daily until 4pm'
  ]) {
    const read = facts(caption);
    assert.notStrictEqual(read.listingType, 'rent', caption);
    assert.notStrictEqual(read.pricePeriod, 'month', caption);
  }
  // A school or a hotel is still a commercial property, whatever it fetches.
  assert.strictEqual(route.ownerForwardListingType('Hotel in Entebbe, 20 rooms, 15m per month'), 'commercial');
});
