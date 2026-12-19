'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const { normalizeAgentDisplayName, isHandleLikeAgentName } = require('../utils/agentDisplayName');
const { sanitizeSocialUrl, normalizeSocialLinks, parseSocialLinksPatch, mergeAgentSocialFields } = require('../utils/agentSocialLinks');
const { publicAgentPayload } = require('../utils/publicListingPayload');
const { buildAgentPublicSummary, composeAgentBio, AGENT_BIO_EN_TEMPLATES } = require('../services/agentPublicProfileService');
const { classifyBlackboardAgent, buildBlackboardPayload, updateBlackboardAgent, HOW_TO_STEPS, MONDAY_CALLING_SCRIPT } = require('../services/staffBlackboardService');

const ALL_NON_EN_LANGS = ['lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];

test('agent display-name normalization cleans messy names while preserving brand acronyms', () => {
  assert.equal(normalizeAgentDisplayName('eeelijapaul'), 'Eeelijapaul');
  assert.equal(normalizeAgentDisplayName('Jonathan wassajja'), 'Jonathan Wassajja');
  assert.equal(normalizeAgentDisplayName('IGUANA REALTORS'), 'Iguana Realtors');
  assert.equal(normalizeAgentDisplayName('𝗕𝗘𝗡 kiwanuka'), 'Ben Kiwanuka');
  assert.equal(normalizeAgentDisplayName('carol'), 'Carol');
  assert.equal(normalizeAgentDisplayName('Segawa Frederick Kevin SFK'), 'Segawa Frederick Kevin SFK');
  assert.equal(normalizeAgentDisplayName('DAAD Home'), 'DAAD Home');
  assert.equal(normalizeAgentDisplayName('  john_mukasa  '), 'John Mukasa');
  assert.equal(normalizeAgentDisplayName('sarah.nakato'), 'Sarah Nakato');
  assert.equal(normalizeAgentDisplayName("o'brien estates ltd"), "O'Brien Estates Ltd");
  assert.equal(normalizeAgentDisplayName("Kampala Homes LLC"), "Kampala Homes LLC");
  assert.equal(normalizeAgentDisplayName('  iHomes UG  ', { verified: true }), 'iHomes UG');

  assert.equal(isHandleLikeAgentName('eeelijapaul'), true);
  assert.equal(isHandleLikeAgentName('carol'), true);
  assert.equal(isHandleLikeAgentName('𝗕𝗘𝗡 kiwanuka'), true);
  assert.equal(isHandleLikeAgentName('@kampala_agent99'), true);
  assert.equal(isHandleLikeAgentName('Francis Isabirye'), false);
  assert.equal(isHandleLikeAgentName('Blue Wave Property'), false);
});

test('personalized agent bio names the agent, includes real counts, and translates cleanly across all 9 site languages', () => {
  const sampleListings = [
    ...Array.from({ length: 12 }, (_, i) => ({
      listing_type: 'sale', property_type: 'house', district: 'Wakiso',
      area: i < 4 ? 'Bulenga' : (i < 8 ? 'Buloba' : 'Wakiso Town'),
      price: (57 + i * 45) * 1e6, price_period: 'once', bedrooms: i % 2 === 0 ? 3 : 4,
      title_type: 'Private Mailo', description: 'Self-contained family home', extra_fields: {}
    })),
    ...Array.from({ length: 6 }, (_, i) => ({
      listing_type: 'land', property_type: 'land', district: 'Wakiso',
      area: i < 3 ? 'Kitende' : 'Kyengera',
      price: (27 + i * 50) * 1e6, price_period: 'once', bedrooms: null,
      title_type: 'Land Title', description: 'Titled plot', extra_fields: {}
    })),
    { listing_type: 'commercial', property_type: 'commercial', district: 'Mityana', area: 'Myanzi', price: 85e6, price_period: 'once', bedrooms: null, extra_fields: {} },
    { listing_type: 'rent', property_type: 'house', district: 'Wakiso', area: 'Bulenga', price: 9500000, price_period: 'mo', bedrooms: 4, extra_fields: {} }
  ];

  const summary = buildAgentPublicSummary(
    { id: 'ee-1', full_name: 'eeelijapaul', company_name: 'eeelijapaul', bio: null },
    sampleListings
  );

  assert.equal(summary.bio_source, 'generated');
  assert.match(summary.bio_display, /^Eeelijapaul is a property agent on makaug with 20 live listings/);
  assert.match(summary.bio_display, /Bulenga/);
  assert.match(summary.bio_display, /Most of Eeelijapaul's properties are for sale/);
  assert.match(summary.bio_display, /To view a property with Eeelijapaul, book a viewing or request a callback directly on makaug\./);
  assert.equal(composeAgentBio(summary.bio_parts, AGENT_BIO_EN_TEMPLATES), summary.bio_display);

  for (const lang of ALL_NON_EN_LANGS) {
    const pack = JSON.parse(fs.readFileSync('assets/i18n/site-' + lang + '.json', 'utf8'));
    const translated = composeAgentBio(summary.bio_parts, pack.templates);
    assert.ok(translated && translated.length > 60, lang + ' bio must compose cleanly');
    assert.match(translated, /Eeelijapaul/, lang + ' bio must include agent name');
    assert.match(translated, /20/, lang + ' bio must include live listing count');
    assert.match(translated, /Bulenga/, lang + ' bio must keep area names');
    assert.doesNotMatch(translated, /\{[a-z_]+\}/i, lang + ' bio must not contain raw template placeholders');
    assert.notEqual(translated, summary.bio_display, lang + ' bio must be translated, not English');
    if (lang === 'ar') assert.match(translated, /[\u0600-\u06FF]/, 'Arabic bio must use Arabic script');
    if (lang === 'am') assert.match(translated, /[\u1200-\u137F]/, 'Amharic bio must use Ethiopic script');
  }
});

test('social media links sanitize, normalize, merge, and reject unsafe schemes', () => {
  assert.equal(sanitizeSocialUrl('javascript:alert(1)', 'facebook'), '');
  assert.equal(sanitizeSocialUrl('data:text/html,hi', 'website'), '');
  assert.equal(sanitizeSocialUrl('@makaug_agent', 'instagram'), 'https://www.instagram.com/makaug_agent');
  assert.equal(sanitizeSocialUrl('@eeelijapaul', 'tiktok'), 'https://www.tiktok.com/@eeelijapaul');
  assert.equal(sanitizeSocialUrl('facebook.com/bluewaveug', 'facebook'), 'https://facebook.com/bluewaveug');
  assert.equal(sanitizeSocialUrl('https://linkedin.com/in/kimuli', 'linkedin'), 'https://linkedin.com/in/kimuli');

  const normalized = normalizeSocialLinks({
    social_links: { facebook: 'https://facebook.com/test', tiktok: '@testagent', website: 'example.co.ug' }
  });
  assert.deepEqual(normalized, {
    facebook: 'https://facebook.com/test',
    tiktok: 'https://www.tiktok.com/@testagent',
    website: 'https://example.co.ug/'
  });

  const patch = parseSocialLinksPatch(
    { social_links: { facebook: '', instagram: '@new_ig', linkedin: 'not a valid url!!' } },
    { facebook: 'https://facebook.com/old', tiktok: 'https://www.tiktok.com/@keep' }
  );
  assert.equal(patch.hasUpdate, true);
  assert.deepEqual(patch.invalid, ['linkedin']);
  assert.equal(patch.links.facebook, undefined);
  assert.equal(patch.links.tiktok, 'https://www.tiktok.com/@keep');
  assert.equal(patch.links.instagram, 'https://www.instagram.com/new_ig');

  const pub = publicAgentPayload({
    id: 'a-1',
    full_name: '𝗕𝗘𝗡 kiwanuka',
    facebook_url: 'https://facebook.com/legacy',
    social_links: { facebook: 'https://facebook.com/updated', instagram: 'https://instagram.com/ben' }
  });
  assert.equal(pub.full_name, 'Ben Kiwanuka');
  assert.equal(pub.display_name, 'Ben Kiwanuka');
  assert.equal(pub.facebook_url, 'https://facebook.com/updated');
  assert.equal(pub.instagram_url, 'https://instagram.com/ben');
  assert.equal(mergeAgentSocialFields({ social_links: { x: '@makaug' } }).x_url, 'https://x.com/makaug');
});

test('Notification Blackboard classifies, prioritizes, filters, and updates agents cleanly', async () => {
  const sampleRows = [
    { id: '11111111-1111-4111-8111-111111111111', full_name: 'eeelijapaul', company_name: 'eeelijapaul', makaug_agent_number: 'MKA-AG-5489336', live_listings: 55, has_nin: false, has_id_doc: false, social_links: {} },
    { id: '22222222-2222-4222-8222-222222222222', full_name: 'Francis Isabirye', company_name: 'Francis Isabirye', makaug_agent_number: 'MKA-AG-6835341', live_listings: 427, has_nin: false, has_id_doc: false, social_links: {} },
    { id: '33333333-3333-4333-8333-333333333333', full_name: 'Complete Agent', company_name: 'Complete Realty', makaug_agent_number: 'MKA-AG-9999999', live_listings: 10, has_nin: true, has_id_doc: true, social_links: { facebook: 'https://facebook.com/complete' } }
  ];

  const ee = classifyBlackboardAgent(sampleRows[0]);
  assert.equal(ee.display_name, 'Eeelijapaul');
  assert.equal(ee.missing_id, true);
  assert.equal(ee.missing_real_name, true);
  assert.equal(ee.missing_socials, true);

  const payload = buildBlackboardPayload(sampleRows, { filter: 'all' });
  assert.equal(payload.summary.total_agents, 3);
  assert.equal(payload.summary.missing_id_count, 2);
  assert.equal(payload.summary.missing_real_name_count, 1);
  assert.equal(payload.summary.missing_socials_count, 2);
  assert.equal(payload.summary.needs_attention_count, 2);
  assert.equal(payload.agents[0].display_name, 'Francis Isabirye');
  assert.equal(payload.agents[1].display_name, 'Eeelijapaul');
  assert.ok(HOW_TO_STEPS.length >= 4);
  assert.match(MONDAY_CALLING_SCRIPT.full_text, /National ID/i);
  assert.match(MONDAY_CALLING_SCRIPT.full_text, /social media/i);
  assert.match(MONDAY_CALLING_SCRIPT.full_text, /building marketing content/i);

  const namesOnly = buildBlackboardPayload(sampleRows, { filter: 'missing_real_name' });
  assert.equal(namesOnly.agents.length, 1);
  assert.equal(namesOnly.agents[0].display_name, 'Eeelijapaul');

  let capturedParams = null;
  const mockDb = {
    query: async (sql, params) => {
      if (sql.startsWith('SELECT')) {
        return { rows: [{ id: sampleRows[0].id, full_name: 'eeelijapaul', company_name: 'eeelijapaul', nin: null, makaug_agent_number: 'MKA-AG-5489336', verified_badge: false, has_id_doc: false, social_links: {} }] };
      }
      capturedParams = params;
      return {
        rows: [{
          id: sampleRows[0].id,
          full_name: 'Elijah Paul',
          company_name: 'Elijah Paul Homes',
          makaug_agent_number: 'MKA-AG-5489336',
          verified_badge: false,
          has_nin: true,
          has_id_doc: false,
          social_links: JSON.parse(params[5])
        }]
      };
    }
  };
  const updated = await updateBlackboardAgent(mockDb, sampleRows[0].id, {
    full_name: 'Elijah Paul',
    company_name: 'Elijah Paul Homes',
    nin: 'CM900123456789',
    social_links: { tiktok: '@eeelijapaul', facebook: 'https://facebook.com/elijahpaulhomes' }
  }, { actor: 'Zam' });

  assert.equal(updated.display_name, 'Elijah Paul');
  assert.equal(updated.has_nin, true);
  assert.equal(updated.missing_real_name, false);
  assert.equal(updated.missing_socials, false);
  assert.equal(updated.tiktok_url, 'https://www.tiktok.com/@eeelijapaul');
  assert.equal(capturedParams[3], 'CM900123456789');
});
