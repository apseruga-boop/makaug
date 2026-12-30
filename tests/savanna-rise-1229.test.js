'use strict';

/**
 * Savanna Rise Apartments, Bugolobi (29 Dec 2026): the second off-plan project
 * with a 3D tour, built from the developer's dimensioned floor plans.
 *
 * - The tour page carries its homes as data: the 2 bedroom, the two 3 bedroom
 *   types, and the duplex penthouse as its two floors. The checks run that data
 *   the way the page does: every door sits in a wall between two rooms, every
 *   room can be reached, and the guided walk never crosses a wall or a piece of
 *   furniture.
 * - The penthouse is one home on two floors: the walk carries on up the stairs,
 *   and the film script makes one film of both floors.
 * - Outside the windows is Bugolobi in 3D, not a painted sheet.
 * - Full screen works on a computer and on a phone, in the tour and for a film
 *   on the project page.
 * - The project went live with seven pictures that all pointed at the WhatsApp
 *   media relay: pictures added by a relay link are copied onto our storage now,
 *   and the ones already there can be moved.
 * - A film to watch is not shown with the PDF sign.
 * - The film script can make a full HD film.
 *
 * 30 Dec 2026: the project's agent asked for our pictures of the floor plans to
 * come off and sent the developer's own. The homes in the tour are now the same
 * way round as those plans, with the entrance hall the plans draw (tests at the
 * end).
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

test('the Savanna Rise tour is one self-contained page with its homes', () => {
  assert.equal(inline.length, 9, 'the same nine parts as the first tour');
  assert.deepStrictEqual(Array.from(DATA.order), ['2bed', '3bedc', '3bedl', 'penthouse', 'penthouseup']);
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
  // The prices the developer's sales contact gave on 29 Dec 2026, when he corrected the first ones.
  assert.deepStrictEqual(['2bed', '3bedc', '3bedl', 'penthouse'].map((key) => DATA.project.units[key].priceUsd), [136000, 187000, 240000, 365000]);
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
    '3bedc': { beds: 3, rooms: ['living', 'hall', 'kitchen', 'master', 'bath1', 'bedA', 'bath2', 'bedB', 'bath3', 'yard', 'dsq', 'dsqwc', 'balcony', 'sunroom'] },
    '3bedl': { beds: 3, rooms: ['living', 'hall', 'kitchen', 'dressing', 'mbath', 'master', 'bed2', 'bath4', 'bed3', 'bath3', 'bath2', 'yard', 'dsq', 'dsqwc', 'balcony', 'mbalc'] }
  };
  for (const key of Object.keys(expected)) {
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

test('the duplex penthouse is one home on two floors: one walk, one film', () => {
  const lower = DATA.homes.penthouse;
  const upper = DATA.homes.penthouseup;
  const rooms = {
    penthouse: ['living', 'stair', 'dressing', 'mbath', 'master', 'bed2', 'bath4', 'bed3', 'bath3', 'bath2', 'yard', 'dsq', 'dsqwc', 'balcony', 'mbalc'],
    penthouseup: ['landing', 'bath5', 'dressing', 'bed4', 'terrace', 'deck', 'ebalc']
  };
  const plans = {};
  for (const key of ['penthouse', 'penthouseup']) {
    const home = DATA.homes[key];
    const plan = plans[key] = PLAN.buildPlan(home, DATA.PX_PER_M);
    assert.deepStrictEqual(Array.from(home.rooms, (room) => room.id), rooms[key], `${key}: the rooms of the developer's plan`);
    assert.deepStrictEqual(Array.from(plan.problems || []), [], `${key}: every door, window and sliding door sits in a wall`);
    assert.deepStrictEqual(Array.from(PLAN.checkTour(plan)), [], `${key}: the walk stays clear of walls and furniture`);
    assert.deepStrictEqual(Array.from(PLAN.unreachableRooms(plan)), [], `${key}: every room can be reached`);
    for (const node of home.tour) if (node.say) assert.ok(DATA.say.en[key][node.say], `${key}: words for the stop "${node.say}"`);
    assert.equal(home.beds, 4);
    assert.equal(home.sizeSqm, 241);
    assert.equal(DATA.project.units[key].priceUsd, 365000);
    assert.equal(home.style, 'luxury', 'it opens in the style its film was made in');
  }
  // The lower floor is the 3 bedroom Type L floor with the stairs added: three bedrooms and the staff room.
  assert.ok(plans.penthouse.rooms.master && plans.penthouse.rooms.bed2 && plans.penthouse.rooms.bed3 && plans.penthouse.rooms.dsq);
  assert.ok(Array.from(lower.items).some((item) => item.t === 'stairs'), 'a flight of stairs on the lower floor');
  assert.ok(Array.from(upper.items).some((item) => item.t === 'stairwell'), 'and the opening they come up through');
  const lastStop = Array.from(lower.tour).filter((node) => node.stop).pop();
  assert.equal(lastStop.zone, 'stair', 'the lower floor\'s walk ends at the stairs');
  // The top floor: the fourth bedroom with its bathroom and dressing room, and the roof terraces.
  assert.ok(plans.penthouseup.rooms.bed4.m2 > 14 && plans.penthouseup.rooms.bath5 && plans.penthouseup.rooms.dressing);
  assert.ok(plans.penthouseup.rooms.terrace.m2 + plans.penthouseup.rooms.deck.m2 > 80, 'a roof terrace and a dining deck');
  assert.ok(Array.from(upper.items).some((item) => item.t === 'tub'), 'the bath the plan draws upstairs');
  assert.equal(Array.from(upper.openings).filter((opening) => opening.k === 'door' && opening.type === 'glass').length, 1, 'a glazed door onto the terrace');
  assert.match(html, /if \(op\.type === 'glass'\) \{/, 'the page can draw a glazed door');
  // The floors stand at the height of the tower's top two floors; the other homes take the page's ninth-floor view.
  assert.equal(lower.height, 36);
  assert.equal(upper.height, 39.3);
  assert.equal(DATA.homes['2bed'].height, undefined);
  assert.match(html, /sky\.fit\(0, 0, cur\.radius, cur\.home\.glazing, cur\.home\.height\);/);

  // One walk: at the stairs the guided tour carries on upstairs.
  assert.equal(lower.next, 'penthouseup');
  assert.equal(upper.next, undefined);
  assert.match(html, /if \(cur\.home\.next && D\.homes\[cur\.home\.next\] && state\.tourT >= cur\.tour\.total\) \{ setHome\(cur\.home\.next\); startTour\(\); hint\('hint\.upstairs'\); return true; \}/);
  assert.match(html, /'hint\.upstairs': 'Up the stairs, to the top floor\.'/);
  assert.match(html, /'hint\.upstairs': 'Tunapanda ngazi, hadi ghorofa ya juu\.'/);
  // One film: the script asks the page for the floor above, films it after the lower floor's walk, and dips to black between.
  assert.match(html, /info: function \(\) \{ return \{ home: state\.home, next: cur\.home\.next && D\.homes\[cur\.home\.next\] \? cur\.home\.next : null,/);
  const film = read('scripts/off-plan-tour-film.js');
  assert.match(film, /if \(info\.next\) \{/);
  assert.match(film, /const first = upper \? info\.total : info\.total \+ info\.rise \+ ORBIT_SECONDS;/, 'the lower floor is on screen for its walk only');
  assert.match(film, /const total = upper \? first \+ upper\.total \+ upper\.rise \+ ORBIT_SECONDS : first;/);
  assert.match(film, /if \(upper\) fs\.writeFileSync\(cutFile, first\.toFixed\(3\)\); else if \(fs\.existsSync\(cutFile\)\) fs\.unlinkSync\(cutFile\);/, 'a one-floor film never keeps an old cut');
  assert.match(film, /fade=t=out:st=\$\{\(cut - 0\.4\)\.toFixed\(3\)\}:d=0\.4:enable=/, 'a dip to black where the floor changes');
  assert.match(film, /const want = upper && time >= first \? upper\.home : home;/);
});

test('outside the windows is Bugolobi in 3D: streets, houses, flats and trees, with the hills where they lie', () => {
  assert.match(html, /function makeTown\(lite\) \{/);
  assert.match(html, /this\.town = makeTown\(!!opts\.lite\); this\.town\.group\.position\.y = -30; this\.outdoor\.add\(this\.town\.group\);/);
  assert.match(html, /\{ shadowSize: LOW \? 1024 : 2048, pool: LOW \? 4 : 6, lite: LOW \}/, 'a phone gets the lighter neighbourhood');
  assert.match(html, /this\.town\.tint\(st\.pano, \[st\.horizon\[0\] \* 0\.8, st\.horizon\[1\] \* 0\.88, st\.horizon\[2\] \* 0\.86\], st\.lamp\);/, 'it follows the time of day, and its windows light after dark');
  assert.match(html, /var drop = -\(height \|\| 30\); this\.land\.position\.y = drop; this\.lights\.position\.y = drop \+ 0\.2; this\.haze\.position\.y = drop \+ 0\.4; this\.town\.group\.position\.y = drop;/);
  // Built with the page's own seeded numbers, so every visitor and every film sees the same streets.
  const start = html.indexOf('function makeTown(lite) {');
  const town = html.slice(start, html.indexOf('var DOME_VERT = ', start));
  assert.match(town, /var rnd = C\.rng\(2030\)/);
  assert.doesNotMatch(town, /Math\.random\(/);
  assert.match(town, /var house = function \(/);
  assert.match(town, /var flats = function \(/);
  assert.match(town, /new T\.InstancedMesh\(crown\(detail\)/, 'the trees are drawn as one mesh');
  assert.match(town, /the tower's own plot sits beside a road, never under one/);
  // The skyline as it lies from Bugolobi: the bay to the south-east, the city to the west-north-west.
  assert.match(html, /g\.fillRect\(0, hz - 7, W \* 0\.2, 9\); g\.fillRect\(W \* 0\.955, hz - 7, W \* 0\.045, 9\);/);
  assert.match(html, /Math\.pow\(\(x \/ W - 0\.69\) \/ 0\.05, 2\)/);
  assert.match(html, /new T\.CircleGeometry\(1200, 64\), new T\.MeshBasicMaterial\(\{ map: landTexture\(false\) \}\)/, 'the land runs on to the haze');
});

test('full screen works on a computer and on a phone, in the tour and for a film on the page', () => {
  // The tour: the button shows on every screen, and falls back where the browser cannot give the page the screen.
  assert.doesNotMatch(html, /#btn-full \{ display: none !important; \}/, 'no longer hidden on a phone held upright');
  assert.doesNotMatch(html, /else full\.hidden = true;/);
  assert.match(html, /var ask = root\.requestFullscreen \|\| root\.webkitRequestFullscreen, done;/);
  assert.match(html, /if \(!ask\) \{ fsPlain\(\); return; \}/, 'an iPhone: the tour clears its own bars away');
  assert.match(html, /var fsPlain = function \(\) \{ document\.body\.classList\.add\('wide'\); fsMark\(\); if \(window\.innerHeight > window\.innerWidth\) hint\('hint\.turn'\); \};/);
  assert.match(html, /screen\.orientation\.lock\('landscape'\)/, 'an Android phone turns on its side');
  assert.match(html, /body\.wide #chip, body\.wide #homes, body\.wide #btn-contact, body\.wide #btn-close, body\.wide #btn-view, body\.wide #btn-panel, body\.wide #panel \{ display: none !important; \}/);
  assert.match(html, /'hint\.turn': 'Turn your phone on its side for the widest view\.'/);
  assert.match(html, /'hint\.turn': 'Geuza simu yako upande ili kuona kwa upana zaidi\.'/);

  // A film on the project page: a Full screen button on each walkthrough card.
  const client = read('assets/off-plan.js');
  assert.match(client, /<button type="button" class="off-plan-walk-button" onclick="offPlanVideoFullscreen\(this\)"><i class="fas fa-expand"><\/i>\$\{escapeHtml\(homesText\('fullScreen'\)\)\}<\/button>/);
  assert.match(client, /fullScreen: 'Full screen'/);
  assert.match(client, /fullScreen: 'Sikuliini yonna'/);
  assert.match(client, /fullScreen: 'Skrini nzima'/);
  assert.match(client, /Object\.assign\(window, \{[^}]*offPlanVideoFullscreen,/);
  const start = client.indexOf('function offPlanVideoFullscreen(button)');
  const offPlanVideoFullscreen = new Function(`${client.slice(start, client.indexOf('function constructionDiaryMarkup(project)', start))}; return offPlanVideoFullscreen;`)();
  const card = (video) => ({ closest: (selector) => { assert.equal(selector, '.off-plan-walk-card, .off-plan-video-card'); return { querySelector: () => video }; } });
  const fake = (extra) => {
    const calls = [];
    const listeners = {};
    const video = Object.assign({
      calls, listeners, playsInline: true, attributes: { playsinline: '' }, readyState: 0,
      play() { calls.push('play'); return Promise.resolve(); },
      removeAttribute(name) { delete this.attributes[name]; },
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(name, handler) { listeners[name] = handler; }
    }, extra);
    return video;
  };
  // A computer, or an Android phone: the video takes the screen and plays.
  const desktop = fake({ requestFullscreen() { this.calls.push('requestFullscreen'); return Promise.reject(new Error('denied')); } });
  offPlanVideoFullscreen(card(desktop));
  assert.deepStrictEqual(desktop.calls, ['requestFullscreen', 'play'], 'a refusal is swallowed, and the film still plays');
  const safari = fake({ webkitRequestFullscreen() { this.calls.push('webkitRequestFullscreen'); } });
  offPlanVideoFullscreen(card(safari));
  assert.deepStrictEqual(safari.calls, ['webkitRequestFullscreen', 'play']);
  // An iPhone, the film already loaded: its own player opens.
  const iphone = fake({ readyState: 1, webkitEnterFullscreen() { this.calls.push('webkitEnterFullscreen'); } });
  offPlanVideoFullscreen(card(iphone));
  assert.deepStrictEqual(iphone.calls, ['webkitEnterFullscreen', 'play']);
  // An iPhone, the film not loaded yet: it is started without "play in the page", which opens the player, and put back after.
  const cold = fake({ webkitEnterFullscreen() { this.calls.push('webkitEnterFullscreen'); } });
  offPlanVideoFullscreen(card(cold));
  assert.deepStrictEqual(cold.calls, ['play']);
  assert.equal(cold.playsInline, false);
  assert.equal('playsinline' in cold.attributes, false);
  cold.listeners.webkitendfullscreen();
  assert.equal(cold.playsInline, true);
  assert.equal(cold.attributes.playsinline, '');
  // No film on the card, or no card: nothing happens.
  assert.doesNotThrow(() => offPlanVideoFullscreen({ closest: () => ({ querySelector: () => null }) }));
  assert.doesNotThrow(() => offPlanVideoFullscreen({ closest: () => null }));
  assert.doesNotThrow(() => offPlanVideoFullscreen(null));
  // On the whole screen the film is shown whole, never cropped to a tall phone.
  const css = read('assets/off-plan.css');
  assert.match(css, /\.off-plan-walk-video video:fullscreen\{object-fit:contain;background:#000\}/);
  assert.match(css, /\.off-plan-walk-video video:-webkit-full-screen\{object-fit:contain;background:#000\}/);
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
  const source = client.slice(start, client.indexOf('// The film', start));
  const documentIcon = new Function('clean', `${source}; return documentIcon;`)((value) => String(value == null ? '' : value).trim());
  assert.equal(documentIcon({ kind: 'video_link' }), 'fas fa-circle-play');
  assert.equal(documentIcon({ kind: 'link' }), 'fas fa-link');
  assert.equal(documentIcon({ kind: 'developer_guide' }), 'fas fa-file-pdf');
  assert.equal(documentIcon({}), 'fas fa-file-pdf');
  assert.match(client, /<i class="\$\{documentIcon\(item\)\}" aria-hidden="true"><\/i>/);
  assert.match(read('index.html'), /off-plan\.js\?v=20261230-off-plan-v24/, 'visitors get the new script');
});

test('the film script can make a full HD film of a Savanna Rise home', () => {
  const film = read('scripts/off-plan-tour-film.js');
  assert.match(film, /const WIDTH = Math\.max\(320, Math\.round\(Number\(process\.env\.WIDTH \|\| 1280\) \/ 2\) \* 2\);/);
  assert.match(film, /const HEIGHT = Math\.max\(180, Math\.round\(Number\(process\.env\.HEIGHT \|\| 720\) \/ 2\) \* 2\);/);
  for (const home of ['2bed', '3bedc', '3bedl', 'penthouse', 'penthouseup']) assert.match(home, /^[a-z0-9]+$/, 'a home key the script accepts');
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

test('a YouTube film plays in a box on the project page; social links wear their own marks', () => {
  const client = read('assets/off-plan.js');
  const cut = (from, to) => { const start = client.indexOf(from); assert.ok(start > 0, from); return client.slice(start, client.indexOf(to, start)); };
  const clean = (value) => String(value == null ? '' : value).trim();
  const escapeHtml = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const youTubeId = new Function('clean', `${cut('function youTubeId(url)', '// One of a project')}; return youTubeId;`)(clean);
  assert.equal(youTubeId('https://www.youtube.com/watch?v=abcdefghijk'), 'abcdefghijk');
  assert.equal(youTubeId('https://youtube.com/watch?feature=share&v=abcdefghijk&t=3'), 'abcdefghijk');
  assert.equal(youTubeId('https://youtu.be/abcdefghijk?si=xyz'), 'abcdefghijk');
  assert.equal(youTubeId('https://m.youtube.com/shorts/abcdefghijk'), 'abcdefghijk');
  assert.equal(youTubeId('https://www.youtube.com/embed/abcdefghijk'), 'abcdefghijk');
  assert.equal(youTubeId('https://www.youtube.com/live/abcdefghijk'), 'abcdefghijk');
  // Not a film: a channel, another site that only mentions YouTube, our own file.
  assert.equal(youTubeId('https://www.youtube.com/@somechannel'), '');
  assert.equal(youTubeId('https://example.com/watch?v=abcdefghijk'), '');
  assert.equal(youTubeId('https://youtube.com.example.com/watch?v=abcdefghijk'), '');
  assert.equal(youTubeId('/assets/off-plan/vanta-house/construction-update-2026-11.mp4'), '');
  assert.equal(youTubeId('javascript:alert(1)//youtu.be/abcdefghijk'), '');

  const projectVideoMarkup = new Function('clean', 'escapeHtml', 'localizedItemText', 'youTubeId', `${cut('function projectVideoMarkup(video)', 'function documentsMarkup(project)')}; return projectVideoMarkup;`)(clean, escapeHtml, (item, field) => clean(item && item[field]), youTubeId);
  const tube = projectVideoMarkup({ url: 'https://www.youtube.com/watch?v=abcdefghijk', caption: 'A look round <the site>' });
  assert.match(tube, /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/abcdefghijk\?rel=0&amp;playsinline=1"/, "YouTube's own player, on our page");
  assert.match(tube, /allowfullscreen/);
  assert.match(tube, /loading="lazy"/);
  assert.match(tube, /<i class="fab fa-youtube off-plan-youtube-mark"/);
  assert.match(tube, /A look round &lt;the site&gt;/, 'the caption is escaped');
  assert.doesNotMatch(tube, /<a |target=/, 'no link away from the page');
  const own = projectVideoMarkup({ url: '/assets/off-plan/savanna-rise/tour-2bed.mp4', poster_url: '/assets/off-plan/savanna-rise/tour-2bed-poster.jpg', caption: 'Walkthrough' });
  assert.match(own, /<video controls preload="metadata" playsinline poster="\/assets\/off-plan\/savanna-rise\/tour-2bed-poster\.jpg" src="\/assets\/off-plan\/savanna-rise\/tour-2bed\.mp4">/);
  assert.doesNotMatch(own, /iframe/);
  assert.match(client, /\$\{projectVideos\.map\(projectVideoMarkup\)\.join\(''\)\}/);

  const documentIcon = new Function('clean', `${cut('function documentIcon(item)', '// The film')}; return documentIcon;`)(clean);
  assert.equal(documentIcon({ kind: 'link', url: 'https://www.instagram.com/some_project/' }), 'fab fa-instagram');
  assert.equal(documentIcon({ kind: 'link', url: 'https://web.facebook.com/someproject' }), 'fab fa-facebook-f');
  assert.equal(documentIcon({ kind: 'link', url: 'https://www.tiktok.com/@someproject' }), 'fab fa-tiktok');
  assert.equal(documentIcon({ kind: 'video_link', url: 'https://youtu.be/abcdefghijk' }), 'fab fa-youtube');
  assert.equal(documentIcon({ kind: 'link', url: 'https://notinstagram.com.example.org/x' }), 'fas fa-link');
  assert.equal(documentIcon({ kind: 'link', url: 'https://example.com/' }), 'fas fa-link');

  const css = read('assets/off-plan.css');
  assert.match(css, /\.off-plan-youtube \{[^}]*aspect-ratio: 16 \/ 9/);
  assert.match(css, /\.off-plan-youtube iframe \{[^}]*width: 100%/);
  assert.match(read('index.html'), /off-plan\.css\?v=20261230-off-plan-v10/);
});

// ------------------------------------------------ the developer's own floor plans, 30 Dec 2026

/* The size of each plan picture and where the home's outer corner stands on it, in pixels, read
 * from the measurements printed on the plan: [width, height, x of the corner, y, pixels a metre]. */
const PICTURES = {
  '2bed': [974, 759, 45.5, 59, 73.7],
  '3bedc': [768, 758, 44, 22, 48.64],
  '3bedl': [768, 758, 36.5, 29.5, 48.65]
};

test('the floor plans on the page are the developer\'s own, and ours are gone', () => {
  const folder = path.join(root, 'assets', 'off-plan', 'savanna-rise');
  const files = fs.readdirSync(folder);
  assert.deepStrictEqual(files.filter((name) => /^plan-/.test(name)), [], 'no picture of ours is offered as a floor plan');
  const viewer = read('assets/off-plan-unit-viewer.js');
  for (const key of Object.keys(PICTURES)) {
    const jpeg = fs.readFileSync(path.join(folder, `floor-plan-${key}.jpg`));
    // the size written in the picture itself
    let at = 2, size = null;
    while (at < jpeg.length && !size) {
      const marker = jpeg[at + 1];
      if (marker >= 0xc0 && marker <= 0xc3) size = [jpeg.readUInt16BE(at + 7), jpeg.readUInt16BE(at + 5)];
      at += 2 + jpeg.readUInt16BE(at + 2);
    }
    assert.deepStrictEqual(size, PICTURES[key].slice(0, 2), `${key}: the picture's size`);
    assert.ok(viewer.includes(`img: P + 'floor-plan-${key}.jpg', w: ${size[0]}, h: ${size[1]}, rooms: [`), `${key}: the viewer shows it`);
  }
  assert.doesNotMatch(viewer, /plan-penthouse/, 'the penthouse shows no plan until the developer sends one');
  assert.match(viewer, /var listed = \(currentProject && Array\.isArray\(currentProject\.floor_plans\)/, 'the project\'s own list of plans decides');
  assert.match(viewer, /if \(!entry\) return null;/);
  assert.match(read('assets/off-plan.js'), /off-plan-unit-viewer\.js\?v=3'/, 'visitors get the new viewer');
});

test('every pin on a floor plan stands in the same room of the walk-around, so the two are the same way round', () => {
  const viewer = read('assets/off-plan-unit-viewer.js');
  const start = viewer.indexOf("  var P = '/assets/off-plan/savanna-rise/';");
  const ctx = vm.createContext({});
  vm.runInContext(`${viewer.slice(start, viewer.indexOf('  // The plan picture for one floor of a home', start))}\nthis.UNITS = UNITS;`, ctx);
  const UNITS = ctx.UNITS;
  assert.deepStrictEqual(Object.keys(UNITS), ['2bed', '3bedc', '3bedl', 'penthouse']);
  for (const key of Object.keys(PICTURES)) {
    const [w, h, x0, y0, scale] = PICTURES[key];
    const plan = PLAN.buildPlan(DATA.homes[key], DATA.PX_PER_M);
    const pins = UNITS[key].plans[0].rooms;
    assert.deepStrictEqual(Array.from(pins, (pin) => pin[0]).sort(), Object.keys(plan.rooms).sort(), `${key}: a pin for every room`);
    for (const [id, name, left, top] of pins) {
      const x = (left / 100 * w - x0) / scale, y = (top / 100 * h - y0) / scale;
      assert.equal(plan.roomAt(x * DATA.PX_PER_M, y * DATA.PX_PER_M), id, `${key}: "${name}" at ${x.toFixed(2)} m, ${y.toFixed(2)} m`);
      assert.equal(name, plan.rooms[id].name, `${key}: the plan and the walk-around call ${id} the same`);
    }
  }
  // The penthouse: its rooms are buttons, floor by floor.
  for (const floor of UNITS.penthouse.plans) {
    assert.equal(floor.img, undefined);
    assert.deepStrictEqual(Array.from(floor.rooms, (room) => room[0]).sort(), Array.from(DATA.homes[floor.home].rooms, (room) => room.id).sort());
  }
});

test('the 3 bedroom homes start in the entrance hall the plans draw, and every bedroom has its own bathroom', () => {
  for (const key of ['3bedc', '3bedl']) {
    const home = DATA.homes[key];
    const plan = PLAN.buildPlan(home, DATA.PX_PER_M);
    const joins = (a, b) => plan.openings.some((op) => op.rooms && op.rooms.includes(a) && op.rooms.includes(b) && (op.k === 'door' || op.k === 'slider'));
    assert.ok(joins('hall', 'living') && joins('hall', 'kitchen'), `${key}: the hall opens to the living room and to the kitchen`);
    const front = plan.openings.filter((op) => op.shut && op.rooms.includes('hall'));
    assert.deepStrictEqual(Array.from(front, (op) => op.type).sort(), ['entry', 'lift'], `${key}: the front door and the lift both open into it`);
    assert.equal(home.tour[0].zone, 'hall', `${key}: the walk starts there`);
    assert.match(DATA.say.en[key].home, /It starts in an entrance hall of its own\.$/);
  }
  const c = PLAN.buildPlan(DATA.homes['3bedc'], DATA.PX_PER_M);
  const joinsC = (a, b) => c.openings.some((op) => op.rooms && op.rooms.includes(a) && op.rooms.includes(b));
  assert.ok(joinsC('master', 'bath1') && joinsC('bedA', 'bath2') && joinsC('bedB', 'bath3'));
  assert.ok(!joinsC('living', 'bath2'), 'bathroom 2 is bedroom 2\'s, not off the passage');
  assert.match(html, /if \(op\.type === 'lift'\) \{/, 'the page can draw lift doors');
  // The balconies are on the side the plans draw them: the right-hand side of the 3 bedroom homes, the bottom of the 2 bedroom.
  assert.ok(c.rooms.balcony.centre[0] > c.rooms.living.centre[0]);
  const l = PLAN.buildPlan(DATA.homes['3bedl'], DATA.PX_PER_M);
  assert.ok(l.rooms.balcony.centre[0] > l.rooms.living.centre[0] && l.rooms.dsq.centre[0] < l.rooms.kitchen.centre[0]);
  const two = PLAN.buildPlan(DATA.homes['2bed'], DATA.PX_PER_M);
  assert.ok(two.rooms.yard.centre[0] > two.rooms.master.centre[0] && two.rooms.balcony.centre[1] > two.rooms.living.centre[1]);
});
