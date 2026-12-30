'use strict';

/**
 * 28 and 29 Dec 2026: a seller sent the same designed flyer twice, with no
 * caption: "1 ACRE FOR SALE" in white and yellow on green, the place in green
 * on a yellow panel, "PRICE: 250 MILLION" in white on red, over an aerial
 * photo. Only plain white words were read off a picture, so its place was
 * lost, and he was not understood either time.
 *
 * The flyer below is drawn here, with a made-up place.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const sharp = require('sharp');

const ocr = require('../services/videoCaptionOcrService');
const { __test: route } = require('../routes/whatsapp');

const W = 1024;
const H = 1294;

/** Trees, soil and water, as a drone sees them. */
async function aerial(seed = 7) {
  let state = seed;
  const random = () => { state = (state * 1103515245 + 12345) & 0x7fffffff; return state / 0x7fffffff; };
  const w = Math.round(W / 6);
  const h = Math.round(H / 6);
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const water = Math.sin(x / 23 + 1.3) + Math.cos(y / 31) > 0.35;
      const n = random() * 70;
      const colour = water ? [10 + n * 0.3, 70 + n * 0.7, 110 + n * 0.6]
        : (random() > 0.45 ? [40 + n, 80 + n, 30 + n * 0.5] : [130 + n, 105 + n, 75 + n * 0.8]);
      for (let c = 0; c < 3; c += 1) raw[(y * w + x) * 3 + c] = colour[c];
    }
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).resize(W, H, { kernel: 'cubic' }).png().toBuffer();
}

async function flyer() {
  const font = 'font-family="Inter, DejaVu Sans, Arial, sans-serif" font-weight="800"';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect x="128" y="18" rx="46" width="770" height="260" fill="#0c3d1c" stroke="#ffe11a" stroke-width="6"/>
    <text x="512" y="140" ${font} font-size="120" fill="#fff" text-anchor="middle">2 ACRES</text>
    <text x="512" y="252" ${font} font-size="100" fill="#ffd60a" text-anchor="middle">FOR SALE</text>
    <rect x="194" y="272" rx="40" width="638" height="122" fill="#ffd60a"/>
    <text x="550" y="326" ${font} font-size="42" fill="#0c3d1c" text-anchor="middle">Wakiso, Garuga,</text>
    <text x="550" y="376" ${font} font-size="42" fill="#0c3d1c" text-anchor="middle">Near the lake</text>
    <rect x="30" y="858" rx="44" width="330" height="90" fill="#0c3d1c" stroke="#ffe11a" stroke-width="4"/>
    <text x="110" y="920" ${font} font-size="44" fill="#fff">Titled</text>
    <path d="M30 1190 L120 1092 L900 1092 L994 1190 L900 1288 L120 1288 Z" fill="#e10600" stroke="#ffe11a" stroke-width="6"/>
    <text x="512" y="1142" ${font} font-size="46" fill="#fff" text-anchor="middle">PRICE:</text>
    <text x="512" y="1254" ${font} font-size="104" fill="#fff" text-anchor="middle">180 MILLION</text></svg>`;
  return sharp(await aerial()).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 82 }).toBuffer();
}

const tesseract = (() => {
  try { execFileSync(process.env.TESSERACT_PATH || 'tesseract', ['--version'], { stdio: 'ignore' }); return true; } catch (_error) { return false; }
})();

test('a flyer\'s panels come out as black words on white, and a photo with none has nothing to read', async () => {
  const page = await ocr.posterPanelsForOcr(await flyer());
  assert.ok(page, 'the panels are found');
  const { data, info } = await sharp(page).greyscale().raw().toBuffer({ resolveWithObject: true });
  assert.ok(data.every((value) => value === 0 || value === 255), 'black and white only');
  const ink = data.reduce((sum, value) => sum + (value ? 0 : 1), 0) / data.length;
  assert.ok(ink > 0.02 && ink < 0.35, `words, not blocks or the trees: ${ink.toFixed(3)}`);
  assert.ok(info.height > 600, 'every panel is on the page');
  assert.equal(await ocr.posterPanelsForOcr(await sharp(await aerial(99)).jpeg().toBuffer()), null, 'trees and water only');
  const sky = await sharp({ create: { width: 900, height: 700, channels: 3, background: { r: 150, g: 190, b: 230 } } }).jpeg().toBuffer();
  assert.equal(await ocr.posterPanelsForOcr(sky), null, 'a plain sky');
});

test('the flyer is read whole: what it is, where, and the price', { skip: tesseract ? false : 'no tesseract here' }, async () => {
  const url = `data:image/jpeg;base64,${(await flyer()).toString('base64')}`;
  const deadline = Date.now() + 60000;
  const read = await ocr.readPosterWords(url, { deadline, panels: true });
  const advert = route.advertFromPosterReadings(read.readings, {});
  assert.ok(advert && !advert.incomplete, read.text);
  assert.equal(advert.facts.listingType, 'land');
  assert.equal(advert.facts.price, 180000000);
  assert.equal(advert.facts.locationPatch.area, 'Garuga');
  assert.equal(advert.facts.locationPatch.district, 'Wakiso');
});

test('once the panels say it all, the photo behind them is not read; words read before the time ran out still count', async () => {
  const url = `data:image/jpeg;base64,${(await flyer()).toString('base64')}`;
  const read = [];
  const recognize = async (file, options) => {
    const name = file.split('/').pop().replace('.png', '');
    read.push([name, options.layout || '6']);
    return name === 'panels' ? '2 ACRES\nFOR SALE\nWakiso, Garuga,\nTitled\nPRICE:\n180 MILLION' : '2 ACRES\n180 MILLION';
  };
  const whole = (text) => /Garuga/.test(text) && /180 MILLION/.test(text);
  const full = await ocr.readPosterWords(url, { deadline: Date.now() + 20000, panels: true, enough: whole, deps: { recognize } });
  assert.deepEqual(read, [['panels', '4'], ['isolated', '6']]);
  assert.match(full.readings[0], /Titled/, 'a word on a panel of its own is kept');
  assert.equal(full.readings.length, 2);

  let calls = 0;
  const slow = async () => {
    calls += 1;
    if (calls > 1) throw Object.assign(new Error('process timed out'), { code: 'OCR_TIMEOUT' });
    return '2 ACRES\nFOR SALE\nWakiso, Garuga,\nPRICE:\n180 MILLION';
  };
  const partial = await ocr.readPosterWords(url, { deadline: Date.now() + 20000, panels: true, deps: { recognize: slow } });
  assert.equal(partial.readings.length, 1);
  assert.match(partial.text, /Garuga/);
});
