'use strict';

/**
 * 17-18 Dec 2026: the site froze for 22-45 s at a time while an agent sent an
 * evening batch, and once for 170 s. The stall profiler put the place
 * suggester (utils/ugandaLocationRegistry.js) at the top every time: each of
 * the ~11,600 places had every alias compared with every typed needle, and
 * every comparison normalised the strings again and ran a whole edit-distance
 * table. The suggester now measures each alias once and only fully measures
 * the pairs that can reach the fuzzy bar. These tests hold the new code to
 * the old one: the same suggestions, in the same order, with the same scores.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');

const registry = require('../utils/ugandaLocationRegistry');

const fuzzy = registry.__fuzzyForTests;

let seed = 1219;
function random() {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
}
function randomKey(maxLength = 14) {
  const letters = 'abcdeghiklmnorstuwy kk';
  const length = 1 + Math.floor(random() * maxLength);
  let out = '';
  for (let index = 0; index < length; index += 1) out += letters[Math.floor(random() * letters.length)];
  return out.replace(/\s+/g, ' ').trim() || 'a';
}

test('the edit distance is the old one, and the banded one is exact within its limit', () => {
  for (let round = 0; round < 3000; round += 1) {
    const a = randomKey();
    const b = random() < 0.3 ? a.slice(0, Math.max(1, a.length - 1)) + randomKey(2) : randomKey();
    const exact = fuzzy.levenshteinDistance(a, b);
    assert.strictEqual(fuzzy.editDistance(a, b), exact, `${a} / ${b}`);
    const limit = Math.floor(random() * 6);
    const banded = fuzzy.editDistanceWithin(a, b, limit);
    if (exact <= limit) assert.strictEqual(banded, exact, `${a} / ${b} within ${limit}`);
    else assert.ok(banded > limit, `${a} / ${b}: ${banded} should be over ${limit}`);
    assert.ok(fuzzy.editLowerBound(fuzzy.fuzzyKeyInfo(a), fuzzy.fuzzyKeyInfo(b)) <= exact, `${a} / ${b} lower bound`);
  }
});

test('the best fuzzy pair is the one the old code picked', () => {
  for (let round = 0; round < 400; round += 1) {
    const needles = Array.from({ length: 1 + Math.floor(random() * 3) }, () => randomKey(10));
    const aliases = Array.from({ length: 1 + Math.floor(random() * 4) }, () => (random() < 0.4 ? needles[0] + (random() < 0.5 ? 'a' : '') : randomKey(12)));
    const reference = fuzzy.referenceBestFuzzyPair(needles, aliases);
    const needleInfos = needles.map(fuzzy.fuzzyKeyInfo);
    const aliasInfos = aliases.map((alias) => ({ alias, ...fuzzy.fuzzyKeyInfo(alias) }));
    assert.deepStrictEqual(fuzzy.bestFuzzyPair(needleInfos, aliasInfos), reference, JSON.stringify({ needles, aliases }));
    // With the fuzzy bar: the same pair whenever the old best reaches it.
    const floored = fuzzy.bestFuzzyPair(needleInfos, aliasInfos, 0.72);
    if (reference && reference.score >= 0.72) assert.deepStrictEqual(floored, reference, JSON.stringify({ needles, aliases }));
    else assert.strictEqual(floored, undefined, JSON.stringify({ needles, aliases }));
  }
});

const QUERIES = [
  // Places agents wrote in December, spelt as they wrote them.
  'Busubuzi', 'Ssegukukatale', 'Naluvule', 'Lugala Kampala district', 'Jezza', 'Munyoyo', 'Kyengela',
  'Mityaana road', 'Buyala trading centre', 'Kakungulu estate Bwebajja', 'Nakasajja', 'Kanyanya',
  'Wakiso town', 'Ntinda Naguru', 'Kiwafu road', 'Namasuba Ndejje', 'Kireka Kamuli road', 'Masanafu',
  'Sekiwunga', 'Akright City', 'Ggobero', 'Nakabugo', 'Bweyogerere', 'Kisaasi', 'Bulenga', 'Kitende',
  // Captions and words that are not places.
  'Apartments for sale at bulenga town', 'Siz self contained singles', 'ready land tittle',
  'Generates 2.7m Ugx monthly', 'Affordable Rentals On Sale', 'Call or WhatsApp', 'Hello', 'hi', 'yes please',
  // Typos and odd input.
  'Kampla', 'Entebe', 'Mukno', 'Najjeraa', 'Kilaka', 'Zilobwe', 'Mpererwe', 'kla', 'KAMPALA', 'a', '', '!!!',
  'near Kasangati road', 'Gayaza Bugema'
];

test('place suggestions are the same as the old code gave, for real and odd queries', () => {
  try {
    for (const query of QUERIES) {
      for (const [limit, options] of [[8, {}], [3, {}], [40, { district: 'Wakiso' }]]) {
        fuzzy.useReference(false);
        const fast = registry.canonicalLocationSuggestions(query, new Map(), limit, options);
        fuzzy.useReference(true);
        const old = registry.canonicalLocationSuggestions(query, new Map(), limit, options);
        assert.deepStrictEqual(fast, old, `${JSON.stringify(query)} limit ${limit}`);
      }
    }
  } finally {
    fuzzy.useReference(false);
  }
});

test('a typed place takes a few milliseconds, not hundreds', () => {
  fuzzy.useReference(false);
  const started = process.hrtime.bigint();
  for (const query of QUERIES) registry.canonicalLocationSuggestions(query, new Map(), 8);
  const perCall = Number(process.hrtime.bigint() - started) / 1e6 / QUERIES.length;
  // The old code took ~150-500 ms a query here; the new ~10-25 ms.
  assert.ok(perCall < 120, `took ${perCall.toFixed(1)} ms a query`);
});
