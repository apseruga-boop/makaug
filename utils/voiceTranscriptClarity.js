'use strict';

/**
 * Whether a voice note's transcript is words, or sounds written down.
 *
 * 17 Dec 2026, 13:09 in Kampala: a newcomer's voice note came back from
 * transcription as "Waze mu alowa ankovidi ni mori babwaroka aku asaga nyama
 * nyumba gabapangisa … Mwengenyebakwapasa Twangoatutakwataghana", and the
 * assistant answered "Happy to help you find a house in Arowa", a place it had
 * made out of "alowa". The next morning a seller's voice note ("… eriko ebara,
 * eriko gardeni, eriko gym … directorwa tunda …") was answered with the menu.
 * Neither could be read. Such a note is not searched or answered as if it had
 * been: the sender is asked to type it, and the team listens to it.
 *
 * The test is how many of its words are words we know, in English, Luganda or
 * Swahili, or places in Uganda, and how many are far longer than words are. A
 * short note is never judged: there is too little to go on.
 */

const ENGLISH = `a about above after again against ago all almost also always am an and another any anyone anything are area
around as ask asking at available away back bad be because been before being below best better between big bit both
but buy buying by call can cannot can't come coming could day days did do does doing don't done down each early
either else enough even evening ever every everything far few find fine first for found friend from get getting give
go going good got great had has have having he hello help her here hey hi him his home hope how i i'm if in inside
into is it it's its just keep kind know last later least leave less let like little live long look looking lot love
made make many may maybe me mean meet might mine minutes month months more morning most much must my name near need
needs never new next nice night no not nothing now number of off ok okay old on once one only open or other our out
over own part people per person place please plus pool price put quite rather ready really right room said same say
see seen sell selling send sent she should show side since sir small so some someone something soon sorry still such
sure take talk tell than thank thanks that that's the their them then there these they thing things think this those
though through time to today together tomorrow too town try two under until up upon us use very visit wait want wanted
wants was way we week well went were what when where which while who whole why will wish with within without work
would yeah year years yes yet you your yours zero three four five six seven eight nine ten eleven twelve twenty thirty
forty fifty hundred thousand million millions billion madam maam boss bro brother sister dear morning afternoon
agent agents apartment apartments acre acres bathroom bathrooms bedroom bedrooms bed beds bedsitter budget building
buildings business cash commercial compound decimal decimals deposit double estate fence fenced flat flats floor
furnished garage garden gate gym hostel hotel house houses kitchen land landlord lease let living location lodge
main market meters metres money monthly negotiable office offices owner parking plot plots property properties
rent rental rentals renting road roads rooms sale school security self contained shop shops single sitting size
space square storey student students studio tarmac tenant tenants title toilet toilets unit units view villa water
electricity power sqm ft feet ugx shillings dollars usd whatsapp makaug website online photo photos video videos`;

const LUGANDA = `a abaana abantu abiri akakadde ali alina ani ate awo ba baali bali balina bambi banange bbeeyi bbiri bingi
biri bo bubi bukadde bulungi buli ddala e ebbaala ebifo ebintu ebisenge eby ebyo ekibanja ekifo ekisenge ekiyumba
ekyo ekyokulya emirundi emitwalo emu enju enkya ennyumba ensi era eri eriko eriyo essaawa ettaka eyo ffe ga gaali
gali gonna gwe ggwe gyebale gye gyendi jjo ka kale kati ke ki kibanja kifo kiri kiriko kisenge kitundu kkumi ko ku
kubanga kuliko kuli kupangisa kutunda kugula kwagala kye kyo kyokka leero lukumi lwa ma mbiri mingi mitwalo mizigo
mmwe mpangisa mu mukaaga mukwano mulimu munaana musanvu muzigo mwenda na naye nange ne nedda nga ngenda nina nja
njagala nkwagala nnoonya noonya nonya nnonya nnyabo nnyo nnyumba nsaba ntunda nze nzijja ku obukadde obulungi obuyumba
oba ofiisi oli olina olwaleero omu oyagala oyinza oyo sente ssente ssebo ssatu tewali tulina tunda tuli tunaa twagala
wa waliwo waliyo wano weebale wo ye yali yange yaffe yo zange zino zonna okupangisa okutunda okugula okunoonya
okufuna okuzimba okubeera okuyamba okumanya okulaba okujja okugenda okukola okwagala okusasula okutwala eby'okupangisa
amayumba ennyumba nnyumba nyumba ettaka taka kitundu ebitundu ekyalo kyalo ttawuni ebbeeyi beeyi amakumi ataano
nkaaga nsanvu kinaana kyenda asatu ana mwezi omwezi wiiki olunaku ennaku eggulo ekiro ekizimbe kizimbe ebizimbe
amazzi masannyalaze amasannyalaze ekkubo oluguudo luguudo kkubo poloti engeri gye nnyinza okuteeka yange ey ez eya
ekya olw ow ab ag ky lw tw ng nnina sirina tetulina`;

const SWAHILI = `ardhi asante bado barabara bei chumba elfu eneo gani habari hapa hapana hii hiyo ile ishirini kama karibu katika
kesho kiwanja kodi kukodisha kununua kuuza kwa la laki leo mbali mbili mia milioni mimi moja mji na nane nataka
natafuta ndiyo ndio nina nne nyinyi nyumba nyumbani pale pesa saba sana sasa shamba shilingi sisi sita tano tatu
tisa tuna una vyumba viwanja wao wa wewe yeye ya za ekari kumi ni mwezi wiki siku nyingi kidogo kubwa ndogo viwili`;

const KNOWN_WORDS = new Set(`${ENGLISH} ${LUGANDA} ${SWAHILI}`.split(/\s+/).filter(Boolean));

function transcriptWords(text = '') {
  return (String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’`]/g, "'")
    .match(/[a-z]+(?:'[a-z]+)?/g) || []);
}

/**
 * True when a transcript reads as sounds rather than words. `isPlace` says
 * whether a word is a place in Uganda (an exact name, never a guess).
 */
function transcriptLooksUnclear(text = '', { isPlace = () => false } = {}) {
  const words = transcriptWords(text);
  if (words.length < 6) return false;
  let known = 0;
  let veryLong = 0;
  for (const word of words) {
    const bare = word.replace(/'s$/, '');
    // "ey'okupangisa", "n'ekifo": either side of the apostrophe may be the word.
    const parts = bare.includes("'") ? bare.split("'") : [];
    if (bare.replace(/'/g, '').length >= 15) veryLong += 1;
    if (KNOWN_WORDS.has(bare) || KNOWN_WORDS.has(word) || parts.some((part) => KNOWN_WORDS.has(part))
      || (bare.length >= 4 && isPlace(bare))) known += 1;
  }
  const share = known / words.length;
  if (veryLong >= 2 && share < 0.5) return true;
  return share < 0.35;
}

module.exports = { transcriptLooksUnclear, transcriptWords, KNOWN_WORDS };
