'use strict';

/**
 * 22 Dec 2026, 07:52 in Kampala: a guest we had sent a stay found online wrote
 * "The contact details of the caretaker are not listed on the page or I can't
 * find them", and was answered with the film on listing a property and "What
 * are you listing?". Something that is or is not listed, and a question about a
 * page, are not somebody listing a property.
 *
 * No name or number here is real.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const t = require('../routes/whatsapp').__test;
const guessedListing = { intent: 'property_listing', confidence: 0.6 };

test('a question about a page, or what is not listed on it, is not a listing', () => {
  for (const said of [
    "The contact details of the caretaker are not listed on the page or I can't find them",
    'The listing has no phone number',
    "The landlord's number isn't on the page",
    'Prices are listed in dollars on the site?'
  ]) assert.strictEqual(t.isListingStartRequest(said, guessedListing), false, said);
});

test('somebody who wants to list still starts the listing questions', () => {
  for (const said of ['I want to list my house in Testville', 'Help me post my land', 'List me up', 'Please list my apartment for rent']) {
    assert.strictEqual(t.isListingStartRequest(said, guessedListing), true, said);
  }
});
