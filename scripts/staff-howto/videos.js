'use strict';
/**
 * The staff how-to videos, step by step: what the caption says, what the voice
 * says, and what the pointer does on the local practice desk. Logins are the
 * practice ones from the local seed (Grace Nakato, caller; Peter Okello, staff;
 * the local King). No real person, phone number or payment appears.
 */
const path = require('path');
const { execFileSync } = require('child_process');

const sql = (q) => execFileSync('psql', ['-q', '-h', process.env.HOWTO_PGHOST || '/tmp', '-p', process.env.HOWTO_PGPORT || '55601', '-U', 'postgres', process.env.HOWTO_PGDB || 'makaug_pay_scratch', '-Atc', q]).toString().trim();
const CALLER = 'ronald.demo@example.test'; // shown as Grace Nakato
const STAFF = 'peter.demo@example.test';
const KING = 'king.local@example.test';
const noCallbacks = () => sql("DELETE FROM call_attempts WHERE outcome = 'call_back' AND callback_at IS NOT NULL");
const noLeads = () => sql('DELETE FROM leads');
const callsOnly = () => { noCallbacks(); noLeads(); };

async function openCalling(h, task = 'Get new agents') {
  await h.go('calls');
  await h.click(h.text(task));
  await h.click(h.text('Start calling'), { after: 3500 });
}
async function skipPlan(h) {
  const later = h.page.locator('button:visible', { hasText: /^Later$/ });
  if (await later.count()) await h.click(later.first(), { after: 900 });
}

const ROOT = path.join(__dirname, '..', '..');
const PHOTOS = path.join(ROOT, 'assets', 'off-plan');
// A one-time setup link for the practice caller Brenda (never a real person), made the
// same way the King's "Send setup link" makes it.
function brendaSetupPath(base) {
  const code = `const db=require(${JSON.stringify(path.join(ROOT, 'config/database'))});(async()=>{const id=(await db.query("SELECT id FROM users WHERE email='brenda.demo@example.test'")).rows[0].id;const r=await require(${JSON.stringify(path.join(ROOT, 'services/callingExtras'))}).makeSetupLink(id,{actor:'King',origin:${JSON.stringify(base)}});console.log(r.url);await db.pool.end();})().catch(e=>{console.error(e.message);process.exit(1)})`;
  const url = execFileSync('node', ['-e', code], { env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL || 'postgres://postgres@127.0.0.1:55601/makaug_pay_scratch' } }).toString().trim().split('\n').pop();
  return url.replace(/^https?:\/\/[^/]+/, '');
}
const SAMPLE_SMS = 'You have received UGX 50000 from JANE AKELLO at 2026-12-06 09:30:16.  Fee: 250. Message: Till:27248497. Transaction ID: 45600000777. Your new balance: UGX 1,250,000.';

module.exports = [
  {
    id: 'making-a-call', login: CALLER, posterStep: 6, prepare: callsOnly,
    steps: [
      { cap: 'Making a call on the calling screen', say: 'This video shows you how to make a call on the calling screen.', run: (h) => h.moveTo('[data-sd-go="calls"]') },
      { cap: '1. Press Calls in the menu', say: 'First, press Calls in the menu on the left.', run: (h) => h.go('calls') },
      { cap: '2. Pick a task, for example Get new agents', say: 'Pick the job you want to do. For new agents, press Get new agents.', run: (h) => h.click(h.text('Get new agents')) },
      { cap: '3. Press Start calling', say: 'Then press Start calling. The calling screen opens, and your work time starts counting.', run: async (h) => { await h.click(h.text('Start calling'), { after: 3000 }); await skipPlan(h); } },
      { cap: '4. Read who you are calling and why', say: 'Now you see the name, the number, and why you are calling. Read it before you call.', run: async (h) => { await h.moveTo('[data-mkc-num] .mkc-big, a.mkc-call', { dy: -120 }).catch(() => {}); await h.scroll(160); } },
      { cap: '5. Press Call now', say: 'Press Call now. The company phone rings the number for you.', run: (h) => h.click('a.mkc-call', { mouseOnly: false }) },
      { cap: '6. They picked up? Press They answered', say: 'When they pick up, press They answered. If nobody picks up, press No answer.', run: (h) => h.click('[data-mkc-pick="0"]') },
      { cap: '7. Read the script, then tap their answer', say: 'Read the green script out loud. Then tap the answer they give you, and the next line appears.', run: async (h) => { await h.wait(1500); await h.click('[data-mkc-reply="0"]'); } },
      { cap: '8. Press End call when you finish', say: 'When you finish talking, press End call. Then you record what happened. There is a video for that too.', run: (h) => h.click('[data-mkc-end]', { after: 1500 }) }
    ]
  },
  {
    id: 'call-outcome', login: CALLER, posterStep: 4, prepare: callsOnly,
    setup: async (h) => { await h.wait(5000); await openCalling(h); await skipPlan(h); await h.click('a.mkc-call', { after: 600 }); await h.click('[data-mkc-pick="0"]', { after: 800 }); },
    steps: [
      { cap: 'Recording the outcome of a call', say: 'Every call you make ends with an outcome. This is how you record it.', run: (h) => h.moveTo('[data-mkc-end]') },
      { cap: '1. Press End call', say: 'When the call is over, press End call.', run: (h) => h.click('[data-mkc-end]', { after: 1500 }) },
      { cap: '2. Tap what happened', say: 'Now tap what happened. Here Esther asked us to call back tomorrow, so we press Call back.', run: async (h) => { await h.moveTo('[data-mkc-out="interested"]'); await h.click('[data-mkc-out="call_back"]', { after: 1000 }); } },
      { cap: '3. Pick when to call back', say: 'Pick when to call again. Tomorrow is one tap.', run: (h) => h.click('[data-mkc-quick="24h"]', { after: 900 }) },
      { cap: '4. Add a short note', say: 'Add a short note so the next person knows what was said. You can tap a ready note, or type your own.', run: async (h) => { if (await h.page.locator('[data-mkc-preset="0"]:visible').count()) await h.click('[data-mkc-preset="0"]', { after: 500 }); await h.type('textarea[data-mkc-note]', ' Wants to talk to his partner first.'); } },
      { cap: '5. Press Save & call next', say: 'Press Save and call next. The outcome is saved, and the next number opens.', run: (h) => h.click('[data-mkc-save]', { after: 3000 }) },
      { cap: 'Every call needs an outcome', say: 'Remember, every dialled call needs an outcome. If you close the screen without one, the desk asks you before you call again.', pad: 1.2 }
    ]
  },
  {
    id: 'pay-link', login: CALLER, posterStep: 3, prepare: callsOnly,
    steps: [
      { cap: 'Texting a pay link and checking MoMo', say: 'Some agents are approved but have not paid yet. This is how you help them pay.', run: (h) => h.moveTo('[data-sd-go="calls"]') },
      { cap: '1. Calls, then Get payments in', say: 'Press Calls, then pick Get payments in, and press Start calling.', run: async (h) => { await h.go('calls'); await h.click(h.text('Get payments in')); await h.click(h.text('Start calling'), { after: 3500 }); await skipPlan(h); } },
      { cap: '2. See what they owe', say: 'The green box shows what they owe and our MoMo merchant code.', run: (h) => h.moveTo('[data-mkc-paybox]') },
      { cap: '3. Press Text pay link', say: 'Press Text pay link. The message is ready for you to read.', run: (h) => h.click('[data-pay="link"]', { after: 2200 }) },
      { cap: '4. Press Text it (SMS) to send from the phone', say: 'Press Text it, and the message opens on the company phone. Check it, then send.', run: async (h) => { await h.moveTo('[data-pay-sms]'); await h.page.evaluate(() => window.__howtoRing && window.__howtoRing()); } },
      { cap: '5. They say they paid? Press They say they paid', say: 'If they say they have paid, press They say they paid.', run: (h) => h.click('[data-pay="claim"]', { after: 1200 }) },
      { cap: '6. Add the MoMo transaction ID if they have it', say: 'Type the MoMo transaction ID if they have it, then press Mark payment claimed.', run: async (h) => { await h.type('[data-cl-tx]', '45600000123'); await h.click('[data-cl-ok]', { after: 2000 }); } },
      { cap: 'The box turns green when MoMo shows the money', say: 'Admin checks MoMo. When the money is matched, the box turns green on this number.', run: (h) => h.moveTo('[data-mkc-paybox]'), pad: 1.2 }
    ]
  },
  {
    id: 'found-online', login: STAFF, posterStep: 4,
    steps: [
      { cap: 'Reviewing a found-online listing', say: 'Found online listings come from Facebook, TikTok and other sites. Before they go live, you check them.', run: (h) => h.moveTo('[data-sd-go="found"]') },
      { cap: '1. Press Found online to review', say: 'Press Found online to review in the menu.', run: (h) => h.go('found') },
      { cap: '2. Press Preview on the first listing', say: 'Start with the first one. Press Preview.', run: (h) => h.click(h.page.locator('#staff-source-queue-list button:visible', { hasText: /Preview/ }).first(), { after: 3500 }) },
      { cap: '3. Check the photos, price and place', say: 'Check the photos, the price, and the place against the source post.', run: async (h) => { await h.moveTo('#admin-review-listing-type-edit', { dy: -160 }).catch(() => {}); await h.scroll(250); } },
      { cap: '4. Fix anything wrong: this plot is Land', say: 'Fix anything that is wrong. This one is a plot, so we change the type to Land.', run: (h) => h.select('#admin-review-listing-type-edit', 'land') },
      { cap: '5. Press Save preview changes', say: 'Press Save preview changes.', run: (h) => h.click(h.page.locator('#staff-listing-preview-modal button:visible', { hasText: 'Save preview changes' }).first(), { after: 2500 }) },
      { cap: '6. All good? Press Approve live', say: 'When everything is right, press Approve live after preview. If it is fake or wrong, press Reject with reason instead.', run: (h) => h.click(h.text('Approve live after preview'), { after: 3500 }) },
      { cap: 'Live, and the lister is told', say: 'The listing is live, and the lister gets a message.', pad: 1.2 }
    ]
  },
  {
    id: 'agent-listing', login: STAFF, posterStep: 3,
    steps: [
      { cap: "Reviewing an agent's listing", say: 'When an agent adds a property, it waits for a check before it goes live.', run: (h) => h.moveTo('[data-sd-go="review"]') },
      { cap: '1. Press Agent properties to review', say: 'Press Agent properties to review.', run: (h) => h.go('review') },
      { cap: '2. Press Preview & edit', say: 'Press Preview and edit on the first one.', run: (h) => h.click(h.text('Preview & edit'), { after: 3500 }) },
      { cap: '3. Check the title, price and photos', say: 'Check the title, the price, the place and the photos. Is the cover photo clear?', run: async (h) => { await h.moveTo('#admin-review-title-edit').catch(() => {}); await h.moveTo('#admin-review-price-edit').catch(() => {}); } },
      { cap: '4. Make the title clear', say: 'You can fix small things here. We make the title clearer.', run: (h) => h.type('#admin-review-title-edit', '2 bedroom apartment for rent in Ntinda', { clear: true }) },
      { cap: '5. Press Save preview changes', say: 'Press Save preview changes.', run: (h) => h.click(h.page.locator('#staff-listing-preview-modal button:visible', { hasText: 'Save preview changes' }).first(), { after: 2500 }) },
      { cap: '6. Press Approve live', say: 'Then press Approve live after preview. If something is missing, the desk shows a list, like here.', run: (h) => h.click(h.text('Approve live after preview'), { after: 3500 }) },
      { cap: 'Something missing? Ask the agent, or reject', say: 'Ask the agent to fix what is missing, or press Reject with reason and tick why. Only press Approve anyway if you checked everything yourself.', run: (h) => h.moveTo(h.page.locator('#staff-listing-preview-modal button:visible', { hasText: 'Reject with reason' }).first()).catch(() => {}), pad: 1.2 }
    ]
  },
  {
    id: 'lead-queue', login: STAFF, posterStep: 2,
    steps: [
      { cap: 'Working the lead queue', say: 'Leads are people who want a home, or want to list one. This is how you work them.', run: (h) => h.moveTo('[data-sd-go="leads"]') },
      { cap: '1. Press Leads & WhatsApp', say: 'Press Leads and WhatsApp. Needs action shows who to help first.', run: (h) => h.go('leads') },
      { cap: '2. Read what they want', say: 'Read what each person wants: the area, the budget, and how to reach them.', run: (h) => h.moveTo(h.page.locator('[data-sl-link]:visible').first(), { dy: -70 }) },
      { cap: '3. Call or text them from here', say: 'Use Call now, or Text matches to send homes that fit what they asked for.', run: async (h) => { await h.moveTo(h.page.locator('[data-sl-link]:visible').first()); await h.wait(600); await h.moveTo(h.page.locator('[data-sl-link]:visible').nth(1)).catch(() => {}); } },
      { cap: '4. Record what happened', say: 'After you talk, record what happened. Here we spoke to them.', run: (h) => h.select(h.page.locator('select[data-sl-outcome]:visible').first(), 'spoke') },
      { cap: '5. Use the tabs to find the others', say: 'Use the tabs to see people who want to list, people looking, and questions about a listing.', run: async (h) => { await h.scroll(-600); await h.click('[data-sl-filter="list"]', { after: 1500 }); await h.click('[data-sl-filter="looking"]', { after: 1500 }); } },
      { cap: 'Mine shows the leads you worked', say: 'Mine shows every lead you have worked, so nothing gets lost.', run: (h) => h.click('[data-sl-filter="mine"]', { after: 1500 }), pad: 1.2 }
    ]
  },
  {
    id: 'first-day', posterStep: 5, keepSpeech: true,
    prepare: (ctx) => { module.exports.find((v) => v.id === 'first-day').start = brendaSetupPath(ctx.BASE); },
    setup: async (h) => { await h.wait(3500); await h.page.addStyleTag({ content: 'body{zoom:1.35}' }).catch(() => {}); await h.wait(800); },
    steps: [
      { cap: 'Your first day: set up and get ready', say: 'Welcome to makaug. On your first day, King sends you a setup link by text. Open it.', run: (h) => h.moveTo('#p1') },
      { cap: '1. Choose your own password', say: 'Choose your own password. At least ten characters, with letters and a number. Never share it.', run: async (h) => { await h.type('#p1', 'Kampala2026demo'); await h.type('#p2', 'Kampala2026demo'); } },
      { cap: '2. Press Save my password', say: 'Press Save my password, then Go to staff sign-in.', run: async (h) => { await h.click('#b', { after: 1800 }); await h.click(h.text('Go to staff sign-in'), { after: 3500 }); } },
      { cap: '3. Sign in with your email and password', say: 'Sign in with your email and your new password.', run: async (h) => { await h.type('input[placeholder*="moderator email"]', 'brenda.demo@example.test', { delay: [30, 70] }); await h.type(h.page.locator('input[type=password]:visible').first(), 'Kampala2026demo', { delay: [30, 70] }); await h.click(h.page.locator('button:visible', { hasText: /^Sign in$/ }).first(), { after: 6000 }); } },
      { cap: '4. This is your desk', say: 'This is your desk. Your targets for today are at the top.', run: (h) => h.moveTo('[data-sd-go-calls]') },
      { cap: '5. Press Connect your phone', say: 'Next, connect the company phone to your laptop. Press Connect your phone and follow the pictures.', run: (h) => h.go('connect') },
      { cap: '6. Press Check now: green means ready', say: 'Press Check now. Green means it works. Red tells you what to fix.', run: (h) => h.click('[data-mkc-cxcheck]', { after: 2500 }) },
      { cap: '7. Start calling: allow the microphone once', say: 'Close it, then press Start calling. The first time, the desk checks your microphone. Press Allow.', run: async (h) => { await h.click('[data-mkc-cxclose]', { after: 800 }); await h.click('[data-sd-go-calls]', { after: 2500 }); await h.click(h.text('Get new agents')); await h.click(h.text('Start calling'), { after: 2000 }); if (await h.page.locator('[data-mic-allow]:visible').count()) await h.click('[data-mic-allow]', { after: 2500 }); } },
      { cap: 'You are ready for your first call', say: 'That is it. You are ready to call. Watch the next videos to learn the calling screen.', run: (h) => skipPlan(h), pad: 1.2 }
    ]
  },
  {
    id: 'record-payment', login: CALLER, posterStep: 3,
    steps: [
      { cap: 'Recording a MoMo payment from the SMS', say: 'When an agent pays by MoMo, the phone gets an SMS. You can record the payment straight from it.', run: (h) => h.moveTo('[data-sd-go="payments"]') },
      { cap: '1. Press Record payments', say: 'Press Record payments in the menu.', run: (h) => h.go('payments') },
      { cap: '2. Paste the MoMo SMS', say: 'Copy the whole MoMo message from the phone and paste it in the box.', run: async (h) => { const l = await h.click('[data-rp-text]', { after: 300 }); await l.fill(SAMPLE_SMS); await h.wait(600); } },
      { cap: '3. Press Read the SMS', say: 'Press Read the SMS. The amount, the name, the time and the transaction ID fill in by themselves.', run: (h) => h.click('[data-rp-read-btn]', { after: 2500 }) },
      { cap: '4. Pick who paid: This is them', say: 'The desk suggests who paid. If it is right, press This is them.', run: (h) => h.click(h.page.locator('[data-rp-choose^="agent:"]:visible').first(), { after: 1800 }) },
      { cap: '5. Check, then save the payment', say: 'Check the amount and the name one more time, then save.', run: (h) => h.click('[data-rp-save-pay]', { after: 3000 }) },
      { cap: 'Saved: King sees it on the daily check', say: 'The payment is saved, and King sees it on the daily money check.', pad: 1.2 }
    ]
  },
  {
    id: 'callbacks', login: CALLER, posterStep: 3, prepare: noLeads,
    steps: [
      { cap: 'Callbacks due and one-tap No answer', say: 'When you promise to call someone back, the desk reminds you at the right time.', run: (h) => h.moveTo('[data-sd-go="calls"]') },
      { cap: '1. Start calling as usual', say: 'Start calling as usual.', run: async (h) => { await openCalling(h); await skipPlan(h); await h.wait(1500); await skipPlan(h); } },
      { cap: '2. The top bar shows callbacks due now', say: 'The bar at the top shows how many callbacks are due now. Press it.', run: async (h) => { await skipPlan(h); await h.click('[data-mkc-cbbar]', { after: 2500 }); } },
      { cap: '3. Read the note from the last call', say: 'You see who it is and the note from the last call, so you know what to say.', run: (h) => h.moveTo('a.mkc-call', { dy: -110 }).catch(() => {}) },
      { cap: '4. Press Call now', say: 'Press Call now.', run: (h) => h.click('a.mkc-call', { after: 1500 }) },
      { cap: '5. Nobody picked up? One tap: No answer', say: 'If nobody picks up, one tap on No answer saves it, and the next number opens.', run: async (h) => { const sel = (await h.page.locator('[data-mkc-noanswer]:visible').count()) ? '[data-mkc-noanswer]' : '[data-mkc-pick="1"]'; await h.click(sel, { after: 3000 }); } },
      { cap: 'Callbacks first, then new numbers', say: 'Do the callbacks first. People who asked you to call are the easiest to sign up.', pad: 1.2 }
    ]
  },
  {
    id: 'add-listing', login: STAFF, posterStep: 5,
    steps: [
      { cap: 'Adding a listing', say: 'When an owner gives you a property on the phone, you can add it for them.', run: (h) => h.moveTo('[data-sd-addlisting]') },
      { cap: '1. Press Add a listing', say: 'Press Add a listing. Then pick the type: here it is For rent. Choose List online.', run: async (h) => { await h.click('[data-sd-addlisting]', { after: 4000 }); await h.click('[data-list-choice-type="rent"]', { after: 1200 }); await h.click(h.page.locator('button:visible', { hasText: /Option 1/ }).first(), { after: 2500 }); } },
      { cap: '2. Type a clear title', say: 'Type a clear title, with the rooms and the area.', run: (h) => h.type('#lp-title', '2-bedroom apartment in Kira') },
      { cap: '3. Find the place on the map', say: 'Type the area, press Find on map, check the pin, then press Confirm this location.', run: async (h) => { await h.type('#lp-address-search', 'Kira, Wakiso'); await h.click('#lp-address-search-btn', { after: 4500 }); await h.click('#lp-location-confirm-btn', { after: 1500 }); } },
      { cap: '4. Add the price, rooms and description', say: 'Add the price per month, the bedrooms and bathrooms, and a short honest description.', run: async (h) => { await h.select('#lp-subtype', { label: 'Apartment' }).catch(() => {}); await h.type('#lp-price', '900000'); await h.select('#lp-beds', '2').catch(() => {}); await h.select('#lp-baths', { index: 2 }).catch(() => {}); await h.type('#lp-description', 'Clean two-bedroom apartment near Kira town, with reliable water and secure parking.', { delay: [25, 55] }); } },
      { cap: '5. Continue, then add at least 5 photos', say: 'Press Continue to Photos, and add at least five clear photos. Choose the best one as the main photo.', run: async (h) => { await h.click('#lp-step1-next-btn', { after: 2500 }); await h.moveTo('#lp-add-multiple-photo-btn'); const d = PHOTOS; await h.page.setInputFiles('#lp-photo-files', [d + '/spectre-westlands/arrival.jpg', d + '/amra-umm-al-quwain/sea-view-balcony.jpg', d + '/amra-umm-al-quwain/spa-lounge.jpg', d + '/gaia-brookside/kitchen.jpg', d + '/gaia-brookside/bathroom.jpg']); await h.wait(3500); await h.scroll(380); } },
      { cap: "6. Verify: the owner's contact and ID", say: "Press Continue to Verify. Fill in the owner's name, phone and email, and their ID, exactly as they gave it. Then review and submit.", run: async (h) => { await h.click('#lp-step2-next-btn', { after: 2500 }); await h.moveTo('#lp-verify-name'); } },
      { cap: 'It is checked before it goes live', say: 'Every new listing is checked before it goes live.', pad: 1.2 }
    ]
  },
  {
    id: 'edit-listing', login: KING, loginKind: 'admin', start: '/admin', posterStep: 5,
    setup: async (h) => {
      await h.page.route('**/agent-manager/listings/*/improve-description', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { description: 'Spacious 2 bedroom apartment on the second floor in Ntinda, with 2 bathrooms, a balcony, a water tank, a security guard and parking.\n\nNtinda is a busy, well-connected suburb about 7 km from Kampala city centre, with taxis and boda bodas on the main road. Shops, supermarkets, schools, clinics and restaurants are close by.\n\nRent: UGX 900,000 per month.', model: 'practice' } }) }));
      await h.wait(7000);
    },
    steps: [
      { cap: 'Editing a listing on the King desk', say: 'This video shows how to edit a listing on the King desk: the photos, the description, and moving it.', run: (h) => h.moveTo('[data-kd-go="v:agents"]') },
      { cap: '1. Open Agents & owners, find the agent', say: 'Open Agents and owners. Search for the agent, and press Manage.', run: async (h) => { await h.click('[data-kd-go="v:agents"]', { after: 4000 }); await h.type('#admin-agent-manager input[placeholder^="Name, phone"]', 'Jane'); await h.wait(2000); await h.click(h.page.locator('#admin-agent-manager button', { hasText: /^Manage$/ }).first(), { after: 3500 }); } },
      { cap: '2. Press Edit on the listing', say: 'Find the listing, and press Edit.', run: (h) => h.click('[data-listing-action="edit"]', { after: 2500 }) },
      { cap: '3. Photos: set the cover, move or remove', say: 'In Photos, press Set cover on the best photo. Use the arrows to change the order, or Remove a bad one.', run: (h) => h.click(h.page.locator('[data-listing-photos] button', { hasText: 'Set cover' }).first(), { after: 2000 }) },
      { cap: '4. Add photos: tick the box, press Add photos', say: 'To add photos, choose them, tick that we may use them, and press Add photos.', run: async (h) => { await h.page.locator('[data-photo-upload-input]').first().setInputFiles([path.join(PHOTOS, 'entebbe-victoria-palms', 'bedroom-render.jpg')]).catch(() => {}); await h.click('[data-photo-upload-rights]', { mouseOnly: true }); await h.click(h.page.locator('[data-listing-photos] button', { hasText: 'Add photos' }).first(), { after: 3000 }); } },
      { cap: '5. Press Improve with AI for a better description', say: 'Press Improve with A I. It writes a fuller description, with the area and what is nearby. Read it and fix anything wrong.', run: (h) => h.click('[data-listing-ai-improve]', { after: 3000 }) },
      { cap: '6. Press Save changes', say: 'Nothing is saved until you press Save changes.', run: (h) => h.click(h.page.locator('[data-listing-edit]:visible button[type=submit]:visible').first(), { after: 2500 }) },
      { cap: '7. Move to: pick Featured Properties, press Move', say: 'To feature it, or give it to another agent, pick from Move to, then press Move.', run: async (h) => { await h.select(h.page.locator('select[data-move-target]').last(), { label: 'Featured Properties' }); await h.click(h.page.locator('select[data-move-target]').last().locator('xpath=following::button[1]'), { after: 2500 }); } }
    ]
  },
  {
    id: 'my-pay', login: CALLER, posterStep: 2,
    steps: [
      { cap: 'Checking My pay', say: 'You can check your pay at any time on the desk.', run: (h) => h.moveTo('[data-sd-go="pay"]') },
      { cap: '1. Press My pay', say: 'Press My pay, near the bottom of the menu.', run: (h) => h.go('pay') },
      { cap: '2. Your salary and commission this month', say: 'At the top is this month: your salary, and the commission you have earned so far.', run: (h) => h.moveTo('#sd-pages .sd-card') },
      { cap: '3. Payday and what is due next', say: 'Next to it is what is due on payday, and what has been paid to you so far. The payday date is under the title.', run: async (h) => { await h.moveTo(h.page.locator(':text("Due next payday")').first()); await h.moveTo(h.page.locator(':text("Payday is")').first()); } },
      { cap: '4. Your agents this month', say: 'Your agents this month shows how many you contacted, how many signed up, and how many paid. Commission comes from agents who pay.', run: (h) => h.moveTo(h.page.locator(':text("Your agents this month")').first()) },
      { cap: '5. Salary history', say: 'Salary history shows the salary set for each month.', run: (h) => h.moveTo(h.page.locator(':text("Salary history")').first()) },
      { cap: 'A question about pay? Ask King', say: 'If something looks wrong, message King from the desk.', pad: 1.2 }
    ]
  },
];
