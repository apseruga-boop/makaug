const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../config/database');
const staff = require('../routes/staff');

test('dashboard load queries share a few DB connections; other staff queries are not queued behind them', async () => {
  const { staffQuery, STAFF_DASHBOARD_DB_CONCURRENCY } = staff._dashboardLane;
  const original = db.getClient;
  let open = 0;
  let peakDashboard = 0;
  const order = [];
  db.getClient = async () => {
    open += 1;
    return {
      async query(sql) {
        if (/^select/i.test(sql)) {
          if (sql.includes('dash')) peakDashboard = Math.max(peakDashboard, open);
          await new Promise((r) => setTimeout(r, 40));
          order.push(sql);
        }
        return { rows: [{ ok: 1 }] };
      },
      release() { open -= 1; }
    };
  };
  try {
    const dashboard = Array.from({ length: 12 }, (_, i) => staffQuery(`SELECT dash ${i}`, [], { timeoutMs: 1000, label: `staff_panel_${i}` }));
    const reports = staffQuery('SELECT reports', [], { timeoutMs: 1000, label: 'staff_reports' });
    await Promise.all([...dashboard, reports]);
    assert.ok(peakDashboard <= STAFF_DASHBOARD_DB_CONCURRENCY + 1, `peak ${peakDashboard}`);
    assert.ok(order.indexOf('SELECT reports') < 4, 'reports ran in the first wave, not after the dashboard');
    assert.equal(staff._dashboardLane.staffDashboardDbLane.active, 0);
  } finally {
    db.getClient = original;
  }
});

test.after(async () => { await db.pool?.end?.().catch(() => {}); });
