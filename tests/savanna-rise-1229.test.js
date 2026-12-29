'use strict';

/**
 * Savanna Rise Apartments, Bugolobi (29 Dec 2026): the second off-plan project
 * with a 3D tour, built from the developer's dimensioned floor plans.
 *
 * - The tour page carries its three homes as data. The checks run that data the
 *   way the page does: every door sits in a wall between two rooms, every room
 *   can be reached, and the guided walk never crosses a wall or a piece of
 *   furniture.
 * - The project went live with seven pictures that all pointed at the WhatsApp
 *   media relay: pictures added by a relay link are copied onto our storage now,
 *   and the ones already there can be moved.
 * - A film to watch is not shown with the PDF sign.
 * - The film script can make a full HD film.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('assets/off-plan/savanna-rise/tour.html');
const inline = [...html.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map((match) => match[1]);
const sandbox = { console };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
inline.slice(0, 4).forEach((source, index) => vm.runInContext(source, sandbox, { filename: `savanna-tour-script-${index + 1}.js` }));
const DATA = sandbox.VANTA_TOUR_DATA;
const PLAN = sandbox.VANTA_TOUR_PLAN;

test('the Savanna Rise tour is one self-contained page with its three homes', () => {
  assert.equal(inline.length, 9, 'the same nine parts as the first tour');
  assert.deepStrictEqual(Array.from(DATA.order), ['2bed', '3bedc', '3bedl']);
  assert.equal(DATA.project.slug, 'savanna-rise');
  assert.equal(DATA.project.name, 'Savanna Rise Apartments');
  assert.equal(DATA.project.address, 'Plot 30, Princess Anne Drive, Bugolobi, Kampala');
  assert.equal(DATA.project.developer, 'Yifan Investment Limited');
  assert.match(html, /<title>Savanna Rise Apartments · 3D tour \| makaug\.com<\/title>/);
  assert.match(html, /<h1 id="w-name">Savanna Rise Apartments<\/h1>/);
  assert.match(html, /qs\.get\('home'\) : '2bed'/, 'the 2 bedroom home opens first');
  for (const key of DATA.order) {
    assert.match(html, new RegExp(`data-home="${key}" data-t="short\\.${key}"`), `a button for ${key}`);
    assert.match(html, new RegExp(`'home\\.${key}':`), `a name for ${key}`);
    assert.ok(DATA.project.units[key] && DATA.project.units[key].priceUsd > 0, `a price for ${key}`);
  }
  assert.doesNotMatch(html, /Vanta House|vanta-house|Naguru|Blackstone|1bhk|2bhk|3bhk/, 'nothing of the first project is left on the page');
  const outside = [...html.matchAll(/https?:\/\/[^"'\s)<]+/g)].map((match) => match[0]).filter((url) => !/^https:\/\/makaug\.com\//.test(url));
  assert.deepStrictEqual(outside, [], 'nothing is loaded from, or linked to, another site');
  assert.doesNotMatch(html, /(?:\+?256|\b0)7\d{8}\b/, 'no phone number');
  assert.doesNotMatch(html, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/, 'no email address');
  assert.ok(html.length < 400 * 1024, 'the page stays small enough for a phone connection');
});

test('each Savanna Rise home is sound: doors in walls, every room reached, a clear walk', () => {
  const expected = {
    '2bed': { beds: 2, rooms: ['living', 'yard', 'dsq', 'dsqwc', 'bath', 'master', 'bed2', 'bath2', 'balcony'] },
    '3bedc': { beds: 3, rooms: ['living', 'master', 'bath1', 'bath2', 'bedA', 'bath3', 'bedB', 'yard', 'dsq', 'dsqwc', 'balcony', 'sunroom'] },
    '3bedl': { beds: 3, rooms: ['living', 'dressing', 'mbath', 'master', 'bed2', 'bath4', 'bed3', 'bath3', 'bath2', 'yard', 'dsq', 'dsqwc', 'balcony', 'mbalc'] }
  };
  for (const key of DATA.order) {
    const home = DATA.homes[key];
    const plan = PLAN.buildPlan(home, DATA.PX_PER_M);
    assert.equal(home.beds, expected[key].beds);
    assert.deepStrictEqual(Array.from(home.rooms, (room) => room.id), expected[key].rooms, `${key}: the rooms of the developer's plan`);
    assert.deepStrictEqual(Array.from(plan.problems || []), [], `${key}: every door, window and sliding door sits in a wall`);
    assert.deepStrictEqual(Array.from(PLAN.checkTour(plan)), [], `${key}: the walk stays clear of walls and furniture`);
    assert.deepStrictEqual(Array.from(PLAN.unreachableRooms(plan)), [], `${key}: every room can be reached from the front door`);
    // Every home has its staff room with a toilet of its own: the "+1".
    assert.ok(plan.rooms.dsq && plan.rooms.dsqwc, `${key}: the staff room and its toilet`);
    const floor = Object.values(plan.rooms).reduce((total, room) => total + room.m2, 0);
    assert.ok(floor > home.sizeSqm * 0.8 && floor < home.sizeSqm * 1.02, `${key}: ${floor.toFixed(1)} m² of floor for a home sold as about ${home.sizeSqm} m²`);
    for (const node of home.tour) {
      if (node.say) assert.ok(DATA.say.en[key][node.say], `${key}: words for the stop "${node.say}"`);
    }
    assert.equal(Array.from(home.tour).filter((node) => node.stop).length >= 10, true, `${key}: the walk stops in the main rooms`);
  }
  // The measurements read from the developer's plan of the 2 bedroom home.
  const two = PLAN.buildPlan(DATA.homes['2bed'], DATA.PX_PER_M);
  assert.ok(Math.abs(two.rooms.master.m2 - 10.5) < 0.6, 'main bedroom about 3.7 m by 2.9 m');
  assert.ok(Math.abs(two.rooms.balcony.m2 - 6.4) < 0.6, 'balcony about 5.1 m by 1.2 m');
});

test('a picture on the WhatsApp relay is copied onto our storage, and only from the relay', async () => {
  const offPlan = require('../routes/off-plan');
  const relay = 'https://makaug-waha-bridge.onrender.com/media?p=abc&m=x&s=1';
  assert.equal(offPlan.onMediaRelay(relay), true);
  assert.equal(offPlan.onMediaRelay('https://media.makaug.com/off-plan/x/images/a.jpg'), false);
  assert.equal(offPlan.onMediaRelay('https://example.com/a.jpg'), false);
  assert.equal(offPlan.onMediaRelay('/assets/off-plan/savanna-rise/plan-2bed.jpg'), false);
  assert.equal(offPlan.onMediaRelay('not a url'), false);

  const calls = [];
  const store = async (url, options) => { calls.push({ url, options }); return `https://media.makaug.com/${options.keyPrefix}/${calls.length}.jpg`; };
  assert.equal(await offPlan.copyFromMediaRelay('https://example.com/a.jpg', {}, { store }), null, 'another site is never fetched');
  assert.equal(calls.length, 0);

  const development = {
    id: 'dev-1',
    images: [
      { url: relay, caption: 'The towers', kind: 'artist_impression' },
      { url: '/assets/off-plan/savanna-rise/plan-2bed.jpg', caption: 'Plan', kind: 'concept_plan' },
      { url: `${relay}2`, caption: 'The site', kind: 'construction_photo' }
    ],
    floor_plans: [{ url: 'https://media.makaug.com/off-plan/dev-1/floor-plans/a.jpg', caption: 'Plan', kind: 'floor_plan' }]
  };
  const moved = await offPlan.rehostDevelopmentMedia(development, { store });
  assert.equal(moved.moved, 2);
  assert.equal(moved.left, 0);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.options.allowedHosts.includes('makaug-waha-bridge.onrender.com')), 'the fetch is tied to the relay host');
  assert.ok(calls.every((call) => call.options.keyPrefix === 'off-plan/dev-1/images'));
  assert.match(moved.images[0].url, /^https:\/\/media\.makaug\.com\/off-plan\/dev-1\/images\//);
  assert.equal(moved.images[0].caption, 'The towers', 'the caption stays with its picture');
  assert.equal(moved.images[1].url, '/assets/off-plan/savanna-rise/plan-2bed.jpg', 'a picture of our own is left alone');
  assert.deepStrictEqual(moved.floor_plans, development.floor_plans);

  // A relay that no longer has the file: the link is kept, and counted.
  const failing = await offPlan.rehostDevelopmentMedia(development, { store: async () => { throw new Error('download failed: 404'); } });
  assert.equal(failing.moved, 0);
  assert.equal(failing.left, 2);
  assert.equal(failing.images[0].url, relay);

  const routes = read('routes/off-plan.js');
  assert.match(routes, /router\.post\('\/developments\/:id\/media\/rehost'/);
  assert.match(routes, /\(await copyFromMediaRelay\(url, storageOptions\)\) \|\| await prepareMediaUrlForStorage\(url, storageOptions\)/, 'a relay link given to the images or floor-plans route is copied too');
});

test('a film or a page among the documents is not shown as a PDF', () => {
  const client = read('assets/off-plan.js');
  const start = client.indexOf('function documentIcon(item)');
  assert.ok(start > 0);
  const source = client.slice(start, client.indexOf('function documentsMarkup(project)'));
  const documentIcon = new Function('clean', `${source}; return documentIcon;`)((value) => String(value == null ? '' : value).trim());
  assert.equal(documentIcon({ kind: 'video_link' }), 'fas fa-circle-play');
  assert.equal(documentIcon({ kind: 'link' }), 'fas fa-link');
  assert.equal(documentIcon({ kind: 'developer_guide' }), 'fas fa-file-pdf');
  assert.equal(documentIcon({}), 'fas fa-file-pdf');
  assert.match(client, /<i class="\$\{documentIcon\(item\)\}" aria-hidden="true"><\/i>/);
  assert.match(read('index.html'), /off-plan\.js\?v=20261229-off-plan-v22/, 'visitors get the new script');
});

test('the film script can make a full HD film of a Savanna Rise home', () => {
  const film = read('scripts/off-plan-tour-film.js');
  assert.match(film, /const WIDTH = Math\.max\(320, Math\.round\(Number\(process\.env\.WIDTH \|\| 1280\) \/ 2\) \* 2\);/);
  assert.match(film, /const HEIGHT = Math\.max\(180, Math\.round\(Number\(process\.env\.HEIGHT \|\| 720\) \/ 2\) \* 2\);/);
  for (const home of ['2bed', '3bedc', '3bedl']) assert.match(home, /^[a-z0-9]+$/, 'a home key the script accepts');
  for (const home of ['2bed', '3bedc', '3bedl']) assert.ok(fs.existsSync(path.join(root, 'assets', 'off-plan', 'savanna-rise', `plan-${home}.jpg`)), `the from-above picture of ${home}`);
});

test('a project of apartments is tagged apartments, never "House"', () => {
  const client = read('assets/off-plan.js');
  const start = client.indexOf('function projectTypeKey(value)');
  assert.notEqual(start, -1, 'the page has projectTypeKey');
  const end = client.indexOf('function localizedProjectType(value)', start);
  const source = client.slice(start, end);
  const projectTypeKey = new Function('clean', `${source}; return projectTypeKey;`)((value) => String(value == null ? '' : value).trim());
  // Savanna Rise: three apartments and a penthouse in an "apartment development".
  assert.equal(projectTypeKey('apartment development'), 'apartment');
  assert.equal(projectTypeKey('Duplex penthouse'), 'apartment');
  assert.equal(projectTypeKey('Penthouse'), 'apartment');
  assert.equal(projectTypeKey('Apartment'), 'apartment');
  assert.equal(projectTypeKey('Studio flat'), 'apartment');
  // What it said before stays.
  assert.equal(projectTypeKey('Townhouse'), 'townhouse');
  assert.equal(projectTypeKey('Townhouse estate'), 'townhouse');
  assert.equal(projectTypeKey('mixed use'), 'mixed');
  assert.equal(projectTypeKey('House'), 'house');
  assert.equal(projectTypeKey('Bungalow'), 'house');
  assert.equal(projectTypeKey(''), 'house');
  assert.match(client, /unitTypes\.every\(\(type\) => \/apartment\|flat\|duplex\|studio\|penthouse\|condo\/i\.test\(type\)\)/);
});
