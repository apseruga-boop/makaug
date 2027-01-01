'use strict';

/**
 * 31 Dec 2026: 512 live listings were saved only under a district ("Wakiso"),
 * while their titles named the place ("4-bedroom house on 20 decimals in
 * Naalya"). No search for their area found them, and their pin sat in the
 * middle of the district. Synthetic fixtures only.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  pinFor,
  placeFromTitle,
  placesFromTitles,
  rollbackPlacesFromTitles
} = require('../services/listingPlaceFromTitleService');
const { canonicalizeUgandaLocation } = require('../utils/ugandaLocationRegistry');
const referral = require('../services/leadReferralService');

const read = (title, district = 'Wakiso') => {
  const found = placeFromTitle({ title, district });
  return found ? `${found.place.key}${found.moves ? ' (moves)' : ''}` : null;
};

test('the place a title names is read inside the listing\'s own district', () => {
  assert.equal(read('5-bedroom, 5-bathroom house on 13 decimals in Namugongo'), 'wakiso:namugongo');
  assert.equal(read('3-bedroom house on 12 decimals in Kira Nakwero'), 'wakiso:nakwero');
  assert.equal(read('Brand-new 7-bedroom mansion off Entebbe Road in Bwebajja'), 'wakiso:bwebajja');
  assert.equal(read('4-bedroom house with guest wing near Entebbe UN Base'), 'wakiso:entebbe');
  assert.equal(read('42-decimal plot in Mbalwa, Namugongo'), 'wakiso:namugongo');
  assert.equal(read('2.5 acres of private mailo land in Buziga Hill', 'Kampala'), 'kampala:buziga');
  assert.equal(read('300 Acres for sale in Luwero kikyusa for 14Million per Acre', 'Luwero'), 'luwero:kikyusa');
  assert.equal(read('1-bedroom condo for sale in Kyaliwajala town'), 'wakiso:kyaliwajjala');
  assert.equal(read('50 by 100 ft plots for sale in Kijjabijo'), 'wakiso:kijjabijo');
  assert.equal(read('Property for sale in Bulabakulu'), 'wakiso:bulabakulu');
  assert.equal(read('Plot on sale in mukono mbalala', 'Mukono'), 'mukono:mbalala');
  assert.equal(read('Rentals on sale at kayunga wakiso town making Shs 2.8m monthly'), 'wakiso:kayunga');
  // Kiti, by Kasangati, is on the list since 1 Jan 2027; before, the only Kiti was in Kalungu.
  assert.equal(read('An affordable house For rent in Kira Kiti at 1M', ''), 'wakiso:kiti');
});

test('a title that names only the district, a road, several places or nothing is left alone', () => {
  assert.equal(read('4-bed house for sale in Mukono', 'Mukono'), null);
  assert.equal(read('House for sale in Wakiso'), null);
  assert.equal(read('House for sale in Entebbe Road', 'Kampala'), null);
  assert.equal(read('Plot for sale on the main of mityana road ready land title', 'Mityana'), null);
  assert.equal(read('Mukono, Uganda - Affordable land for sale along Mukono-Kayunga road', 'Kayunga'), null);
  assert.equal(read('Shimon estate -near Kasangati Rd Plot for sale with a ready land title'), null);
  assert.equal(read('Single,Double and Self Contained Rooms Available in Kireka,Banda,Nakawa,Kyambogo', 'Kampala'), null);
  assert.equal(read('Stop renting and own a home @ 85m Ugx Only!', 'Masaka'), null);
  assert.equal(read('', 'Wakiso'), null);
});

test('a title that names a place in another district is only said to move', () => {
  assert.equal(read('8-bed property for sale in Bwebajja', 'Mbarara'), 'wakiso:bwebajja (moves)');
  assert.equal(read('3bedroom Apartment Bloc for sale in Bunga for 1.8Billion ugx', 'Kalungu'), 'kampala:bunga (moves)');
  assert.equal(read('House on quick sale located wakiso kayunga. selling price 32 million', 'Kayunga'), 'wakiso:kayunga (moves)');
  assert.equal(read('House for sale in Fortportal 3 bedrooms', ''), 'kabarole:fort portal');
  assert.equal(read('House for sale in Fortportal In town here on Kampala road 3 bedrooms', 'Kampala'), 'kabarole:fort portal (moves)');
});

test('a pin in the middle of the district goes to the place, and somebody\'s own pin stays', () => {
  const naalya = canonicalizeUgandaLocation('Naalya', 'Wakiso');
  const moved = pinFor({ district: 'Wakiso', latitude: 0.4044, longitude: 32.4594 }, naalya);
  assert.ok(moved && moved.away > 15, 'the middle of Wakiso is not Naalya');
  assert.ok(Math.abs(moved.lat - Number(naalya.lat)) < 0.01 && Math.abs(moved.lng - Number(naalya.lng)) < 0.01);
  // A pin somewhere else in the district may be the lister's own.
  assert.equal(pinFor({ district: 'Wakiso', latitude: 0.31, longitude: 32.55 }, naalya), null);
  assert.equal(pinFor({ district: 'Wakiso', latitude: null, longitude: null }, naalya), null);
  // Bbanda has no centre on our list: the pin stays.
  assert.equal(pinFor({ district: 'Wakiso', latitude: 0.4044, longitude: 32.4594 }, canonicalizeUgandaLocation('Bbanda', 'Wakiso')), null);
  const bwebajja = canonicalizeUgandaLocation('Bwebajja', 'Wakiso');
  assert.ok(pinFor({ district: 'Mbarara', latitude: -0.4, longitude: 30.5 }, bwebajja, { moves: true }), 'the pin moves with the listing');
});

const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const row = (n, title, area, district, extra = {}, pin = [0.4044, 32.4594]) => ({
  id: id(n), title, area, district, latitude: pin ? String(pin[0]) : null, longitude: pin ? String(pin[1]) : null, lister_name: 'Replay Agent', extra
});

function fakeDb({ unplaced = [], placed = [], batchRows = 0 } = {}) {
  const writes = [];
  return {
    writes,
    async query(sql, params) {
      if (/^\s*UPDATE properties p/.test(sql)) {
        const part = JSON.parse(params[0]);
        writes.push(...part);
        return { rows: [], rowCount: part.length };
      }
      if (/^\s*UPDATE properties/.test(sql)) return { rows: [], rowCount: batchRows };
      if (/COUNT\(\*\)/.test(sql)) return { rows: [{ n: batchRows }] };
      return { rows: [...unplaced, ...placed] };
    }
  };
}

test('a run says what it would do, writes only when told to, and moves only what a person named', async () => {
  const unplaced = [
    // Filed under the district's own id, as most of them were.
    row(1, '4-bedroom house on 20 decimals in Naalya', 'Wakiso', 'Wakiso', {
      region: 'Central', city: 'Wakiso', resolved_location_label: 'Wakiso, Uganda',
      canonical_location_id: 'wakiso:wakiso', canonical_location_level: 'district',
      human_location_confirmed: true, location_review_confirmed_area: 'Wakiso'
    }),
    row(2, '8-bed property for sale in Bwebajja', 'Mbarara', 'Mbarara', {}, [-0.607, 30.654]),
    row(3, 'Land in Banda', 'Wakiso', 'Wakiso'),
    row(4, 'House for sale in Wakiso', 'Wakiso', 'Wakiso'),
    row(5, 'House in Naalya behind the market', 'Behind the market', 'Wakiso'),
    row(6, 'Plot in Bwebajja', 'Wakiso', 'Wakiso', {}, [0.62, 32.35])
  ];
  const placed = [
    row(7, '2-bed house for sale in Kitemu', 'Kitemu', 'Wakiso', { canonical_location_id: 'wakiso:nakwero' }),
    row(8, 'House in Nakwero', 'Nakwero', 'Wakiso', { canonical_location_id: 'wakiso:nakwero' }, [0.4667, 32.65])
  ];
  const dry = fakeDb({ unplaced, placed });
  const said = await placesFromTitles(dry, { batch: 'test' });
  assert.equal(dry.writes.length, 0, 'a dry run writes nothing');
  assert.deepEqual([said.checked, said.placeable, said.moves, said.far, said.no_place, said.pins], [6, 1, 2, 1, 2, 1]);
  assert.equal(said.samples[0].place, 'wakiso:naalya');
  assert.equal(said.far_samples[0].id, id(6), 'a pin 30 km from the place its title names is for a person');

  const real = fakeDb({ unplaced, placed });
  const done = await placesFromTitles(real, { apply: true, batch: 'test', moveIds: [id(2)], actor: 'king' });
  assert.equal(done.applied, 3);
  const byId = Object.fromEntries(real.writes.map((item) => [item.id, item]));
  assert.deepEqual(Object.keys(byId).sort(), [id(1), id(2), id(7)]);

  const naalya = byId[id(1)];
  assert.deepEqual([naalya.area, naalya.district], ['Naalya', 'Wakiso']);
  assert.equal(naalya.extra.canonical_location_id, 'wakiso:naalya');
  assert.equal(naalya.extra.neighborhood, 'Naalya');
  assert.equal(naalya.extra.resolved_location_label, 'Naalya, Wakiso');
  assert.equal(naalya.extra.location_precision, 'area');
  assert.deepEqual([naalya.extra.location_review_confirmed_area, naalya.extra.location_review_confirmed_canonical_location_id], ['Naalya', 'wakiso:naalya']);
  assert.ok(Math.abs(naalya.latitude - 0.4044) > 0.001 || Math.abs(naalya.longitude - 32.4594) > 0.1, 'the pin left the middle of Wakiso');
  const before = naalya.extra.place_from_title.before;
  assert.deepEqual([before.area, before.latitude, before.resolved_location_label, before.canonical_location_id], ['Wakiso', '0.4044', 'Wakiso, Uganda', 'wakiso:wakiso']);

  assert.deepEqual([byId[id(2)].area, byId[id(2)].district], ['Bwebajja', 'Wakiso']);
  assert.ok(byId[id(2)].latitude > 0, 'and its pin came with it from Mbarara');

  // A listing that has its place, and whose pin was still in the middle of the district.
  assert.deepEqual([byId[id(7)].area, byId[id(7)].district], ['Kitemu', 'Wakiso'], 'only its pin moves');
  assert.equal(byId[id(7)].extra.canonical_location_id, undefined);
  assert.ok(Math.abs(byId[id(7)].latitude - 0.4667) < 0.001);
});

test('a run is undone by its name', async () => {
  const db = fakeDb({ batchRows: 4 });
  assert.deepEqual(await rollbackPlacesFromTitles(db, { batch: '' }), { apply: false, batch: '', found: 0, reverted: 0 });
  assert.deepEqual(await rollbackPlacesFromTitles(db, { batch: 'test' }), { apply: false, batch: 'test', found: 4, reverted: 0 });
  assert.deepEqual(await rollbackPlacesFromTitles(db, { batch: 'test', apply: true }), { apply: true, batch: 'test', found: 4, reverted: 4 });
});

test('a person whose request goes to an agent gets a link only when it opens on something', async () => {
  const agent = { id: id(9), full_name: 'Replay Agent' };
  const need = { type: 'rent', area: 'Wankulukuku', people: [{ name: '', phone: '256700000399', budget: 150000 }] };
  const asked = [];
  const search = (total) => async (query) => { asked.push(query); return { pagination: { total } }; };

  const none = await referral.withLiveMatches(need, { search: search(0) });
  const without = referral.buildClientReferralMessage({ agent, need: none, person: none.people[0] });
  assert.doesNotMatch(without, /While you wait|max_price/);
  assert.match(without, /They will contact you on WhatsApp/);
  assert.doesNotMatch(without, /\n\n\n/);
  assert.deepEqual(asked[0], { listing_type: 'rent', limit: '1', area: 'Wankulukuku', max_price: '150000' });

  const some = await referral.withLiveMatches(need, { search: search(3) });
  assert.match(referral.buildClientReferralMessage({ agent, need: some, person: some.people[0] }), /While you wait[\s\S]*to-rent\?area=Wankulukuku&max_price=150000/);

  // The search is down: nothing is promised.
  const broken = await referral.withLiveMatches(need, { search: async () => { throw new Error('down'); } });
  assert.doesNotMatch(referral.buildClientReferralMessage({ agent, need: broken, person: broken.people[0] }), /While you wait/);
});

test('the team is told that what a customer said came from a voice note', async () => {
  process.env.WHATSAPP_PERSON_THREAD_NOTE_QUIET_SECONDS = '0';
  const { __test: bot } = require('../routes/whatsapp');
  const desk = require('../services/leadDeskService');
  const original = desk.holdOrSendToTeam;
  const sent = [];
  desk.holdOrSendToTeam = async (_db, note = {}) => { sent.push(String(note.body || '')); return { held: false }; };
  try {
    const typed = { at: new Date(Date.now() - 3600000), text: 'Our team is asking our agents for you.' };
    bot.rememberVoiceNoteHeard('256700000399', "Hello, I'm going to talk to you. I was like I am a");
    bot.noteAgentTalkForTeam({ phone: '256700000399', agent: { full_name: 'Replay Renter' }, said: "Hello, I'm going to talk to you. I was like I am a", typed, customer: true });
    bot.noteAgentTalkForTeam({ phone: '256700000398', agent: { full_name: 'Another Renter' }, said: 'I like the first one', typed, customer: true });
    for (let i = 0; i < 80 && sent.length < 2; i += 1) await new Promise((done) => setTimeout(done, 50));
    const voice = sent.find((body) => /Replay Renter/.test(body)) || '';
    assert.match(voice, /Voice note \(listen to it in the chat\)\. Heard as, and it may be wrong: Hello/);
    const written = sent.find((body) => /Another Renter/.test(body)) || '';
    assert.match(written, /"I like the first one"/);
    assert.doesNotMatch(written, /Voice note/);
  } finally {
    desk.holdOrSendToTeam = original;
  }
});
