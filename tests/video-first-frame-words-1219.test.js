'use strict';

/**
 * 18 Dec 2026, 12:35 in Kampala: a broker sent five videos with their adverts
 * written on the picture ("munyonyo mulungu hse at 120m shs. 50 by 80 ft") and
 * no caption. All five went onto the plot he had described before them, and
 * three of the properties were never saved. On 14 Dec another agent's fifteen
 * videos ("House for sale at kawanda city plot 50by50-62m") went the same way.
 *
 * The WhatsApp bridge sends each captionless video's first frame. When an
 * agent's video shows a whole advert there (a type, a place and a price), it
 * is read as the video's caption, the moderator is told to check the figures
 * against the video, and the agent is told where the details came from.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');

const ocr = require('../services/videoCaptionOcrService');
const whatsapp = require('../routes/whatsapp');
const route = whatsapp.__test;

const AGENT_DATA = {
  whatsapp_employee_intake: true,
  whatsapp_agent_self_intake: true,
  property_batch_mode: 'multiple',
  agent: { id: 'agent-test-1219', full_name: 'Test Broker', status: 'approved' }
};

test('a poster line drops the agent\'s number and puts a plot size\'s 5 and 0 back', () => {
  assert.strictEqual(ocr.readablePosterLines('SObyS0-62m-074253924'), '50by50-62m');
  assert.strictEqual(ocr.readablePosterLines('S50by50-62m-074.253924'), '50by50-62m');
  assert.strictEqual(ocr.readablePosterLines('by 100 ft. +256700000001'), 'by 100 ft.');
  assert.strictEqual(ocr.readablePosterLines('House for sale at Matugga plot «ff'), 'House for sale at Matugga plot ff');
  // Words are left alone, and scenery noise is not kept.
  assert.strictEqual(ocr.readablePosterLines('so by the road'), 'so by the road');
  assert.strictEqual(ocr.readablePosterLines('REE SEE SEER\n2 Weer wt,'), '');
});

test('a poster is read as one advert, its lines together', () => {
  const kawanda = route.advertFromPosterReadings(['House for sale at\nkawanda city plot\n50by50-62m'], AGENT_DATA);
  assert.ok(kawanda, 'the advert is read');
  assert.match(kawanda.text, /^House for sale at kawanda city plot/i, 'the house is kept with its plot');
  assert.strictEqual(kawanda.facts.listingType, 'sale');
  assert.strictEqual(Number(kawanda.facts.price), 62000000);
  assert.strictEqual(kawanda.facts.locationPatch.area, 'Kawanda');

  // A first line that names nothing is left off; the plot's own lines stay.
  const kasangati = route.advertFromPosterReadings(['Tule, tooo vsy\nHouse for sale at\nKasangati nangabo plot\n50by50-67m'], AGENT_DATA);
  assert.match(kasangati.text, /^House for sale at Kasangati/);
  assert.strictEqual(Number(kasangati.facts.price), 67000000);

  const plot = route.advertFromPosterReadings(['matugga kirolo kabaale\ntown plot with banana\nplantation at 7.5 m shs. 50\nby 100 ft.'], AGENT_DATA);
  assert.strictEqual(plot.text, 'matugga kirolo kabaale town plot with banana plantation at 7.5 m shs. 50 by 100 ft.');
  assert.strictEqual(plot.facts.listingType, 'land');
  assert.strictEqual(Number(plot.facts.price), 7500000);

  // The cleaner reading first; a muddled second one is not needed.
  const two = route.advertFromPosterReadings(['munyonyo mulungu hse at\n120m shs. 50 by 80 ft.', 'munyonyo mulungu hse at\n120m shs. 50.by 80.ft'], AGENT_DATA);
  assert.strictEqual(two.text, 'munyonyo mulungu hse at 120m shs. 50 by 80 ft.');

  // Two readings of one picture with two prices: which is right cannot be told.
  assert.strictEqual(route.advertFromPosterReadings([
    'House for safe at\nKasangati nangabo plot\n50by50 (7m',
    'House for sale at\nKasangati nangabo plot\n50by50-67m'
  ], AGENT_DATA), null);

  // Words that name no place, or no price, are not an advert.
  assert.strictEqual(route.advertFromPosterReadings(['Apartments for sale munyonyo.'], AGENT_DATA), null);
  assert.strictEqual(route.advertFromPosterReadings(['House for sale at was\n50by50-55m'], AGENT_DATA), null);
  assert.strictEqual(route.advertFromPosterReadings(['Ween neeees.\npada seers'], AGENT_DATA), null);
  assert.strictEqual(route.advertFromPosterReadings([], AGENT_DATA), null);
});

test('"hse" is a house, and a house on a measured plot priced in millions is for sale', () => {
  const hse = route.employeePropertyFacts('munyonyo mulungu hse at 120m shs. 50 by 80 ft.', AGENT_DATA);
  assert.strictEqual(hse.listingType, 'sale', 'not land');
  const kalasa = route.employeePropertyFacts('matugga kalasa house at 13.5m shs last price. on 105 by 35 ft.', AGENT_DATA);
  assert.strictEqual(kalasa.listingType, 'sale');
  assert.strictEqual(Number(kalasa.price), 13500000);
  assert.deepStrictEqual(route.employeePropertyMissing(kalasa), []);
  // Rent is still rent.
  const rent = route.employeePropertyFacts('house for rent in Kira on 50 by 100 ft at 1.5m per month', AGENT_DATA);
  assert.strictEqual(rent.listingType, 'rent');
});

test('the poster reader reads each picture twice and keeps the advert-like lines', async () => {
  const sharp = require('sharp');
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="360" height="640">
    <rect width="360" height="640" fill="#4f6b2f"/>
    <text x="20" y="300" font-family="DejaVu Sans, Arial" font-size="26" fill="#ffffff">munyonyo mulungu hse at</text>
    <text x="20" y="340" font-family="DejaVu Sans, Arial" font-size="26" fill="#ffffff">120m shs. 50 by 80 ft.</text>
  </svg>`);
  const jpeg = await sharp(svg).jpeg({ quality: 85 }).toBuffer();
  const dataUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  const seen = [];
  const read = await ocr.readPosterWords(dataUrl, {
    deps: {
      recognize: async (file) => {
        seen.push(file);
        return seen.length === 1
          ? 'munyonyo mulungu hse at\n120m shs. 50 by 80 ft. 0700000001\n2 Weer wt,'
          : 'ii ~ munyonyo mulungu hse at\n" 120m shs 50 by 80ft';
      }
    }
  });
  assert.strictEqual(seen.length, 2, 'the white words alone, then the picture as it is');
  assert.deepStrictEqual(read.readings[0].split('\n'), ['munyonyo mulungu hse at', '120m shs. 50 by 80 ft.']);
  assert.strictEqual(read.readings.length, 2);
  // Nothing is read from what is not a picture.
  assert.deepStrictEqual(await ocr.readPosterWords('data:text/plain;base64,aGVsbG8='), { text: '', readings: [] });
  assert.deepStrictEqual(await ocr.readPosterWords(''), { text: '', readings: [] });
});

let tesseractCli = false;
try { execFileSync('tesseract', ['--version'], { stdio: 'ignore' }); tesseractCli = true; } catch (_) { /* no OCR here */ }

test('white words on a field are read for real', { skip: !tesseractCli && 'tesseract is not installed here' }, async () => {
  const sharp = require('sharp');
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="576" height="1024">
    <rect width="576" height="1024" fill="#5d7f3a"/>
    <rect y="0" width="576" height="380" fill="#9ec3e6"/>
    <text x="30" y="520" font-family="DejaVu Sans, Arial" font-weight="bold" font-size="38" fill="#ffffff">munyonyo mulungu hse at</text>
    <text x="30" y="580" font-family="DejaVu Sans, Arial" font-weight="bold" font-size="38" fill="#ffffff">120m shs. 50 by 80 ft.</text>
  </svg>`);
  const jpeg = await sharp(svg).jpeg({ quality: 85 }).toBuffer();
  const read = await ocr.readPosterWords(`data:image/jpeg;base64,${jpeg.toString('base64')}`, {
    deps: { recognize: async (file) => execFileSync('tesseract', [file, 'stdout', '-l', 'eng', '--psm', '6', '--oem', '1'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) }
  });
  const advert = route.advertFromPosterReadings(read.readings, AGENT_DATA);
  assert.ok(advert, `an advert is read from: ${JSON.stringify(read.text)}`);
  assert.strictEqual(Number(advert.facts.price), 120000000);
  assert.strictEqual(advert.facts.locationPatch.area, 'Munyonyo');
  assert.strictEqual(advert.facts.listingType, 'sale');
});

test('only an agent\'s captionless video, with nothing waiting for it, is read', async () => {
  const service = require('../services/videoCaptionOcrService');
  const original = service.readPosterWords;
  let reads = 0;
  service.readPosterWords = async () => {
    reads += 1;
    return { text: 'House for sale at\nkawanda city plot\n50by50-62m', readings: ['House for sale at\nkawanda city plot\n50by50-62m'] };
  };
  const poster = 'data:image/jpeg;base64,/9j/AAAA';
  const session = (extra = {}) => ({ session_data: { ...AGENT_DATA, ...extra } });
  const ask = (overrides = {}) => route.captionFromVideoPoster({
    phone: '256700000419',
    session: session(),
    step: 'employee_property_media',
    metadata: { video_poster_data_url: poster, video_poster_readable: true, mime: 'video/mp4' },
    mediaType: 'video',
    ...overrides
  });
  try {
    const advert = await ask();
    assert.ok(advert, 'read');
    assert.match(advert.text, /^House for sale at kawanda city plot 50by50-62m/);
    assert.strictEqual(reads, 1);
    // The moderator's note comes from the same reading, once.
    assert.match(route.takePosterCaption('256700000419', `${advert.text} `), /kawanda city plot/);
    assert.strictEqual(route.takePosterCaption('256700000419', advert.text), '');

    // A description waiting for its photos takes the video, as before.
    assert.strictEqual(await ask({ session: session({ pending_property_caption: '3 bedroom house in Kira 300m' }) }), null);
    // A batch staff say is one property keeps every video.
    assert.strictEqual(await ask({ session: session({ whatsapp_agent_self_intake: false, property_batch_mode: 'single' }) }), null);
    // A photo, a picture too small to read, or no picture: nothing is read.
    assert.strictEqual(await ask({ mediaType: 'image/jpeg', metadata: { video_poster_data_url: poster, mime: 'image/jpeg' } }), null);
    assert.strictEqual(await ask({ metadata: { video_poster_data_url: poster, video_poster_readable: false, mime: 'video/mp4' } }), null);
    assert.strictEqual(await ask({ metadata: { mime: 'video/mp4' } }), null);
    // Somebody who is not posting, and is no agent, is left alone (no agent found).
    assert.strictEqual(await ask({ session: { session_data: {} }, step: 'main_menu' }), null);
    // Switched off.
    process.env.WHATSAPP_VIDEO_WORDS = 'off';
    assert.strictEqual(await ask(), null);
    delete process.env.WHATSAPP_VIDEO_WORDS;
    assert.strictEqual(reads, 1, 'nothing else was read');
  } finally {
    service.readPosterWords = original;
    delete process.env.WHATSAPP_VIDEO_WORDS;
  }
});

test('the inbound handler reads the first frame before anything else reads the message', () => {
  const source = require('node:fs').readFileSync(require.resolve('../routes/whatsapp'), 'utf8');
  const hook = source.indexOf('posterAdvert = await captionFromVideoPoster({');
  const logged = source.indexOf("...(posterAdvert ? { effectiveBodySource: posterAdvert.source || 'video_first_frame' } : {}),");
  const shortStay = source.indexOf('const shortStay = await shortStayWhatsapp.handleShortStayWhatsapp({');
  assert.ok(hook > 0 && logged > hook && shortStay > logged, 'read, logged as read, then handled');
  assert.match(source, /if \(posterAdvert\?\.text\) effectiveBody = posterAdvert\.text;/);
  assert.match(source, /if \(data\.last_create_from_video_words === true\) savedNotes\.push\(VIDEO_WORDS_SAVED_NOTE\);/);
});
