/*
 * The welcome film (2 Dec 2026): about a minute, sent with the first hello to
 * somebody writing to makaug for the first time, before the menu. Hello in
 * every language the assistant answers in, what is on makaug, the site, a
 * search on WhatsApp and the listing it leads to, voice notes, the menu, and
 * "now, what are you looking for?" (they have already said hi).
 *
 * What is real:
 * - Every hello on the first screen is one the assistant recognises: written
 *   to it, it answers with the menu in that language (replayed through the
 *   real route, 2 Dec 2026).
 * - The pages are screenshots of makaug.com taken on 2 Dec 2026 with a phone
 *   profile (360 CSS pixels wide, twice the density): the home page and the
 *   2-bed house in Kira (photographed a screen at a time, as a phone scrolls it,
 *   so its map is drawn). Every phone number on them is covered except its
 *   last three digits. On the home page a note in the film's own style sits over
 *   the line that counts the listings.
 * - The chat is the assistant's real reply to "2 bedroom to rent in Kira",
 *   replayed the same day against a copy of the rentals then live on
 *   makaug.com; its links open those listings.
 * - The voice note is an example. A voice note is written out ("🎙️ You said:
 *   …", the assistant's own words) and then answered like a message.
 * - The six options are the menu's, and "9am to 6pm" is what option 6 says.
 */
(function () {
  const { chat, page, head, wa, attrs } = window.K;
  const A = 'assets/';

  // Amharic and Arabic need their own letters; READY waits for them.
  for (const [family, file] of [['NotoEthiopic', 'NotoSansEthiopic-Variable.ttf'], ['NotoArabic', 'NotoSansArabic-Variable.ttf']]) {
    const face = new FontFace(family, `url('../../assets/fonts/${file}')`, { weight: '100 900' });
    document.fonts.add(face);
    face.load().catch(() => null);
  }
  const style = document.createElement('style');
  style.textContent = `
    .hi { position: absolute; left: 40px; right: 40px; top: 0; height: 720px; }
    .hi > div { position: absolute; left: 0; transform-origin: 0 50%; }
    .hi > div.r { left: auto; right: 0; transform-origin: 100% 50%; }
    .hi .bb { display: inline-flex; flex-direction: column; gap: 1px; background: #fff; color: #111B21; border-radius: 24px; border-top-left-radius: 6px; padding: 10px 24px 10px; box-shadow: 0 12px 28px rgba(0, 0, 0, .30); }
    .hi .r .bb { background: #D9FDD3; border-top-left-radius: 24px; border-top-right-radius: 6px; text-align: right; }
    .hi .bb b { font-size: 36px; line-height: 1.16; font-weight: 800; letter-spacing: -.02em; font-family: 'Jakarta', 'NotoEthiopic', 'NotoArabic', 'Noto Color Emoji', sans-serif; }
    .hi .bb small { font-size: 13.5px; font-weight: 800; letter-spacing: .13em; text-transform: uppercase; color: #5F7380; }
    .tiles { position: absolute; left: 36px; right: 36px; top: 344px; display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .tile { background: var(--card); border-radius: 24px; padding: 26px 22px 24px; box-shadow: 0 10px 26px rgba(21, 33, 58, .08); border: 1px solid rgba(21, 33, 58, .05); display: flex; flex-direction: column; gap: 5px; }
    .tile i { font-style: normal; font-size: 54px; line-height: 1.05; }
    .tile b { font-size: 29px; line-height: 1.15; letter-spacing: -.015em; margin-top: 6px; }
    .tile small { font-size: 19px; line-height: 1.28; font-weight: 500; color: var(--soft); }
    .note { position: absolute; z-index: 2; display: flex; flex-direction: column; justify-content: center; gap: 6px; background: var(--ink); color: #fff; border-radius: 26px; padding: 22px 28px; box-shadow: 0 14px 30px rgba(0, 0, 0, .35); }
    .note b { font-size: 31px; line-height: 1.2; letter-spacing: -.01em; }
    .note span { font-size: 22px; line-height: 1.35; font-weight: 600; color: rgba(255, 255, 255, .82); }
    .phone.wl .wa-col { top: 0; bottom: auto; padding-top: 12px; }
    .phone .b.pre { white-space: pre-wrap; font-size: 21.5px; }
    .phone .b .lnk { color: var(--link); text-decoration: underline; text-decoration-color: rgba(10, 124, 186, .35); }
    .vn { display: flex; align-items: center; gap: 12px; width: 400px; max-width: 100%; padding: 4px 0 0; }
    .vn .pl { width: 0; height: 0; border-left: 19px solid #54656F; border-top: 12px solid transparent; border-bottom: 12px solid transparent; margin: 0 4px 0 8px; }
    .vn .wave { flex: 1; display: flex; align-items: center; gap: 3px; height: 40px; }
    .vn .wave s { display: block; width: 4px; border-radius: 3px; background: #7FAE8C; text-decoration: none; }
    .vn .wave s.on { background: #34B7F1; }
    .vn .mic { width: 46px; height: 46px; border-radius: 50%; background: var(--leaf); color: #fff; font-size: 22px; display: flex; align-items: center; justify-content: center; }
    .vlen { display: block; font-size: 13px; color: #667781; font-weight: 600; margin: -2px 0 0 44px; }
    .menu6 { position: absolute; left: 36px; right: 36px; top: 322px; display: flex; flex-direction: column; gap: 14px; }
    .menu6 .stepc { align-items: center; padding: 20px 22px; gap: 20px; }
    .menu6 .stepc > i { flex-basis: 56px; width: 56px; height: 56px; line-height: 56px; font-size: 27px; border-radius: 16px; background: var(--ink); color: #fff; }
    .menu6 .stepc > div { font-size: 27px; }
    .menu6 .stepc small { font-size: 20px; margin-top: 4px; }
    .ask { display: inline-flex; align-items: center; gap: 18px; background: #fff; color: #111B21; border-radius: 40px; padding: 14px 16px 14px 28px; box-shadow: 0 18px 40px rgba(0, 0, 0, .28); min-width: 600px; max-width: 640px; justify-content: space-between; }
    .ask .q { font-size: 29px; font-weight: 700; letter-spacing: -.01em; white-space: nowrap; overflow: hidden; display: flex; align-items: center; min-height: 40px; }
    .ask .q .caret { display: inline-block; width: 3px; height: 32px; background: var(--leaf); margin-left: 3px; }
    .ask .go { flex: none; width: 58px; height: 58px; border-radius: 50%; background: var(--leaf); color: #fff; font-size: 24px; display: flex; align-items: center; justify-content: center; padding-left: 4px; }
    .tongue { position: relative; height: 26px; margin-top: 14px; }
    .tongue > span { position: absolute; left: 0; right: 0; font-size: 15px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: var(--gold); }
    .langs { font-size: 22px; line-height: 1.45; font-weight: 600; color: rgba(255, 255, 255, .86); text-wrap: balance; }
  `;
  document.head.appendChild(style);

  const scenes = [];
  const proof = (text, at, out) => `<div class="proof"${attrs({ 'data-in': at, 'data-out': out, 'data-fx': 'fade' })}><span><i>✓</i>${text}</span></div>`;
  const note = (o) => `<div class="callout ${o.cls || ''}" style="left:${o.x}px;top:${o.y}px;${o.w ? `max-width:${o.w}px;` : ''}"${attrs({ 'data-in': o.in, 'data-out': o.out, 'data-fx': o.fx || 'left', 'data-d': o.d })}>${o.html}</div>`;

  // 1. Hello, in every language the assistant answers in
  const hellos = [
    ['Hello 👋', 'English'],
    ['Oli otya?', 'Luganda'],
    ['Habari?', 'Kiswahili'],
    ['Itye nining?', 'Acholi'],
    ['Agandi?', 'Runyankole · Rukiga'],
    ['Wasuze otya?', 'Lusoga'],
    ['ሰላም', 'Amharic'],
    ['مرحبا', 'Arabic']
  ];
  scenes.push({
    dur: 8.4, dark: true, photo: `${A}photo-buwaate.jpg`, kb: '1.10,8,0,1.20,-8,-10',
    html: `<div class="hi" data-prop="opacity" data-keys='[[3.3,1],[3.85,0.26]]'>${hellos.map(([said, lang], i) => `<div class="${i % 2 ? 'r' : ''}" style="top:${118 + i * 70}px" data-in="${(0.3 + i * 0.36).toFixed(2)}" data-fx="pop" data-d="0.34"><span class="bb"><b>${said}</b><small>${lang}</small></span></div>`).join('')}</div>`
      + `<div style="position:absolute;left:40px;right:40px;top:752px">
          <h1 data-in="3.45" style="font-size:74px">Welcome to<br>makaug<span class="a">.com</span></h1>
          <p class="lead" data-in="4.15" style="font-size:30px;margin-top:20px">Property all over Uganda,<br>on WhatsApp and on makaug.com.</p>
        </div>`
      + proof('A real listing on makaug.com: Buwaate, Wakiso', 1.2)
  });

  // 2. What is on makaug
  const tile = (icon, title, small, at) => `<div class="tile" data-in="${at}" data-fx="pop" data-d="0.4"><i>${icon}</i><b>${title}</b><small>${small}</small></div>`;
  scenes.push({
    dur: 6.0,
    html: head([{ kick: 'On makaug', kickClass: 'g', h: 'Every kind of place,<br>all over Uganda.' }])
      + `<div class="tiles">`
      + tile('🏠', 'To rent', 'Houses, apartments, rooms', 0.7)
      + tile('🔑', 'To buy', 'Homes for sale', 0.88)
      + tile('🌳', 'Land', 'Plots and acres', 1.06)
      + tile('🎓', 'Student rooms', 'Near the universities', 1.24)
      + tile('🏬', 'Shops & offices', 'Space for business', 1.42)
      + tile('🛏️', 'Short stays', 'A night, a week', 1.6)
      + tile('🏗️', 'New projects', 'Off-plan, in Uganda and abroad', 1.78)
      + tile('👔', 'Agents', 'Find one near you', 1.96)
      + `</div>`
  });

  // 3. The site. The note sits over the line that counts the listings, and
  // moves with the page.
  const LANGS = 'English, Luganda, Kiswahili, Acholi, Runyankole, Rukiga, Lusoga, Amharic, Arabic';
  const site = page({
    url: 'makaug.com', shot: `${A}page-home-1202.jpg`,
    keys: [[0, -200], [2.3, -200], [3.0, -1080], [4.5, -1080], [5.2, -2330], [8.6, -2330]],
    rings: [{ x: 16, y: 1258, w: 688, h: 150, in: 3.2, out: 4.6 }, { x: 22, y: 2732, w: 678, h: 140, in: 5.7 }],
    pins: [{ src: `${A}pin-nav-1202.jpg`, top: 0, in: 0 }]
  }).replace(/(<div class="pagewrap"[^>]*><img [^>]+>)/, `$1<div class="note" style="left:22px;top:972px;width:676px;height:228px"><b>🌍 Use makaug in 9 languages</b><span>${LANGS.replace(/, /g, ' · ')}</span></div>`);
  scenes.push({
    dur: 8.6,
    html: head([
      { kick: 'makaug.com', h: 'Search the whole site,<br>in your language.', at: 0.15, out: 4.75 },
      { kick: 'Or ask', kickClass: 'g', h: 'Describe what you want.<br>makaug finds it.', at: 4.9 }
    ])
      + site
      + note({ x: 330, y: 690, in: 3.3, out: 4.6, html: 'Pick a kind, type a place', cls: 'g', fx: 'up' })
      + note({ x: 300, y: 880, in: 5.9, html: 'Type it the way you&rsquo;d say it<small>&ldquo;Office in Kampala&rdquo;</small>', fx: 'up' })
      + proof('makaug.com on a phone, 2 Dec 2026', 1.2)
  });

  // 4. The same on WhatsApp, as the assistant really answers it
  const SAID = '2 bedroom to rent in Kira';
  const REPLY = [
    'Here is what I have for a 2-bedroom home to rent:',
    '🔎 *27 homes to rent in Kira*',
    '',
    '👔 *From makaug agents*',
    '*1.* 2-bed house, Kira',
    '    *USh 1.2M a month*',
    '    👔 Kazi Honest · makaug.com/p/103cb7c9',
    '',
    '🌐 *Found online* · not checked by us',
    '*2.* Executive 2-Bedroom, 2-Toilet Apartment, Kira Town Cent…',
    '    *USh 700K a month*',
    '    makaug.com/p/00785fde',
    '*3.* 2-Bedroom House for Rent in Kira - UGX 600,000 Per Month',
    '    *USh 600K a month*',
    '    makaug.com/p/ad624b78',
    '*4.* 2-Bedroom apartment for rent in kira - Ugx 700,000 only',
    '    *USh 700K a month*',
    '    makaug.com/p/0868c9d8',
    '*5.* Bedroom House, Kira · 2 bedrooms',
    '    *Price on application (POA)*',
    '    makaug.com/p/91ca7481',
    '*6.* House for rent location, Kira near Kampala Two bedroom · 2 bedrooms',
    '    *USh 1.5M a month*',
    '    makaug.com/p/6b4ef7be',
    '*7.* 2-Bedroom apartment for rent – KIRA, Beautifully finish…',
    '    *USh 1.2M a month*',
    '    makaug.com/p/4af43bb1',
    '*8.* Kira, Uganda - SPACIOUS 2-BEDROOM 2-BATHROOM APARTMENT',
    '    *Price on application (POA)*',
    '    makaug.com/p/2e1d5ef2',
    '*9.* Family house 2 Bedrooms 2 Bathrooms ForRent, Kira At 1.5',
    '    *USh 1.5M a month*',
    '    makaug.com/p/2bf61db1',
    '*10.* House for rent in Kira, close to Shimoni Core PTC UGX · 2 bedrooms',
    '    *USh 700K a month*',
    '    makaug.com/p/82fa23b2',
    '',
    'Tap a link for the photos, the map and who to contact.',
    'See all 27: makaug.com/to-rent?listing_type=rent&area=Kira',
    '',
    '👔 *The agents on this list, and their pages*',
    'Kazi Honest — makaug.com/a/kazi'
  ].join('\n');
  // WhatsApp shows a bare makaug.com address blue, as it does any web address.
  const linked = (html) => html.replace(/makaug\.com\/[^\s<]+/g, (url) => `<span class="lnk">${url}</span>`);
  const sent = 3.1;
  const answered = 3.85;
  scenes.push({
    dur: 9.8,
    html: head([
      { kick: 'On WhatsApp', h: 'Or just say what<br>you want, right here.', at: 0.15, out: 6.45 },
      { kick: 'Then', kickClass: 'g', h: 'Tap a link for photos,<br>the map, who to call.', at: 6.6 }
    ])
      + chat({
        clock: 19 * 60 + 2,
        msgs: [
          { day: 'Today', at: 0.4 },
          { me: true, text: SAID, at: sent },
          { typing: true, at: sent + 0.25, until: answered },
          { html: `<span class="pre">${linked(wa(REPLY, [['27 homes to rent in Kira', answered + 0.45], ['Tap a link for the photos, the map and who to contact.', 7.25]]))}</span>`, at: answered }
        ],
        type: { text: SAID, at: 0.6, send: sent, cps: 12 }
      }).replace('<div class="phone"', '<div class="phone wl"').replace(/<div class="b"><span class="pre">/, '<div class="b pre"><span>')
      + proof('The assistant&rsquo;s real reply to that search, 2 Dec 2026', 1.4)
  });

  // 5. The listing the first link opens
  const listing = page({
    url: 'makaug.com/property/103cb7c9…', shot: `${A}page-listing-kira.jpg`,
    keys: [[0, -540], [1.7, -540], [2.3, -1470], [3.8, -1470], [4.4, -3700], [5.7, -3700], [6.4, -11060], [8.6, -11060]],
    pins: [{ src: `${A}pin-nav-1202.jpg`, top: 0, in: 0 }, { src: `${A}pin-contact-kira.jpg`, bottom: 0, in: 0 }]
  });
  scenes.push({
    dur: 8.6,
    html: head([{ kick: 'Tap a link', h: 'Photos, the price,<br>the map, the agent.' }])
      + listing
      + note({ x: 330, y: 930, in: 0.7, out: 2.1, html: 'Photos and a video tour', cls: 'g', fx: 'up' })
      + note({ x: 330, y: 905, in: 2.6, out: 4.1, html: 'The price, and what it is', fx: 'up' })
      + note({ x: 330, y: 930, in: 4.7, out: 6.2, html: 'Where it is<small>with directions</small>', cls: 'g', fx: 'up' })
      + note({ x: 300, y: 1010, in: 6.9, html: 'Call or WhatsApp the agent<small>or book a viewing</small>', fx: 'up' })
      + proof('A real listing on makaug.com (an agent&rsquo;s). Numbers covered.', 1.0)
  });

  // 6. A voice note
  const HEARD = '🎙️ You said: "I\'m looking for a room near Makerere, under 400k"';
  const bars = Array.from({ length: 34 }, (_, i) => 8 + Math.round(26 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.45))));
  const voice = `<span class="vn"><i class="pl"></i><span class="wave">${bars.map((h, i) => `<s${i < 3 ? ' class="on"' : ''} style="height:${h}px"></s>`).join('')}</span><span class="mic">🎙</span></span><span class="vlen">0:05</span>`;
  scenes.push({
    dur: 6.0,
    html: head([{ kick: 'Easier still', h: 'Too busy to type?<br>Send a voice note.' }])
      + chat({
        clock: 19 * 60 + 6,
        msgs: [
          { me: true, html: voice, at: 0.9 },
          { typing: true, at: 1.25, until: 1.8 },
          { text: HEARD, at: 1.8 },
          { typing: true, at: 2.5, until: 9 }
        ]
      })
      + note({ x: 300, y: 760, in: 2.3, html: 'Written out, then answered<small>like any message</small>', cls: 'g', fx: 'up' })
      + proof('A voice note is written out, then answered', 1.0)
  });

  // 7. The menu that comes next
  const opt = (n, title, small, at) => `<div class="stepc" data-in="${at}" data-fx="right"><i>${n}</i><div>${title}<small>${small}</small></div></div>`;
  scenes.push({
    dur: 6.4,
    html: head([{ kick: 'One chat', kickClass: 'g', h: 'Everything else,<br>one number away.' }])
      + `<div class="menu6">`
      + opt(1, 'List my property', 'For owners and landlords', 0.7)
      + opt(2, 'Search for a property', 'To rent, to buy, land, rooms', 0.95)
      + opt(3, 'Find an agent', 'Near you', 1.2)
      + opt(4, 'Off-plan projects', 'In Uganda and abroad', 1.45)
      + opt(5, 'Join makaug as an agent', 'For property agents', 1.7)
      + opt(6, 'Talk to a person', '9am to 6pm', 1.95)
      + `</div>`
      + `<div style="position:absolute;left:36px;right:36px;top:1072px;text-align:center;font-size:22px;font-weight:700;color:var(--soft)" data-in="2.8" data-fx="fade">Reply with the number. The menu is in the next message.</div>`
  });

  // 8. Over to them
  const asks = [
    ['2 bedroom house in Kira under 1m', 'English', 1.3, 3.35],
    ['ennyumba e Ntinda', 'Luganda', 3.45, 4.75],
    ['nyumba ya vyumba 2 Kampala', 'Kiswahili', 4.85, 99]
  ];
  scenes.push({
    dur: 7.6, dark: true,
    html: `<div style="position:absolute;left:40px;right:40px;top:214px;text-align:center">
        <h1 data-in="0.3" style="font-size:68px">Now, what are you<br>looking for?</h1>
        <p class="lead" data-in="0.75" style="font-size:28px;margin-top:18px">Reply with a number from the menu,<br>or just say it in your own words.</p>
        <div style="margin-top:44px" data-in="1.0" data-fx="pop"><div class="ask"><span class="q">${asks.map(([text, , at, clear]) => `<span class="ty" data-type="${at}" data-cps="17" data-clear="${clear}">${text}</span>`).join('')}</span><span class="go">➤</span></div>
          <div class="tongue">${asks.map(([, lang, at, clear]) => `<span${attrs({ 'data-in': at, 'data-out': clear < 90 ? clear - 0.1 : undefined, 'data-fx': 'fade', 'data-d': 0.2 })}>${lang}</span>`).join('')}</div>
        </div>
        <p class="langs" data-in="5.0" data-fx="fade" style="margin-top:46px">Write in English, Luganda, Kiswahili, Acholi, Runyankole, Rukiga, Lusoga, Amharic or Arabic.</p>
      </div>
      <div class="end" style="top:1034px" data-in="5.6"><div class="site">makaug<em>.com</em></div><div class="num">WhatsApp 0780 863 394</div></div>`
  });

  window.FILM = { name: 'Welcome to makaug', label: 'Welcome', scenes };

  // The chat in scene 4 starts at the top, as a new chat does, and is read down
  // the way a thumb scrolls it: from 5.0 seconds the list moves up to its end.
  window.addEventListener('DOMContentLoaded', () => {
    const draw = window.renderAt;
    const scene = window.SCENES[3];
    const col = document.querySelector('.phone.wl .wa-col');
    if (!scene || !col) return;
    const ease = (x) => { const v = Math.min(1, Math.max(0, x)); return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2; };
    window.renderAt = (T) => {
      draw(T);
      const t = T - scene.start;
      if (t < 0 || t > scene.dur) return;
      const over = Math.max(0, col.offsetHeight - col.parentElement.clientHeight);
      col.style.transform = `translateY(${-(ease((t - 5.0) / 2.0) * over).toFixed(1)}px)`;
    };
  });
}());
