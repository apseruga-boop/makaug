'use strict';
/**
 * Records one staff how-to video on a LOCAL copy of the desk (practice data only).
 *   node scripts/staff-howto/record.js <video-id> [--dry]
 * Needs: the app running at HOWTO_BASE (default http://127.0.0.1:5291) on a practice
 * database, Chrome (CHROME_PATH) and the voice clips from `render.js tts <id>`.
 * Writes <HOWTO_BUILD>/<id>/raw.webm and timeline.json for render.js.
 * Never point this at makaug.com: it signs in, clicks and saves like a person would.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const VIDEOS = require('./videos');

const BASE = process.env.HOWTO_BASE || 'http://127.0.0.1:5291';
const BUILD = process.env.HOWTO_BUILD || '/tmp/howto/build';
const PASSWORD = process.env.HOWTO_PASSWORD || 'scratch-demo-pass-1';
if (/makaug\.com/i.test(BASE)) { console.error('Local practice copy only.'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => a + Math.random() * (b - a);

// A visible mouse pointer with a ring on each click, drawn inside the page so the recording shows it.
function cursorScript() {
  const add = () => {
    if (document.getElementById('__howto_cursor')) return;
    const c = document.createElement('div');
    c.id = '__howto_cursor';
    c.style.cssText = 'position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;transform:translate(-200px,-200px);transition:none';
    c.innerHTML = '<svg width="28" height="28" viewBox="0 0 28 28"><path d="M4 2 L4 22 L9.5 17 L13 25 L16.5 23.5 L13 15.8 L20.5 15.8 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const ring = document.createElement('div');
    ring.id = '__howto_ring';
    ring.style.cssText = 'position:fixed;left:0;top:0;width:40px;height:40px;margin:-20px 0 0 -20px;border-radius:50%;border:3px solid #f59e0b;background:rgba(245,158,11,.25);z-index:2147483646;pointer-events:none;opacity:0;transform:scale(.4)';
    document.documentElement.appendChild(ring);
    document.documentElement.appendChild(c);
    let x = -200; let y = -200;
    document.addEventListener('mousemove', (e) => { x = e.clientX; y = e.clientY; c.style.transform = `translate(${x - 4}px,${y - 2}px)`; }, true);
    window.__howtoRing = () => {
      ring.style.left = x + 'px'; ring.style.top = y + 'px';
      ring.animate([{ opacity: 1, transform: 'scale(.4)' }, { opacity: 0, transform: 'scale(1.4)' }], { duration: 550, easing: 'ease-out' });
    };
    document.addEventListener('mousedown', () => window.__howtoRing(), true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
}

function helpers(page, state) {
  const loc = (t) => (typeof t === 'string' ? page.locator(t).first() : t);
  const h = {
    page, BASE,
    wait: (ms) => sleep(ms),
    async show(target) {
      const l = loc(target);
      await l.waitFor({ state: 'attached', timeout: 20000 });
      await l.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' }));
      await sleep(650);
      return l;
    },
    async moveTo(target, { dx = 0, dy = 0 } = {}) {
      const l = await h.show(target);
      const b = await l.boundingBox();
      if (!b) throw new Error('not on screen: ' + target);
      const x = b.x + Math.min(b.width / 2, 60) + dx; const y = b.y + b.height / 2 + dy;
      const steps = Math.max(12, Math.round(Math.hypot(x - state.x, y - state.y) / 18));
      await page.mouse.move(x, y, { steps });
      state.x = x; state.y = y;
      await sleep(rnd(180, 320));
      return l;
    },
    // Moves there, shows the press, then clicks the element itself (screens that redraw
    // every second can swallow a raw mouse click between press and release).
    async click(target, opts = {}) {
      const l = await h.moveTo(target, opts);
      if (opts.mouseOnly) { await page.mouse.down(); await sleep(90); await page.mouse.up(); } else {
        await page.evaluate(() => window.__howtoRing && window.__howtoRing()).catch(() => {});
        await sleep(90);
        await l.evaluate((el) => el.click());
      }
      await sleep(opts.after == null ? 700 : opts.after);
      return l;
    },
    async type(target, text, { clear = false, delay = [55, 120] } = {}) {
      const l = await h.click(target, { after: 250, mouseOnly: true });
      await l.focus();
      if (clear) { await l.fill(''); }
      for (const ch of String(text)) { await page.keyboard.type(ch); await sleep(rnd(delay[0], delay[1]) + (ch === ' ' ? 40 : 0)); }
      await sleep(350);
      return l;
    },
    async select(target, value) { const l = await h.click(target, { after: 300, mouseOnly: true }); await l.selectOption(value); await sleep(500); return l; },
    async scroll(dy, steps = 10) { for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, dy / steps); await sleep(30); } await sleep(500); },
    async go(sdPage) {
      await h.click(`[data-sd-go="${sdPage}"]`, { after: 300 });
      await sleep(2500);
    },
    text: (t) => page.locator(`:is(button,a,label,summary):visible`, { hasText: t }).first()
  };
  return h;
}

async function signIn(browser, email, vp, kind) {
  const ctx = await browser.newContext({ viewport: vp });
  const page = await ctx.newPage();
  const king = kind === 'admin';
  await page.goto(BASE + (king ? '/login?next=%2Fadmin' : '/login?next=%2Fstaff-dashboard'), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  await page.locator(king ? 'input[placeholder="admin@makaug.com"]:visible' : 'input[placeholder*="moderator email"]:visible').first().fill(email);
  await page.locator('input[type=password]:visible').first().fill(PASSWORD);
  await page.locator('button:visible', { hasText: /^Sign in$/ }).first().click();
  await page.waitForURL(/staff-dashboard|king|admin/, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(4000);
  const state = await ctx.storageState();
  await ctx.close();
  return state;
}

async function main() {
  const id = process.argv[2];
  const dry = process.argv.includes('--dry');
  const v = VIDEOS.find((x) => x.id === id);
  if (!v) throw new Error('Unknown video: ' + id + '. One of: ' + VIDEOS.map((x) => x.id).join(', '));
  const dir = path.join(BUILD, id);
  fs.mkdirSync(dir, { recursive: true });
  const durs = JSON.parse(fs.readFileSync(path.join(dir, 'voice.json'), 'utf8'));
  const vp = v.viewport || { width: 1280, height: 720 };
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const storageState = v.login ? await signIn(browser, v.login, vp, v.loginKind) : undefined;
  if (v.prepare) await v.prepare({ BASE, dir });
  const ctx = await browser.newContext({ viewport: vp, storageState, recordVideo: dry ? undefined : { dir, size: vp }, deviceScaleFactor: 1, isMobile: Boolean(v.mobile), hasTouch: Boolean(v.mobile) });
  await ctx.addInitScript(cursorScript);
  // Live notes listen to the microphone; a recording has no voice to hear, so they stay off.
  if (!v.keepSpeech) await ctx.addInitScript(() => { try { window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; } catch (e) { /* read-only */ } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('dialog', (d) => d.accept().catch(() => {}));
  const state = { x: vp.width / 2, y: vp.height / 2 };
  const h = helpers(page, state);
  await page.goto(BASE + (v.start || '/staff-dashboard'), { waitUntil: 'domcontentloaded' });
  if (v.setup) await v.setup(h); else await sleep(6000);
  await page.mouse.move(state.x, state.y);
  const timeline = { id, trim: (Date.now() - t0) / 1000, steps: [] };
  for (let i = 0; i < v.steps.length; i++) {
    const s = v.steps[i];
    const start = (Date.now() - t0) / 1000;
    try { if (s.run) await s.run(h); } catch (e) { console.log(`step ${i + 1} failed: ${e.message.split('\n')[0]}`); timeline.failed = true; }
    const need = (durs[i] || 0) + (s.pad == null ? 0.7 : s.pad);
    const spent = (Date.now() - t0) / 1000 - start;
    if (spent < need) await sleep((need - spent) * 1000);
    timeline.steps.push({ start, end: (Date.now() - t0) / 1000, cap: s.cap });
    if (dry) await page.screenshot({ path: path.join(dir, `dry-${i + 1}.png`) });
  }
  await sleep(1200);
  timeline.end = (Date.now() - t0) / 1000;
  const video = page.video();
  await ctx.close();
  if (video) { const p = await video.path(); fs.renameSync(p, path.join(dir, 'raw.webm')); }
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(timeline, null, 1));
  await browser.close();
  console.log(id, 'recorded', (timeline.end - timeline.trim).toFixed(1) + 's', timeline.failed ? 'WITH FAILED STEPS' : 'ok');
}
main().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
