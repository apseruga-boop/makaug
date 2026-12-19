const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { splitSqlStatements } = (() => {
  // splitSqlStatements is internal to scripts/migrate.js; re-implement the same check via loading is not exported,
  // so simply assert the file parses into statements using the runner's exported behaviour indirectly.
  return {};
})();
const { normalizeSocialLinks } = require('../utils/agentSocialLinks');

const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '302_seed_verified_agent_social_links.sql'), 'utf8');
const rollback = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'rollback-302-verified-agent-social-links.sql'), 'utf8');

const EXPECTED = {
  'MKA-AG-8504867': { tiktok: 'https://www.tiktok.com/@kimulirealtor256' },
  'MKA-AG-4745562': { x: 'https://x.com/arafat_kiy29178' },
  'MKA-AG-0605699': { youtube: 'https://www.youtube.com/@KakxtheRealest', x: 'https://x.com/prixkakxbonifac', facebook: 'https://www.facebook.com/kakxpropertyagency' },
  'MKA-AG-6967927': { tiktok: 'https://www.tiktok.com/@yourrealestateguy256' },
  'MKA-AG-9193789': { x: 'https://x.com/KaganziVicent' },
  'MKA-AG-0219868': { tiktok: 'https://www.tiktok.com/@canomeorealestate' },
  'MKA-AG-6518560': { tiktok: 'https://www.tiktok.com/@realtorjonathan1', youtube: 'https://www.youtube.com/@RealtorJonathan-e5s' },
  'MKA-AG-5282286': { tiktok: 'https://www.tiktok.com/@quickwayauctions', youtube: 'https://www.youtube.com/@quickwayauctioneers', facebook: 'https://www.facebook.com/p/Quickway-Auctioneers-Court-Bailiffs-61582088197643/', x: 'https://x.com/QuickwayAuction', website: 'https://quickwayauctioneersandcourtbailiffs.com/' },
  'MKA-AG-3731468': { tiktok: 'https://www.tiktok.com/@sudahome.and.land', youtube: 'https://www.youtube.com/@sudahomeandland' },
  'MKA-AG-4607577': { tiktok: 'https://www.tiktok.com/@iguana.realtors' },
  'MKA-AG-8690735': { x: 'https://x.com/MosesNsubuga19' }
};

function seeds() {
  const out = {};
  const re = /\('(MKA-AG-\d+)', '(\{[^']*\})'::jsonb\)/g;
  let m;
  while ((m = re.exec(sql))) out[m[1]] = JSON.parse(m[2]);
  return out;
}

test('migration 302 seeds exactly the 11 verified agents', () => {
  assert.deepEqual(seeds(), EXPECTED);
  assert.equal(Object.keys(EXPECTED).length, 11);
});

test('migration 302 has 18 social links plus the Quickway website', () => {
  let social = 0;
  let website = 0;
  for (const links of Object.values(seeds())) {
    for (const k of Object.keys(links)) (k === 'website' ? website++ : social++);
  }
  assert.equal(social, 18);
  assert.equal(website, 1);
});

test('every seeded URL survives the public profile sanitizer unchanged', () => {
  for (const links of Object.values(seeds())) {
    assert.deepEqual(normalizeSocialLinks({ social_links: links }), links);
  }
});

test('excluded and unverified agents are not seeded', () => {
  assert.ok(!Object.keys(seeds()).includes('MKA-AG-3956234'));
  assert.ok(!sql.includes('sfk_realestates'));
  assert.ok(!Object.keys(seeds()).includes('MKA-AG-5489336'));
});

test('only social_links is written, missing keys only, existing values win', () => {
  const update = sql.slice(sql.indexOf('UPDATE agents'));
  assert.match(update, /SET social_links = seed\.links \|\| COALESCE\(a\.social_links, '\{\}'::jsonb\)/);
  assert.doesNotMatch(update, /SET[\s\S]*\b(full_name|status|email|phone)\s*=/);
  assert.match(update, /WHERE a\.makaug_agent_number = seed\.makaug_agent_number/);
  assert.match(sql, /ON CONFLICT \(agent_id\) DO NOTHING/);
});

test('rollback restores the backed-up social_links', () => {
  assert.match(rollback, /SET social_links = b\.previous_social_links/);
  assert.match(rollback, /agent_social_seed_20261219_backup/);
});
