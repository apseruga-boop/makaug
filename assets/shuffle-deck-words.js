/*
 * The words for a WhatsApp search and its Shuffle cards, in the nine languages
 * of makaug (1 Jan 2027).
 *
 * One file for both sides: the assistant writes its message with it
 * (services/shuffleDeckService.js) and the page the link opens says the same
 * thing in the same language (assets/shuffle-deck-page.js). A deck is kept as
 * facts (how many, what, where), never as sentences, so a visitor who changes
 * the language on the page is answered in the new one.
 *
 * ny and rn are Runyankole and Rukiga, sm is Lusoga, as in the site's menu.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MakaugShuffleDeckWords = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const LANGS = ["en", "lg", "sw", "ac", "ny", "rn", "sm", "am", "ar"];
  const TYPES = ["sale", "rent", "student", "commercial", "land", "any"];

  const count = (n) => Math.max(0, Math.round(Number(n) || 0));
  const num = (n) => count(n).toLocaleString("en-US");
  // One, or many: most of the languages here only tell those two apart.
  const pair = (one, many) => (n) => (count(n) === 1 ? one : many).replace("{n}", num(n));
  // Arabic counts one, two, three to ten, and eleven up, each its own way.
  const arabic = (one, two, few, many) => (n) => {
    const value = count(n);
    const last = value % 100;
    const form = value === 1 ? one : value === 2 ? two : last >= 3 && last <= 10 ? few : many;
    return form.replace("{n}", num(value));
  };

  const WORDS = {
    en: {
      what: {
        sale: pair("1 property for sale", "{n} properties for sale"),
        rent: pair("1 home to rent", "{n} homes to rent"),
        student: pair("1 student room", "{n} student rooms"),
        commercial: pair("1 commercial space", "{n} commercial spaces"),
        land: pair("1 plot", "{n} plots and land"),
        any: pair("1 property", "{n} properties")
      },
      and: " and ",
      place: { in: "in {p}", along: "along {p}", near: "near {p}", within: "within {m} of {p}", me: "near you" },
      miles: pair("1 mile", "{n} miles"),
      title: "{what} {where}",
      found: "We found *{what}*{close}.",
      close: pair(", and 1 close to what you asked for", ", and {n} close to what you asked for"),
      ready: pair("Your shuffle card is ready", "Your shuffle cards are ready"),
      how: pair(
        "Tap the link for the photos, the map and who to contact.",
        "Tap the link, then swipe: left to skip, right for the photos and who to contact."
      ),
      agents: pair("1 is from a makaug agent, and comes first.", "{n} are from makaug agents, and come first."),
      allAgents: "All of these are from makaug agents, checked by our team.",
      online: pair(
        "1 was found online and we haven't checked it: call first, and see the place before you pay anything.",
        "{n} were found online and we haven't checked them: call first, and see the place before you pay anything."
      ),
      allOnline: pair(
        "We found this one online and haven't checked it: call first, and see the place before you pay anything.",
        "We found these online and haven't checked them: call first, and see the place before you pay anything."
      ),
      capped: "The first {k} are on your cards. The last card takes you to all {n}.",
      more: "Want another area, price or size? Just tell me here.",
      contact: "Reply *CONTACT* and I will tell you who to contact.",
      nothing: "We have nothing like that *{where}* on makaug.com right now.",
      nothingAnywhere: "We have nothing like that on makaug.com right now.",
      withTeam: "Your request is with our team: they will ask our agents, and send you here what they find.",
      meanwhile: "Meanwhile, this is the closest we have:",
      rentOrBuy: "To *rent* or to *buy*? Tell me, with your budget, and I will narrow it down.",
      again: "Your shuffle cards for that are just above 🙂 Here they are again:",
      thanks: "You're welcome 🙂 Your shuffle cards stay here:",
      beds: pair("1 bedroom", "{n} bedrooms"),
      upTo: "up to {x}",
      from: "from {x}",
      month: "a month",
      homes: {},
      closeBadge: "Close to what you asked for",
      seeAll: "See all {n}",
      search: "Change the search",
      ask: "Ask on WhatsApp",
      terms: "Terms",
      gone: "These cards are no longer here. Search again, or ask us on WhatsApp.",
      loading: "Getting your cards ready…",
      list: "See them as a list",
      share: "From makaug on WhatsApp"
    },
    lg: {
      what: {
        sale: pair("ekifo kimu ekitundibwa", "ebifo {n} ebitundibwa"),
        rent: pair("ennyumba emu ey'okupangisa", "amayumba {n} ag'okupangisa"),
        student: pair("ekisenge kimu eky'omuyizi", "ebisenge {n} eby'abayizi"),
        commercial: pair("ekifo kimu eky'obusuubuzi", "ebifo {n} eby'obusuubuzi"),
        land: pair("ekibanja kimu", "ebibanja {n}"),
        any: pair("ekifo kimu", "ebifo {n}")
      },
      and: " ne ",
      place: { in: "e {p}", along: "ku {p}", near: "okumpi ne {p}", within: "okumpi ne {p}", me: "okumpi naawe" },
      title: "{what} {where}",
      found: "Tuzudde *{what}*{close}.",
      close: pair(", n'ekirala 1 ekiri kumpi n'ekyo ky'osabye", ", n'ebirala {n} ebiri kumpi n'ebyo by'osabye"),
      ready: pair("Kaadi yo eya Shuffle etegekeddwa", "Kaadi zo eza Shuffle zitegekeddwa"),
      how: pair(
        "Nyiga ku link olabe ebifaananyi, maapu n'oyo gw'oyinza okutuukirira.",
        "Nyiga ku link, olwo osike kaadi: ku kkono okubuuka, ku ddyo okulaba ebifaananyi n'oyo gw'oyinza okutuukirira."
      ),
      agents: pair("1 kya agenti wa makaug, era kye kisooka.", "{n} bya ba agenti ba makaug, era bye bisooka."),
      allAgents: "Byonna bya ba agenti ba makaug, era ttiimu yaffe yabikebera.",
      online: pair(
        "1 kyazuulibwa ku mutimbagano, era tetukikebedde: sooka okube essimu, era olabe ekifo nga tonnasasula ssente yonna.",
        "{n} byazuulibwa ku mutimbagano, era tetubikebedde: sooka okube essimu, era olabe ekifo nga tonnasasula ssente yonna."
      ),
      allOnline: pair(
        "Kino kyazuulibwa ku mutimbagano, era tetukikebedde: sooka okube essimu, era olabe ekifo nga tonnasasula ssente yonna.",
        "Bino byazuulibwa ku mutimbagano, era tetubikebedde: sooka okube essimu, era olabe ekifo nga tonnasasula ssente yonna."
      ),
      capped: "Ebisooka {k} biri ku kaadi zo. Kaadi esembayo ekutwala ku byonna {n}.",
      more: "Oyagala ekitundu ekirala, omuwendo omulala oba ebisenge ebirala? Mpandiikira wano.",
      contact: "Ddamu *CONTACT* nkubuulire gw'oyinza okutuukirira.",
      nothing: "Tewali kifaanana n'ekyo ky'onoonya *{where}* ku makaug.com kati.",
      nothingAnywhere: "Tewali kifaanana n'ekyo ky'onoonya ku makaug.com kati.",
      withTeam: "Okusaba kwo tukuwadde ttiimu yaffe: ejja kubuuza ba agenti baffe, ekuweereze wano bye banaafuna.",
      meanwhile: "Mu kiseera kino, bino bye biri okumpi n'ekyo ky'osabye:",
      rentOrBuy: "Oyagala *kupangisa* oba *kugula*? Mbuulira, ne ssente z'oteeseteese, nkufunire ebisinga okukusaanira.",
      again: "Kaadi zo eza Shuffle ziri waggulu awo 🙂 Ziizino nate:",
      thanks: "Weebale kusiima 🙂 Kaadi zo eza Shuffle ziri wano:",
      beds: pair("ekisenge 1", "ebisenge {n}"),
      upTo: "okutuuka ku {x}",
      from: "okuva ku {x}",
      month: "buli mwezi",
      homes: { house: "ennyumba", room: "ekisenge", shop: "edduuka", office: "ofiisi", plot: "ekibanja", land: "ettaka" },
      closeBadge: "Kiri kumpi n'ekyo ky'osabye",
      seeAll: "Laba byonna {n}",
      search: "Kyusa ky'onoonya",
      ask: "Buuza ku WhatsApp",
      terms: "Obukwakkulizo",
      gone: "Kaadi zino tezikyaliwo. Noonya nate, oba tubuuze ku WhatsApp.",
      loading: "Tuteekateeka kaadi zo…",
      list: "Zirabe ng'olukalala",
      share: "Biva ku makaug ku WhatsApp"
    },
    sw: {
      what: {
        sale: pair("mali 1 inayouzwa", "mali {n} zinazouzwa"),
        rent: pair("nyumba 1 ya kupanga", "nyumba {n} za kupanga"),
        student: pair("chumba 1 cha mwanafunzi", "vyumba {n} vya wanafunzi"),
        commercial: pair("eneo 1 la biashara", "maeneo {n} ya biashara"),
        land: pair("kiwanja 1", "viwanja {n}"),
        any: pair("mali 1", "mali {n}")
      },
      and: " na ",
      place: { in: "huko {p}", along: "kando ya {p}", near: "karibu na {p}", within: "karibu na {p}", me: "karibu nawe" },
      title: "{what} {where}",
      found: "Tumepata *{what}*{close}.",
      close: pair(", na 1 inayokaribiana na ulichoomba", ", na {n} zinazokaribiana na ulichoomba"),
      ready: pair("Kadi yako ya Shuffle iko tayari", "Kadi zako za Shuffle ziko tayari"),
      how: pair(
        "Bonyeza link uone picha, ramani na mtu wa kuwasiliana naye.",
        "Bonyeza link, kisha telezesha kadi: kushoto kuruka, kulia kuona picha na mtu wa kuwasiliana naye."
      ),
      agents: pair("1 ni ya wakala wa makaug, na inakuja kwanza.", "{n} ni za mawakala wa makaug, na zinakuja kwanza."),
      allAgents: "Zote ni za mawakala wa makaug, na timu yetu imezikagua.",
      online: pair(
        "1 ilipatikana mtandaoni na hatujaikagua: piga simu kwanza, na uone mahali kabla ya kulipa chochote.",
        "{n} zilipatikana mtandaoni na hatujazikagua: piga simu kwanza, na uone mahali kabla ya kulipa chochote."
      ),
      allOnline: pair(
        "Hii ilipatikana mtandaoni na hatujaikagua: piga simu kwanza, na uone mahali kabla ya kulipa chochote.",
        "Hizi zilipatikana mtandaoni na hatujazikagua: piga simu kwanza, na uone mahali kabla ya kulipa chochote."
      ),
      capped: "{k} za kwanza ziko kwenye kadi zako. Kadi ya mwisho inakupeleka kwa zote {n}.",
      more: "Unataka eneo, bei au idadi nyingine ya vyumba? Niandikie hapa.",
      contact: "Jibu *CONTACT* nikuambie mtu wa kuwasiliana naye.",
      nothing: "Hakuna inayolingana na unachotafuta *{where}* kwenye makaug.com kwa sasa.",
      nothingAnywhere: "Hakuna inayolingana na unachotafuta kwenye makaug.com kwa sasa.",
      withTeam: "Tumelipeleka ombi lako kwa timu yetu: watawauliza mawakala wetu, na kukutumia hapa watakachopata.",
      meanwhile: "Kwa sasa, hizi ndizo zinazokaribiana zaidi na ulichoomba:",
      rentOrBuy: "Unataka *kupanga* au *kununua*? Niambie, pamoja na bajeti yako, nikutafutie zinazokufaa zaidi.",
      again: "Kadi zako za Shuffle ziko hapo juu 🙂 Hizi hapa tena:",
      thanks: "Karibu 🙂 Kadi zako za Shuffle ziko hapa:",
      beds: pair("chumba 1 cha kulala", "vyumba {n} vya kulala"),
      upTo: "hadi {x}",
      from: "kuanzia {x}",
      month: "kwa mwezi",
      homes: { house: "nyumba", room: "chumba", shop: "duka", office: "ofisi", plot: "kiwanja", land: "ardhi" },
      closeBadge: "Inakaribiana na ulichoomba",
      seeAll: "Tazama zote {n}",
      search: "Badilisha utafutaji",
      ask: "Uliza kwenye WhatsApp",
      terms: "Masharti",
      gone: "Kadi hizi hazipo tena. Tafuta tena, au tuulize kwenye WhatsApp.",
      loading: "Tunaandaa kadi zako…",
      list: "Zitazame kama orodha",
      share: "Kutoka makaug kwenye WhatsApp"
    },
    ac: {
      what: {
        sale: pair("kabedo 1 me acata", "kabedo {n} me acata"),
        rent: pair("ot 1 me apanga", "odi {n} me apanga"),
        student: pair("ot 1 pa latin kwan", "odi {n} pa lutino kwan"),
        commercial: pair("kabedo 1 me biacara", "kabedo {n} me biacara"),
        land: pair("ngom 1", "ngom {n}"),
        any: pair("kabedo 1", "kabedo {n}")
      },
      and: " ki ",
      place: { in: "i {p}", along: "i {p}", near: "cok ki {p}", within: "cok ki {p}", me: "cok kwedi" },
      title: "{what} {where}",
      found: "Wanongo *{what}*{close}.",
      close: pair(", ki mukene 1 ma cok ki ma ipenyo", ", ki mukene {n} ma cok ki ma ipenyo"),
      ready: pair("Kad mamegi me Shuffle dong oyikke", "Kad mamegi me Shuffle dong oyikke"),
      how: pair(
        "Dii link me neno cal, map ki dano me lok kwede.",
        "Dii link, ci iywa kad: tung cam me kalo, tung lacuc me neno cal ki dano me lok kwede."
      ),
      agents: pair("1 tye pa agent pa makaug, en aye okwongo.", "{n} tye pa agent pa makaug, gin aye okwongo."),
      allAgents: "Magi weng tye pa agent pa makaug, ki tim mewa onenogi.",
      online: pair(
        "1 kinongo i intanet ki pe wangiyo: kwong igo cim, ki inen kabedo ma pwod pe iculo cente mo.",
        "{n} kinongo i intanet ki pe wangiyo: kwong igo cim, ki inen kabedo ma pwod pe iculo cente mo."
      ),
      allOnline: pair(
        "Man kinongo i intanet ki pe wangiyo: kwong igo cim, ki inen kabedo ma pwod pe iculo cente mo.",
        "Magi kinongo i intanet ki pe wangiyo: kwong igo cim, ki inen kabedo ma pwod pe iculo cente mo."
      ),
      capped: "{k} me acel tye i kad mamegi. Kad me agiki teri bot weng {n}.",
      more: "Imito kabedo mukene, wel mukene onyo ot nino mukene? Coo kany.",
      contact: "Dwog *CONTACT*, abinyuti dano me lok kwede.",
      nothing: "Pe tye gin mo ma rwate ki ma iyenyo *{where}* i makaug.com kombedi.",
      nothingAnywhere: "Pe tye gin mo ma rwate ki ma iyenyo i makaug.com kombedi.",
      withTeam: "Penyo ni wamiyo bot tim mewa: gibipenyo agent mewa, ki gibicwali kany ma ginongo.",
      meanwhile: "Kombedi, magi aye cok loyo ki ma ipenyo:",
      rentOrBuy: "Imito *apanga* onyo *wilo*? Waca, ki cente ma iketo, wek anong ma rwate maber.",
      again: "Kad mamegi me Shuffle tye malo kunu 🙂 Magi gin odoco:",
      thanks: "Apwoyo 🙂 Kad mamegi me Shuffle tye kany:",
      beds: pair("ot nino 1", "ot nino {n}"),
      upTo: "nio i {x}",
      from: "cako ki {x}",
      month: "pi dwe",
      homes: { house: "ot", plot: "ngom", land: "ngom" },
      closeBadge: "Cok ki ma ipenyo",
      seeAll: "Nen weng {n}",
      search: "Lok yeny",
      ask: "Peny i WhatsApp",
      terms: "Cik",
      gone: "Kad magi pe dong tye. Yeny odoco, onyo peny wa i WhatsApp.",
      loading: "Watye ka yiko kad mamegi…",
      list: "Nengi calo nying",
      share: "Ki bot makaug i WhatsApp"
    },
    ny: {
      what: {
        sale: pair("omwanya 1 gw'okuguza", "emyanya {n} y'okuguza"),
        rent: pair("enju 1 y'okupangisa", "amaju {n} g'okupangisa"),
        student: pair("ekishenge 1 ky'omwegi", "ebishenge {n} by'abeegi"),
        commercial: pair("omwanya 1 gw'obushuubuzi", "emyanya {n} y'obushuubuzi"),
        land: pair("ekibanja 1", "ebibanja {n}"),
        any: pair("omwanya 1", "emyanya {n}")
      },
      and: " na ",
      place: { in: "omuri {p}", along: "aha {p}", near: "haihi na {p}", within: "haihi na {p}", me: "haihi naiwe" },
      title: "{what} {where}",
      found: "Tushangire *{what}*{close}.",
      close: pair(", n'ekindi 1 ekiri haihi n'eki washaba", ", n'ebindi {n} ebiri haihi n'ebi washaba"),
      ready: pair("Kaadi yaawe ya Shuffle eteekateekirwe", "Kaadi zaawe za Shuffle ziteekateekirwe"),
      how: pair(
        "Kanda link oreebe ebishushani, maapu n'ou orikubaasa kuhikirira.",
        "Kanda link, reero okurure kaadi: bumosho okuraba, buryo okureeba ebishushani n'ou orikubaasa kuhikirira."
      ),
      agents: pair("1 n'ekya agenti wa makaug, kandi nikyo kirikubanza.", "{n} n'ebya ba agenti ba makaug, kandi nibyo birikubanza."),
      allAgents: "Byona n'ebya ba agenti ba makaug, kandi tiimu yaitu ebishwijumire.",
      online: pair(
        "1 kikashangwa aha mutimbagano, kandi titukakishwijumire: banza oteere esimu, kandi oreebe omwanya otakashashwire sente yoona.",
        "{n} bikashangwa aha mutimbagano, kandi titukabishwijumire: banza oteere esimu, kandi oreebe omwanya otakashashwire sente yoona."
      ),
      allOnline: pair(
        "Eki kikashangwa aha mutimbagano, kandi titukakishwijumire: banza oteere esimu, kandi oreebe omwanya otakashashwire sente yoona.",
        "Ebi bikashangwa aha mutimbagano, kandi titukabishwijumire: banza oteere esimu, kandi oreebe omwanya otakashashwire sente yoona."
      ),
      capped: "{k} ebirikubanza biri aha kaadi zaawe. Kaadi y'okumarira neekutwara aha byona {n}.",
      more: "Noyenda ekicweka ekindi, omuhendo ogundi nari ebishenge ebindi? Mpandiikira hanu.",
      contact: "Garukamu *CONTACT* nkugambire ou orikubaasa kuhikirira.",
      nothing: "Tihariho ekirikushushana n'eki orikusherura *{where}* aha makaug.com hati.",
      nothingAnywhere: "Tihariho ekirikushushana n'eki orikusherura aha makaug.com hati.",
      withTeam: "Okushaba kwawe twakuha tiimu yaitu: neija kubuuza ba agenti baitu, ekwoherereze hanu ebi baraashange.",
      meanwhile: "Hati, ebi nibyo biri haihi n'eki washaba:",
      rentOrBuy: "Noyenda *kupangisa* nari *kugura*? Ngambira, na sente ezi oteekateekire, nkushangire ebirikukushemerera.",
      again: "Kaadi zaawe za Shuffle ziri ahaiguru aho 🙂 Ziizi ogundi murundi:",
      thanks: "Webare kusiima 🙂 Kaadi zaawe za Shuffle ziri hanu:",
      beds: pair("ekishenge 1", "ebishenge {n}"),
      upTo: "okuhika aha {x}",
      from: "okuruga aha {x}",
      month: "buri kwezi",
      homes: { house: "enju", room: "ekishenge", shop: "eduuka", office: "ofiisi", plot: "ekibanja", land: "eitaka" },
      closeBadge: "Kiri haihi n'eki washaba",
      seeAll: "Reeba byona {n}",
      search: "Hindura eki orikusherura",
      ask: "Buuza aha WhatsApp",
      terms: "Endagaano",
      gone: "Kaadi ezi tizikiriho. Garuka osherure, nari otubuuze aha WhatsApp.",
      loading: "Nitutebeekanisa kaadi zaawe…",
      list: "Zireebe nk'orukarara",
      share: "Kuruga aha makaug aha WhatsApp"
    },
    rn: {
      what: {
        sale: pair("omwanya 1 gw'okuguza", "emyanya {n} y'okuguza"),
        rent: pair("enju 1 y'okupangisa", "amaju {n} g'okupangisa"),
        student: pair("ekishenge 1 ky'omwegi", "ebishenge {n} by'abeegi"),
        commercial: pair("omwanya 1 gw'obushuubuzi", "emyanya {n} y'obushuubuzi"),
        land: pair("ekibanja 1", "ebibanja {n}"),
        any: pair("omwanya 1", "emyanya {n}")
      },
      and: " na ",
      place: { in: "omuri {p}", along: "aha {p}", near: "haihi na {p}", within: "haihi na {p}", me: "haihi naiwe" },
      title: "{what} {where}",
      found: "Tushangire *{what}*{close}.",
      close: pair(", n'ekindi 1 ekiri haihi n'eki washaba", ", n'ebindi {n} ebiri haihi n'ebi washaba"),
      ready: pair("Kaadi yaawe ya Shuffle yaateekateekwa", "Kaadi zaawe za Shuffle zaateekateekwa"),
      how: pair(
        "Kanda link oreebe ebishushani, maapu n'ou orikubaasa kuhikirira.",
        "Kanda link, reero okurure kaadi: bumosho okuraba, buryo okureeba ebishushani n'ou orikubaasa kuhikirira."
      ),
      agents: pair("1 n'ekya agenti wa makaug, kandi nikyo kirikubanza.", "{n} n'ebya ba agenti ba makaug, kandi nibyo birikubanza."),
      allAgents: "Byona n'ebya ba agenti ba makaug, kandi tiimu yaitu ebishwijumire.",
      online: pair(
        "1 kikashangwa aha mutimbagano, kandi titukakishwijumire: banza oteere esimu, kandi oreebe ahantu otakashashwire ensimbi yoona.",
        "{n} bikashangwa aha mutimbagano, kandi titukabishwijumire: banza oteere esimu, kandi oreebe ahantu otakashashwire ensimbi yoona."
      ),
      allOnline: pair(
        "Eki kikashangwa aha mutimbagano, kandi titukakishwijumire: banza oteere esimu, kandi oreebe ahantu otakashashwire ensimbi yoona.",
        "Ebi bikashangwa aha mutimbagano, kandi titukabishwijumire: banza oteere esimu, kandi oreebe ahantu otakashashwire ensimbi yoona."
      ),
      capped: "{k} ebirikubanza biri aha kaadi zaawe. Kaadi y'okumarira neekutwara aha byona {n}.",
      more: "Noyenda ahandi hantu, omuhendo ogundi nari ebishenge ebindi? Mpandiikira hanu.",
      contact: "Garukamu *CONTACT* nkugambire ou orikubaasa kuhikirira.",
      nothing: "Tihariho ekirikushushana n'eki orikushaka *{where}* aha makaug.com hati.",
      nothingAnywhere: "Tihariho ekirikushushana n'eki orikushaka aha makaug.com hati.",
      withTeam: "Okushaba kwawe twakuha tiimu yaitu: neija kubuuza ba agenti baitu, ekwohereze hanu ebi baraashange.",
      meanwhile: "Hati, ebi nibyo biri haihi n'eki washaba:",
      rentOrBuy: "Noyenda *kupangisa* nari *kugura*? Ngambira, n'ensimbi ezi oteekateekire, nkushangire ebirikukushemerera.",
      again: "Kaadi zaawe za Shuffle ziri ahaiguru aho 🙂 Ziizi ogundi murundi:",
      thanks: "Webare kusiima 🙂 Kaadi zaawe za Shuffle ziri hanu:",
      beds: pair("ekishenge 1", "ebishenge {n}"),
      upTo: "okuhika aha {x}",
      from: "okuruga aha {x}",
      month: "buri kwezi",
      homes: { house: "enju", room: "ekishenge", shop: "eduuka", office: "ofiisi", plot: "ekibanja", land: "eitaka" },
      closeBadge: "Kiri haihi n'eki washaba",
      seeAll: "Reeba byona {n}",
      search: "Hindura eki orikushaka",
      ask: "Buuza aha WhatsApp",
      terms: "Endagaano",
      gone: "Kaadi ezi tizikiriho. Garuka oshake, nari otubuuze aha WhatsApp.",
      loading: "Nitutebeekanisa kaadi zaawe…",
      list: "Zireebe nk'orukarara",
      share: "Kuruga aha makaug aha WhatsApp"
    },
    sm: {
      what: {
        sale: pair("ekifo 1 eky'okutunda", "ebifo {n} eby'okutunda"),
        rent: pair("enhumba 1 ey'okukodesa", "enhumba {n} edh'okukodesa"),
        student: pair("ekisenge 1 eky'omuyizi", "ebisenge {n} eby'abayizi"),
        commercial: pair("ekifo 1 eky'obusuubuzi", "ebifo {n} eby'obusuubuzi"),
        land: pair("ekibanja 1", "ebibanja {n}"),
        any: pair("ekifo 1", "ebifo {n}")
      },
      and: " ni ",
      place: { in: "e {p}", along: "ku {p}", near: "okumpi ni {p}", within: "okumpi ni {p}", me: "okumpi naiwe" },
      title: "{what} {where}",
      found: "Tufunie *{what}*{close}.",
      close: pair(", n'ekindi 1 ekiri okumpi n'ekyo ky'osabye", ", n'ebindi {n} ebiri okumpi n'ebyo by'osabye"),
      ready: pair("Kaadi yo eya Shuffle etegekeibwa", "Kaadi dho edha Shuffle dhitegekeibwa"),
      how: pair(
        "Nyiga ku link olabe ebifaananyi, maapu n'oyo gw'oyinza okukwatagana naye.",
        "Nyiga ku link, olwo osike kaadi: ku kkono okubuuka, ku ddyo okulaba ebifaananyi n'oyo gw'oyinza okukwatagana naye."
      ),
      agents: pair("1 kya agenti wa makaug, era niikyo ekisooka.", "{n} bya ba agenti ba makaug, era niibyo ebisooka."),
      allAgents: "Byonna bya ba agenti ba makaug, era ttiimu yaife yabikebera.",
      online: pair(
        "1 kyazuulibwa ku mutimbagano, era tetukikebeire: sooka okube essimu, era olabe ekifo nga okaali kusasula ssente yonna.",
        "{n} byazuulibwa ku mutimbagano, era tetubikebeire: sooka okube essimu, era olabe ekifo nga okaali kusasula ssente yonna."
      ),
      allOnline: pair(
        "Kino kyazuulibwa ku mutimbagano, era tetukikebeire: sooka okube essimu, era olabe ekifo nga okaali kusasula ssente yonna.",
        "Bino byazuulibwa ku mutimbagano, era tetubikebeire: sooka okube essimu, era olabe ekifo nga okaali kusasula ssente yonna."
      ),
      capped: "{k} ebisooka biri ku kaadi dho. Kaadi esembayo ekutwala ku byonna {n}.",
      more: "Oyenda ekitundu ekindi, omuwendo ogundi oba ebisenge ebindi? Mpandiikira wano.",
      contact: "Iramu *CONTACT* nkukobere gw'oyinza okukwatagana naye.",
      nothing: "Tewali ekifaanana n'ekyo ky'onoonia *{where}* ku makaug.com kati.",
      nothingAnywhere: "Tewali ekifaanana n'ekyo ky'onoonia ku makaug.com kati.",
      withTeam: "Okusaba kwo tukuwaire ttiimu yaife: eidha kubuuza ba agenti baife, ekuweereze wano bye banaafuna.",
      meanwhile: "Mu kiseera kino, bino niibyo ebiri okumpi n'ekyo ky'osabye:",
      rentOrBuy: "Oyenda *kukodesa* oba *kugula*? Nkobera, ni ssente z'olina, nkufunire ebisinga okukusaanira.",
      again: "Kaadi dho edha Shuffle dhiri waigulu awo 🙂 Dhiidhino ate:",
      thanks: "Weebale kusiima 🙂 Kaadi dho edha Shuffle dhiri wano:",
      beds: pair("ekisenge 1", "ebisenge {n}"),
      upTo: "okutuuka ku {x}",
      from: "okuva ku {x}",
      month: "buli mwezi",
      homes: { house: "enhumba", room: "ekisenge", shop: "edduuka", office: "ofiisi", plot: "ekibanja", land: "itaka" },
      closeBadge: "Kiri okumpi n'ekyo ky'osabye",
      seeAll: "Laba byonna {n}",
      search: "Kyusa ky'onoonia",
      ask: "Buuza ku WhatsApp",
      terms: "Obukwakkulizo",
      gone: "Kaadi dhino tidhikaaliwo. Noonia ate, oba tubuuze ku WhatsApp.",
      loading: "Tutegeka kaadi dho…",
      list: "Dhilabe ng'olukalala",
      share: "Biva ku makaug ku WhatsApp"
    },
    am: {
      what: {
        sale: pair("1 ለሽያጭ የቀረበ ንብረት", "{n} ለሽያጭ የቀረቡ ንብረቶች"),
        rent: pair("1 የሚከራይ ቤት", "{n} የሚከራዩ ቤቶች"),
        student: pair("1 የተማሪ ክፍል", "{n} የተማሪ ክፍሎች"),
        commercial: pair("1 የንግድ ቦታ", "{n} የንግድ ቦታዎች"),
        land: pair("1 የመሬት ቦታ", "{n} የመሬት ቦታዎች"),
        any: pair("1 ንብረት", "{n} ንብረቶች")
      },
      and: " እና ",
      place: { in: "በ{p}", along: "በ{p}", near: "በ{p} አቅራቢያ", within: "በ{p} አቅራቢያ", me: "በአቅራቢያዎ" },
      title: "{where} {what}",
      found: "*{what}*{close} አግኝተናል።",
      close: pair(" እና ከጠየቁት ጋር የሚቀራረብ 1", " እና ከጠየቁት ጋር የሚቀራረቡ {n}"),
      ready: pair("የShuffle ካርድዎ ዝግጁ ነው", "የShuffle ካርዶችዎ ዝግጁ ናቸው"),
      how: pair(
        "ፎቶዎቹን፣ ካርታውንና ማንን ማግኘት እንዳለብዎት ለማየት ሊንኩን ይንኩ።",
        "ሊንኩን ይንኩ፣ ከዚያ ካርዱን ያንሸራትቱ፦ ለመዝለል ወደ ግራ፣ ፎቶዎቹንና ማንን ማግኘት እንዳለብዎት ለማየት ወደ ቀኝ።"
      ),
      agents: pair("1 ከmakaug ወኪል ነው፣ መጀመሪያ ይታያል።", "{n} ከmakaug ወኪሎች ናቸው፣ መጀመሪያ ይታያሉ።"),
      allAgents: "ሁሉም ከmakaug ወኪሎች ናቸው፣ ቡድናችንም አጣርቷቸዋል።",
      online: pair(
        "1 በመስመር ላይ የተገኘ ነው፣ አላጣራነውም፦ መጀመሪያ ይደውሉ፣ ማንኛውንም ክፍያ ከመፈጸምዎ በፊትም ቦታውን ይመልከቱ።",
        "{n} በመስመር ላይ የተገኙ ናቸው፣ አላጣራናቸውም፦ መጀመሪያ ይደውሉ፣ ማንኛውንም ክፍያ ከመፈጸምዎ በፊትም ቦታውን ይመልከቱ።"
      ),
      allOnline: pair(
        "ይህ በመስመር ላይ የተገኘ ነው፣ አላጣራነውም፦ መጀመሪያ ይደውሉ፣ ማንኛውንም ክፍያ ከመፈጸምዎ በፊትም ቦታውን ይመልከቱ።",
        "እነዚህ በመስመር ላይ የተገኙ ናቸው፣ አላጣራናቸውም፦ መጀመሪያ ይደውሉ፣ ማንኛውንም ክፍያ ከመፈጸምዎ በፊትም ቦታውን ይመልከቱ።"
      ),
      capped: "የመጀመሪያዎቹ {k} በካርዶችዎ ላይ አሉ። የመጨረሻው ካርድ ወደ ሁሉም {n} ይወስድዎታል።",
      more: "ሌላ አካባቢ፣ ዋጋ ወይም የክፍል ብዛት ይፈልጋሉ? እዚህ ይጻፉልኝ።",
      contact: "ማንን ማግኘት እንዳለብዎት ለማወቅ *CONTACT* ብለው ይመልሱ።",
      nothing: "*{where}* ከሚፈልጉት ጋር የሚመሳሰል በአሁኑ ጊዜ በmakaug.com ላይ የለም።",
      nothingAnywhere: "ከሚፈልጉት ጋር የሚመሳሰል በአሁኑ ጊዜ በmakaug.com ላይ የለም።",
      withTeam: "ጥያቄዎን ለቡድናችን አስተላልፈናል፦ ወኪሎቻችንን ጠይቀው የሚያገኙትን እዚህ ይልኩልዎታል።",
      meanwhile: "እስከዚያ ድረስ፣ ከጠየቁት ጋር በጣም የሚቀራረቡት እነዚህ ናቸው፦",
      rentOrBuy: "*መከራየት* ወይስ *መግዛት* ይፈልጋሉ? ከበጀትዎ ጋር ይንገሩኝ፣ የሚስማማዎትን እፈልግልዎታለሁ።",
      again: "የShuffle ካርዶችዎ ከላይ አሉ 🙂 እንደገና እነሆ፦",
      thanks: "ምንም አይደለም 🙂 የShuffle ካርዶችዎ እዚህ አሉ፦",
      beds: pair("1 መኝታ ክፍል", "{n} መኝታ ክፍሎች"),
      upTo: "እስከ {x}",
      from: "ከ{x} ጀምሮ",
      month: "በወር",
      homes: { house: "ቤት", apartment: "አፓርትመንት", room: "ክፍል", shop: "ሱቅ", office: "ቢሮ", plot: "ቦታ", land: "መሬት" },
      closeBadge: "ከጠየቁት ጋር የሚቀራረብ",
      seeAll: "ሁሉንም {n} ይመልከቱ",
      search: "ፍለጋውን ይቀይሩ",
      ask: "በWhatsApp ይጠይቁ",
      terms: "ውሎች",
      gone: "እነዚህ ካርዶች አሁን የሉም። እንደገና ይፈልጉ፣ ወይም በWhatsApp ይጠይቁን።",
      loading: "ካርዶችዎን እያዘጋጀን ነው…",
      list: "እንደ ዝርዝር ይመልከቷቸው",
      share: "ከmakaug በWhatsApp"
    },
    ar: {
      what: {
        sale: arabic("عقارًا واحدًا للبيع", "عقارين للبيع", "{n} عقارات للبيع", "{n} عقارًا للبيع"),
        rent: arabic("منزلًا واحدًا للإيجار", "منزلين للإيجار", "{n} منازل للإيجار", "{n} منزلًا للإيجار"),
        student: arabic("غرفة طلابية واحدة", "غرفتين للطلاب", "{n} غرف للطلاب", "{n} غرفة للطلاب"),
        commercial: arabic("مكانًا تجاريًا واحدًا", "مكانين تجاريين", "{n} أماكن تجارية", "{n} مكانًا تجاريًا"),
        land: arabic("قطعة أرض واحدة", "قطعتي أرض", "{n} قطع أرض", "{n} قطعة أرض"),
        any: arabic("عقارًا واحدًا", "عقارين", "{n} عقارات", "{n} عقارًا")
      },
      and: " و",
      place: { in: "في {p}", along: "على {p}", near: "بالقرب من {p}", within: "بالقرب من {p}", me: "بالقرب منك" },
      title: "{what} {where}",
      found: "وجدنا *{what}*{close}.",
      close: arabic("، وواحدًا قريبًا مما طلبته", "، واثنين قريبين مما طلبته", "، و{n} قريبة مما طلبته", "، و{n} قريبة مما طلبته"),
      ready: pair("بطاقة التصفّح السريع جاهزة لك", "بطاقات التصفّح السريع جاهزة لك"),
      how: pair(
        "اضغط على الرابط لترى الصور والخريطة ومن تتواصل معه.",
        "اضغط على الرابط ثم اسحب البطاقة: يسارًا للتخطّي، ويمينًا لترى الصور ومن تتواصل معه."
      ),
      agents: pair("واحد منها من وكيل لدى makaug، ويظهر أولًا.", "{n} منها من وكلاء makaug، وتظهر أولًا."),
      allAgents: "كلها من وكلاء makaug، وقد راجعها فريقنا.",
      online: pair(
        "واحد منها وُجد عبر الإنترنت ولم نتحقق منه: اتصل أولًا، وشاهد المكان قبل أن تدفع أي مبلغ.",
        "{n} منها وُجدت عبر الإنترنت ولم نتحقق منها: اتصل أولًا، وشاهد المكان قبل أن تدفع أي مبلغ."
      ),
      allOnline: pair(
        "وُجد هذا العقار عبر الإنترنت ولم نتحقق منه: اتصل أولًا، وشاهد المكان قبل أن تدفع أي مبلغ.",
        "وُجدت هذه عبر الإنترنت ولم نتحقق منها: اتصل أولًا، وشاهد المكان قبل أن تدفع أي مبلغ."
      ),
      capped: "أول {k} على بطاقاتك. والبطاقة الأخيرة تأخذك إليها كلها ({n}).",
      more: "تريد منطقة أو سعرًا أو عدد غرف آخر؟ اكتب لي هنا.",
      contact: "أجب بكلمة *CONTACT* وسأخبرك بمن تتواصل معه.",
      nothing: "لا يوجد حاليًا على makaug.com ما يطابق طلبك *{where}*.",
      nothingAnywhere: "لا يوجد حاليًا على makaug.com ما يطابق طلبك.",
      withTeam: "أرسلنا طلبك إلى فريقنا: سيسألون وكلاءنا ويرسلون لك هنا ما يجدونه.",
      meanwhile: "وفي هذه الأثناء، هذا أقرب ما لدينا إلى ما طلبته:",
      rentOrBuy: "هل تريد *الإيجار* أم *الشراء*؟ أخبرني مع ميزانيتك لأجد لك الأنسب.",
      again: "بطاقاتك موجودة في الأعلى 🙂 ها هي مرة أخرى:",
      thanks: "على الرحب والسعة 🙂 بطاقاتك هنا:",
      beds: arabic("غرفة نوم واحدة", "غرفتا نوم", "{n} غرف نوم", "{n} غرفة نوم"),
      upTo: "حتى {x}",
      from: "من {x}",
      month: "شهريًا",
      homes: { house: "منزل", apartment: "شقة", room: "غرفة", shop: "محل", office: "مكتب", plot: "قطعة أرض", land: "أرض" },
      closeBadge: "قريب مما طلبته",
      seeAll: "عرض الكل ({n})",
      search: "تغيير البحث",
      ask: "اسأل على واتساب",
      terms: "الشروط",
      gone: "لم تعد هذه البطاقات موجودة. ابحث من جديد، أو اسألنا على واتساب.",
      loading: "نجهّز بطاقاتك…",
      list: "عرضها كقائمة",
      share: "من makaug على واتساب"
    }
  };

  function langOf(lang) {
    const code = String(lang || "").toLowerCase().split(/[-_]/)[0];
    return WORDS[code] ? code : "en";
  }

  function wordsFor(lang) {
    return WORDS[langOf(lang)];
  }

  function typeOf(type) {
    const clean = String(type || "").toLowerCase();
    if (clean === "students") return "student";
    return TYPES.includes(clean) ? clean : "any";
  }

  function fill(template, values) {
    return String(template || "").replace(/\{([a-z]+)\}/g, (all, key) => (values && values[key] !== undefined && values[key] !== null ? String(values[key]) : ""));
  }

  /** "Kisaasi, Kyanja and Ntinda", with the language's own "and". */
  function namesOf(names, lang) {
    const list = (Array.isArray(names) ? names : [names]).map((name) => String(name || "").trim()).filter(Boolean);
    if (list.length < 2) return list[0] || "";
    return list.slice(0, -1).join(langOf(lang) === "ar" ? "، " : ", ") + wordsFor(lang).and + list[list.length - 1];
  }

  /** "in Rubaga", "along Gayaza Road", "near you", or nothing when no place was said. */
  function where(place, lang) {
    const at = place && typeof place === "object" ? place : {};
    const w = wordsFor(lang);
    if (at.kind === "me") return w.place.me;
    const names = namesOf(at.names, lang);
    if (!names) return "";
    const kind = w.place[at.kind] ? at.kind : "in";
    const miles = w.miles && Number(at.miles) > 0 ? w.miles(at.miles) : "";
    return fill(kind === "within" && !miles ? w.place.near : w.place[kind], { p: names, m: miles });
  }

  /** "12 homes to rent in Rubaga": what the page is headed, and its preview. */
  function title(deck, lang) {
    const d = deck || {};
    const w = wordsFor(lang);
    return fill(w.title, { what: w.what[typeOf(d.type)](d.total), where: where(d.place, lang) }).replace(/\s+/g, " ").trim();
  }

  /** The same, standing on its own: "Amayumba 12 ag'okupangisa e Rubaga". */
  function heading(deck, lang) {
    const said = title(deck, lang);
    return said.charAt(0).toUpperCase() + said.slice(1);
  }

  /** "We found *12 homes to rent in Rubaga*, and 3 close to what you asked for." */
  function found(deck, lang) {
    const d = deck || {};
    const w = wordsFor(lang);
    return fill(w.found, { what: title(d, lang), close: count(d.close) ? w.close(d.close) : "" });
  }

  /** "and 3 close to what you asked for", on its own, for under the page's heading. */
  function closeLine(deck, lang) {
    const n = count(deck && deck.close);
    if (n) return wordsFor(lang).close(n).replace(/^[\s,،]+/, "");
    return deck && deck.closest ? wordsFor(lang).closeBadge : "";
  }

  /** Nothing of what they asked for: said, passed to our team, and what comes instead. */
  function nothingThere(place, lang) {
    const w = wordsFor(lang);
    const at = where(place, lang);
    return [at ? fill(w.nothing, { where: at }) : w.nothingAnywhere, w.withTeam, w.meanwhile];
  }

  /** The kind of home asked for, in the language when we have the word. */
  function homeWord(home, lang) {
    const clean = String(home || "").trim().toLowerCase();
    if (!clean) return "";
    const single = clean.replace(/s$/, "");
    const homes = wordsFor(lang).homes || {};
    return homes[clean] || homes[single] || clean;
  }

  /** "2 bedrooms · house · up to USh 1M a month": what they asked for, said back. */
  function asked(deck, lang) {
    const d = deck || {};
    const w = wordsFor(lang);
    const bits = [];
    if (count(d.beds)) bits.push(w.beds(d.beds));
    // "House" and nothing else says nothing the line above it does not.
    const home = homeWord(d.home, lang);
    if (home && (bits.length || (d.budget && d.budget.text) || !/^(?:house|home|propert(?:y|ies)|place)s?$/i.test(String(d.home).trim()))) bits.push(home);
    if (d.budget && d.budget.text) {
      const price = String(d.budget.text) + (d.budget.monthly ? " " + w.month : "");
      bits.push(fill(d.budget.floor ? w.from : w.upTo, { x: price }));
    }
    const line = bits.join(" · ");
    return line ? line.charAt(0).toUpperCase() + line.slice(1) : "";
  }

  /** Whose they are: our agents' first, and what was found online, said once. */
  function sources(deck, lang) {
    const d = deck || {};
    const w = wordsFor(lang);
    const cards = count(d.cards);
    const agents = Math.min(count(d.agents), cards);
    const online = Math.min(count(d.online), cards);
    const lines = [];
    if (agents && agents === cards && cards > 1) lines.push("👔 " + w.allAgents);
    else if (agents && cards > 1) lines.push("👔 " + w.agents(agents));
    if (online) lines.push("🌐 " + (online === cards ? w.allOnline(online) : w.online(online)));
    return lines;
  }

  /**
   * "The first 100 are on your cards": only when there are more than the cards
   * hold. A search for anything (to rent, for sale, land) has no one page with
   * them all, so for that it ends there.
   */
  function capped(deck, lang) {
    const d = deck || {};
    if (!(count(d.total) > count(d.exact) && count(d.exact) > 0)) return "";
    const said = wordsFor(lang).capped;
    const line = typeOf(d.type) === "any" ? (said.match(/^[^.።]+[.።]/) || [said])[0] : said;
    return fill(line, { k: num(d.exact), n: num(d.total) });
  }

  /** "Rent" and "Buy", the two words the question is asked with. */
  function rentAndBuy(lang) {
    return Array.from(wordsFor(lang).rentOrBuy.matchAll(/\*([^*]+)\*/g), (match) => match[1].charAt(0).toUpperCase() + match[1].slice(1)).slice(0, 2);
  }

  /**
   * The whole WhatsApp message: how many, one link, and how to use it.
   * options: url (the link), card (what the only one is: "2-bed house · USh
   * 500K a month"), note (the rate a dollar budget was read at), endsWithQuestion
   * (something is asked under it, so nothing more is asked here).
   */
  function message(deck, lang, options) {
    const d = deck || {};
    const o = options || {};
    const w = wordsFor(lang);
    const one = count(d.cards) === 1;
    const said = asked(d, lang);
    const lines = ["🔎 " + (d.closest ? "*" + heading(d, lang) + "*" : found(d, lang))];
    if (said) lines.push("📝 " + said);
    if (o.note) lines.push(String(o.note).trim());
    if (one && o.card) lines.push("🏡 " + o.card);
    lines.push("", "🃏 *" + w.ready(d.cards) + "* 👇", String(o.url || ""), w.how(d.cards));
    const more = sources(d, lang);
    const rest = capped(d, lang);
    if (more.length || rest) lines.push("", ...more);
    if (rest) lines.push("📚 " + rest);
    const last = [];
    if (one) last.push(w.contact);
    // Homes to rent and homes for sale together: which of the two is asked.
    if (!o.endsWithQuestion) last.push(d.mixed && !one ? w.rentOrBuy : w.more);
    if (last.length) lines.push("", ...last);
    return lines.join("\n");
  }

  return {
    LANGS,
    TYPES,
    WORDS,
    langOf,
    wordsFor,
    typeOf,
    fill,
    num,
    where,
    title,
    heading,
    found,
    closeLine,
    homeWord,
    nothingThere,
    asked,
    sources,
    capped,
    rentAndBuy,
    message
  };
});
