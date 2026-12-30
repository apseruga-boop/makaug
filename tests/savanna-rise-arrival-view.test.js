const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'assets/off-plan/savanna-rise/tour.html'), 'utf8');

test('every Savanna Rise room has a clear arrival view inside that room on mobile and desktop', () => {
  const ctx = vm.createContext({ console });
  ctx.window = ctx;
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  for (const script of scripts.slice(0, 3)) vm.runInContext(script[1], ctx);
  const start = html.indexOf('    // Choose a clear standing spot near one side of the room');
  const end = html.indexOf("    window.addEventListener('message'", start);
  assert.ok(start > 0 && end > start);
  const D = ctx.VANTA_TOUR_DATA;
  ctx.PL = ctx.VANTA_TOUR_PLAN;
  ctx.G = ctx.VANTA_TOUR_GUIDE;
  ctx.PX = D.PX_PER_M;
  ctx.BODY = 5;
  vm.runInContext(html.slice(start, end) + '\nthis.arrivalView = arrivalView;', ctx);

  for (const [width, height] of [[390, 844], [1440, 900]]) {
    ctx.innerWidth = width; ctx.innerHeight = height;
    for (const [key, home] of Object.entries(D.homes)) {
      const plan = ctx.PL.buildPlan(home, D.PX_PER_M);
      ctx.cur = { plan, home, X: v => v / D.PX_PER_M, Z: v => v / D.PX_PER_M };
      for (const id of Object.keys(plan.rooms)) {
        const view = ctx.arrivalView(id);
        const name = key + '/' + id + ' at ' + width + 'px';
        assert.ok(view, name);
        assert.equal(plan.roomAt(view.p[0], view.p[1]), id, name);
        assert.ok(plan.canStand(view.p[0], view.p[1], 6), name);
        assert.ok(Number.isFinite(view.yaw), name);
        // The camera faces forwards, into an open part of the room.
        const x = view.p[0] + Math.sin(view.yaw) * 5;
        const y = view.p[1] - Math.cos(view.yaw) * 5;
        assert.equal(plan.roomAt(x, y), id, name);
      }
    }
  }
});

test('the walk-around keeps one location label on desktop', () => {
  const css = fs.readFileSync(path.join(root, 'assets/off-plan.css'), 'utf8');
  assert.match(css, /\.off-plan-uv-panel\[data-tab="walk"\] \.off-plan-uv-foot-here\{visibility:hidden\}/);
  assert.match(html, /var view = arrivalView\(msg\.room\);\s+if \(view\) \{[\s\S]*?fly = null;[\s\S]*?setPose\(poseWalk\(walk\)\)/);
});
