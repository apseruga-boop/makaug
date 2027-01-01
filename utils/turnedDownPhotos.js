'use strict';

/**
 * Which listing we turned down for its pictures a few words are about.
 *
 * 1 Jan 2027: eight of one new agent's thirty-five listings were turned down in
 * ten minutes, each for better pictures. He was told to send the new photos "on
 * their own". Replayed the same afternoon: with other adverts of his waiting for
 * a price, his photos were never linked to any of them; a photo that said
 * "Zigoti" went onto somebody else's block of flats; and only five of the eight
 * were offered. The notice now asks for the place on the first photo, and this
 * is what reads it: "Kitende", "zigoti land 2 acres", "for the Kikyusa one",
 * "Ref MK-20270101-0FD633".
 *
 * Words that say anything more than which one it is ("Kitende 3 bedroom house
 * at 200m") are an advert, and are left to the reading of adverts.
 */

// Words that only point at the pictures, or at what the listing is.
const POINTING_WORDS = new Set((
  'a an the this that these those they them all is are was were it its it\'s here hi hello hey and or for of to in on at from with by near along off'
  + ' new more other others another better best clear clearer good nice fresh real actual latest extra additional full'
  + ' photo photos foto fotos picture pictures pictuers picures pic pics image images video videos clip clips footage view views'
  + ' front back side sides inside outside interior exterior road access entrance gate boundary boundaries corner corners mark marks stones'
  + ' land plot plots property site place area location farm farmland kibanja commercial residential estate'
  + ' acre acres acrea decimal decimals dec ft feet foot fts sqft x town village trading centre center parish zone district uganda'
  + ' sale sell selling sold one ones two three second first third last same as per sent send sending resend resending again requested asked you your my our we i me'
  + ' rejected declined turned down not approved update updated up please pls plz thanks thank sir madam boss team makaug ref reference'
  + ' ugx ush shs usd million millions m mn price title titled mailo milo private ready'
).split(/\s+/));

// What a listing is, when the words say so: never somebody else's house on a plot.
const KIND_WORDS = [
  ['home', /\b(?:house|houses|home|bungalow|mansion|villa|duplex|maisonette|bed(?:room)?s?|bedroomed)\b/],
  ['let', /\b(?:rentals?|apartments?|flats?|studios?|hostels?|(?:single|double|self[\s-]*contained)\s+rooms?)\b/],
  ['building', /\b(?:shops?|school|warehouse|hotel|lodge|factory|building|office|offices|arcade)\b/]
];

const RENT_WORDS = /\b(?:rent|rental|renting|to\s+let|per\s+month|a\s+month|monthly)\b/;
const MOST_WORDS = 16;

function plain(value = '') {
  return String(value == null ? '' : value)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[*_~`]+/g, (marks, at, all) => (/\d\s*$/.test(all.slice(0, at)) && /^\s*\d/.test(all.slice(at + marks.length)) ? ' x ' : ' '))
    .replace(/(\d)\s*(?:x|×|by)\s*(?=\d)/g, '$1 x ')
    .replace(/(\d)(?=(?:acres?|decimals?|dec|ft|feet|m|mn|million|k)\b)/g, '$1 ')
    .replace(/[^\p{L}\p{N}.,'\s]/gu, ' ')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/[,']+(?=\s|$)|(?<=\s|^)[,']+|\.(?!\d)/g, ' ')
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokensOf(value = '') {
  return plain(value).split(' ').filter(Boolean);
}

/** One letter wrong, or two in a long name; a doubled letter is no mistake ("kikyuusa"). */
function soundsLike(a = '', b = '') {
  if (!a || !b) return false;
  if (a === b) return true;
  const single = (word) => word.replace(/(.)\1+/g, '$1');
  const x = single(a);
  const y = single(b);
  if (x === y) return x.length >= 3;
  const shortest = Math.min(x.length, y.length);
  if (shortest < 5 || x[0] !== y[0]) return false;
  const most = shortest >= 9 ? 2 : 1;
  if (Math.abs(x.length - y.length) > most) return false;
  let previous = Array.from({ length: y.length + 1 }, (_, index) => index);
  for (let i = 1; i <= x.length; i += 1) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= y.length; j += 1) {
      const cost = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
      row.push(cost);
      if (cost < best) best = cost;
    }
    if (best > most) return false;
    previous = row;
  }
  return previous[y.length] <= most;
}

/** "2 acres", "100 by 100 ft", from the listing's own size, or the words it came with. '' when neither says. */
function sizeWords({ value = null, unit = '', caption = '' } = {}) {
  const sides = plain(caption).match(/\b(\d{2,4}) x (\d{2,4})\b/);
  const amount = Number(value);
  const named = String(unit || '').toLowerCase();
  if (sides && (!(amount > 0) || /sq|ft|feet/.test(named))) return `${sides[1]} by ${sides[2]} ft`;
  if (!(amount > 0) || !/acre|decimal|hectare/.test(named)) return '';
  const noun = named.startsWith('acre') ? 'acre' : named.startsWith('hectare') ? 'hectare' : 'decimal';
  return `${String(Number(amount.toFixed(2)))} ${noun}${amount === 1 ? '' : 's'}`;
}

/** "Land for sale in Kikyusa (2 acres)": its title, with the size when the title does not give it. */
function itemLabel(item = {}) {
  const title = String(item.title || '').replace(/\*/g, '').trim() || 'your property';
  const size = String(item.size || '').trim();
  return size && !plain(title).includes(plain(size)) ? `${title} (${size})` : title;
}

/** The place on its own ("Kitende"), with the size when another one waiting is in the same place. */
function shortLabel(item = {}, all = []) {
  const area = String(item.area || '').trim() || itemLabel(item);
  const first = (value) => tokensOf(value)[0] || '';
  const twins = all.filter((other) => other && other.id !== item.id && first(other.area) && first(other.area) === first(area));
  return twins.length && item.size ? `${area} (${item.size})` : area;
}

/** What to write on the first photo: the place, and the size when two are in one place ("Kitende", "Kira 37 acres"). */
function placeToWrite(item = {}, all = []) {
  const area = String(item.area || '').trim();
  if (!area) return item.reference ? String(item.reference) : '';
  return shortLabel(item, all).replace(/[()]/g, '');
}

function numbersIn(tokens = []) {
  const sides = [];
  const sizes = [];
  const prices = [];
  const loose = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (!/^\d+(?:\.\d+)?$/.test(tokens[i])) continue;
    const n = Number(tokens[i]);
    const next = tokens[i + 1] || '';
    if (next === 'x' && /^\d+(?:\.\d+)?$/.test(tokens[i + 2] || '')) { sides.push(`${n}x${Number(tokens[i + 2])}`); i += 2; continue; }
    if (/^(?:acres?|acrea)$/.test(next)) sizes.push({ n, unit: 'acre' });
    else if (/^(?:decimals?|dec)$/.test(next)) sizes.push({ n, unit: 'decimal' });
    else if (/^(?:m|mn|million|millions)$/.test(next)) prices.push(n * 1e6);
    else if (n >= 1e6) prices.push(n);
    else loose.push(n);
  }
  return { sides, sizes, prices, loose };
}

/** Whether the numbers in the words agree with a listing: 1 they name it, 0 they say nothing, -1 they are another's. */
function numbersAgree(numbers, item = {}) {
  let agree = 0;
  const own = numbersIn(tokensOf(`${item.size || ''} . ${item.words || ''}`));
  const has = (list, test) => list.some(test);
  for (const side of numbers.sides) {
    const turned = side.split('x').reverse().join('x');
    if (!own.sides.length) continue;
    if (!has(own.sides, (entry) => entry === side || entry === turned)) return -1;
    agree = 1;
  }
  for (const size of numbers.sizes) {
    if (!own.sizes.length) continue;
    const same = (entry) => Math.abs((entry.unit === 'acre' ? entry.n * 100 : entry.n) - (size.unit === 'acre' ? size.n * 100 : size.n)) < 0.5;
    if (!has(own.sizes, same)) return -1;
    agree = 1;
  }
  const price = Number(item.price) || 0;
  for (const asked of numbers.prices) {
    if (!(price > 0)) continue;
    // A new price is news for somebody to read, not a label.
    if (Math.abs(asked - price) / Math.max(asked, price) > 0.005) return -1;
    agree = 1;
  }
  for (const n of numbers.loose) {
    if (has(own.sizes, (entry) => entry.n === n) || has(own.sides, (entry) => entry.split('x').map(Number).includes(n))) agree = 1;
  }
  return agree;
}

/**
 * The listings these words name, of the ones waiting for pictures: one when
 * they say which, several when more than one fits, none when they are about
 * something else.
 */
function namesWhich(words = '', items = []) {
  const list = (Array.isArray(items) ? items : []).filter((item) => item && item.id);
  const raw = String(words || '').trim();
  if (!raw || !list.length || raw.length > 220) return [];
  const byReference = list.filter((item) => {
    const reference = String(item.reference || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const tail = reference.slice(-6);
    const said = raw.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ');
    return reference.length >= 8
      && (said.replace(/ /g, '').includes(reference) || (/\d/.test(tail) && /[A-Z]/.test(tail) && new RegExp(`\\b${tail}\\b`).test(said)));
  });
  if (byReference.length === 1) return byReference;
  const tokens = tokensOf(raw);
  if (!tokens.length || tokens.length > MOST_WORDS) return [];
  const clean = tokens.join(' ');
  if (RENT_WORDS.test(clean)) return [];
  const numbers = numbersIn(tokens);
  const said = tokens.filter((token) => !/^[\d.]+$/.test(token) && !POINTING_WORDS.has(token));
  // "Is kitende sold?" is a question, not a label.
  if (/\?/.test(raw)) return [];
  const fits = list.map((item) => {
    const own = new Set([...tokensOf(item.area), ...tokensOf(item.title), ...tokensOf(item.words)].filter((token) => !/^[\d.]+$/.test(token)));
    const place = tokensOf(item.area).filter((token) => !POINTING_WORDS.has(token) || token.length > 6);
    const named = place.filter((part) => said.some((token) => soundsLike(token, part)));
    // A village the advert gave beside its area ("Kira town ( Mulawa )").
    const beside = named.length ? [] : said.filter((token) => token.length >= 5 && own.has(token) && !KIND_WORDS.some(([, re]) => re.test(token)));
    if (!named.length && !beside.length) return null;
    if (said.some((token) => !place.some((part) => soundsLike(token, part)) && ![...own].some((word) => soundsLike(token, word)))) return null;
    const listed = `${plain(item.title)} ${plain(item.words)}`;
    if (KIND_WORDS.some(([, re]) => re.test(clean) && !re.test(listed))) return null;
    const agree = numbersAgree(numbers, item);
    if (agree < 0) return null;
    return { item, agree, whole: place.length > 0 && named.length === place.length };
  }).filter(Boolean);
  if (fits.length <= 1) return fits.map((fit) => fit.item);
  const bySize = fits.filter((fit) => fit.agree > 0);
  if (bySize.length) return bySize.map((fit) => fit.item);
  return fits.map((fit) => fit.item);
}

/** "More photos", "the land", "new pictures pls": words that do not say which listing. */
function saysNothing(words = '') {
  const tokens = tokensOf(words);
  return tokens.every((token) => POINTING_WORDS.has(token) || token === 'x') && !/\?/.test(String(words || ''));
}

/** The listing an answer picks: its number in the list as it was sent, or its place. */
function answerPicks(text = '', items = []) {
  const said = plain(text);
  const number = said.match(/^(?:(?:no|number|option|the)\s+)?(\d{1,2})(?:\s+(?:please|pls|sir|boss))?$/);
  if (number) {
    const item = items[Number(number[1]) - 1];
    return item ? [item] : [];
  }
  const named = namesWhich(text, items);
  if (named.length) return named;
  // "The 37 acres one": asked which, its size says it.
  const tokens = tokensOf(text);
  const numbers = numbersIn(tokens);
  if (!saysNothing(tokens.filter((token) => !/^[\d.]+$/.test(token)).join(' ')) || !(numbers.sizes.length || numbers.sides.length)) return [];
  return items.filter((item) => numbersAgree(numbers, item) > 0);
}

/** "4 photos and 1 video", or '' for none. */
function mediaWords({ photos = 0, videos = 0 } = {}) {
  return [
    photos ? `${photos} ${photos === 1 ? 'photo' : 'photos'}` : '',
    videos ? `${videos} ${videos === 1 ? 'video' : 'videos'}` : ''
  ].filter(Boolean).join(' and ');
}

/** What an agent is told once their new pictures are on, for one listing or several sent together. */
function placedReply({ first = '', placed = [], waiting = [] } = {}) {
  const done = (Array.isArray(placed) ? placed : []).filter((entry) => entry && entry.item);
  if (!done.length) return '';
  const hello = `📸 Thank you${first ? ` ${first}` : ''}!`;
  const lines = [];
  if (done.length === 1) {
    const [only] = done;
    const label = `*${String(only.item.title || 'your property').replace(/\*/g, '')}*${only.item.reference ? ` (Ref ${only.item.reference})` : ''}`;
    lines.push(`${hello} I've added your ${mediaWords(only) || 'new pictures'} to ${label} and sent it back to our team for review.`);
  } else {
    lines.push(`${hello} I've added your new pictures, and these are back with our team for review:`);
    done.forEach((entry, index) => lines.push(`${index + 1} · *${itemLabel(entry.item)}* (${mediaWords(entry) || 'new pictures'})`));
  }
  const left = (Array.isArray(waiting) ? waiting : []).filter((item) => item && !done.some((entry) => entry.item.id === item.id));
  if (left.length) {
    const names = left.map((item) => shortLabel(item, left));
    lines.push('', `Still waiting for better pictures: ${names.join(', ')}. ${left.length === 1 ? 'Send them' : 'Send each one\'s'} the same way, with ${left.length === 1 ? 'the' : 'its'} place written on the first photo.`);
  } else {
    lines.push('', done.length === 1
      ? 'As soon as it is approved it goes live under your name and I will send you the link.'
      : 'As soon as each one is approved it goes live under your name and I will send you the link.');
  }
  return lines.join('\n');
}

/** "Which of these are they for?", when photos come with no words. */
function whichOneQuestion({ what = 'photos', items = [], one = false } = {}) {
  return [
    `📸 Got your ${what} — thank you!`,
    '',
    `Which of these ${one ? 'is it' : 'are they'} for? Reply with its number or its place, and I will add ${one ? 'it' : 'them'} and send it back to our team for review.`,
    ...items.map((item, index) => `${index + 1} · ${item.more ? 'More of ' : ''}${itemLabel(item)}`),
    '',
    'A different property? Tell me what it is, rent or sale, the area and district, and the price.'
  ].join('\n');
}

/** The same advert with the same picture it was turned down for. */
function samePhotoReply({ item = {}, photos = 1, videos = 0, all = [] } = {}) {
  const what = videos && !photos ? (videos === 1 ? 'the same video' : 'the same videos') : ((photos + videos) === 1 ? 'the same photo' : 'the same photos');
  const them = photos + videos === 1 ? 'this is' : 'these are';
  const write = placeToWrite(item, all);
  return [
    `👍 I have this one: *${String(item.title || 'your property').replace(/\*/g, '')}*. It needs better pictures before it can go up, and ${them} ${what} as before.`,
    '',
    `Please send new ones in daylight: ${/\b(?:land|plot|acres?)\b/i.test(item.title || '') ? 'the land itself, the road to it and its boundaries' : 'the front, the rooms and the road to it'}, or a short video${write ? `, with *${write}* written on the first one` : ''}.`
  ].join('\n');
}

module.exports = {
  answerPicks,
  itemLabel,
  mediaWords,
  namesWhich,
  placedReply,
  placeToWrite,
  samePhotoReply,
  saysNothing,
  shortLabel,
  sizeWords,
  soundsLike,
  whichOneQuestion
};
