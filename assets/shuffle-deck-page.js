/*
 * makaug.com/s/<code>: the cards of a WhatsApp search (1 Jan 2027).
 *
 * The properties are already in the page (services/shuffleDeckPage.js), so the
 * cards are dealt as soon as assets/mobile-shuffle.js is here, before the
 * site's own script has arrived: on a slow line that is the difference between
 * a second and ten. When the site's script is ready it calls render() again
 * and the same cards get everything else: titles in the visitor's language,
 * the saved hearts, the agents.
 *
 * On a phone they are Shuffle cards; on a computer, or on "List", the site's
 * usual cards.
 */
(function () {
  "use strict";

  const words = window.MakaugShuffleDeckWords;
  const source = document.getElementById("shuffle-deck-data");
  if (!words || !source) return;
  let deck = null;
  try { deck = JSON.parse(source.textContent || "null"); } catch (_error) { deck = null; }
  if (!deck || !Array.isArray(deck.rows) || !deck.rows.length) return;

  const SCOPE = "shuffle";
  const WHATSAPP = "https://wa.me/256780863394";
  const plain = new Map();
  let appItems = null;

  const byId = (id) => document.getElementById(id);
  const lang = () => words.langOf(document.documentElement.getAttribute("lang") || deck.lang);
  const shuffle = () => window.MakaugMobileShuffle;
  const appReady = () => typeof window.upsertPropertyForUi === "function" && typeof window.propCard === "function";

  function escapeHtml(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /** A property as the cards read it, before the site's own script can say it better. */
  function plainItem(row) {
    const id = String(row.id);
    if (!plain.has(id)) {
      plain.set(id, {
        ...row,
        img: row.primary_image_url || "",
        beds: row.bedrooms,
        baths: row.bathrooms,
        subtype: row.property_type,
        _shufflePrice: row._price
      });
    }
    return plain.get(id);
  }

  function itemsNow() {
    if (appItems) return appItems;
    if (!appReady()) return deck.rows.map(plainItem);
    const made = deck.rows.map((row) => {
      const before = plain.get(String(row.id));
      let item = null;
      try { item = window.upsertPropertyForUi(row); } catch (_error) { item = null; }
      if (!item) return plainItem(row);
      // Its picture was already found good: not looked for again.
      if (before && before._shuffleGuardOk) {
        ["_shuffleGuardOk", "_shuffleGuardDetailTried", "_shufflePictureTried", "_shuffleNoDetailFetch", "img", "primary_image_url", "images"].forEach((key) => {
          if (before[key] !== undefined) item[key] = before[key];
        });
      }
      return item;
    });
    appItems = made;
    return appItems;
  }

  /** "Close to what you asked for · 2.3 km", on the ones that are only that. */
  function noteFor(item) {
    const notes = deck.facts && deck.facts.notes ? deck.facts.notes : {};
    const id = String((item && (item.backend_id || item.id)) || "").toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(notes, id)) return "";
    return [words.wordsFor(lang()).closeBadge, notes[id]].filter(Boolean).join(" · ");
  }

  /** The card makaug draws for every listing, when its own pictures cannot be shown. */
  function pictureFor(item) {
    const id = String((item && (item.backend_id || item.id)) || "");
    return id ? "/og/property/" + encodeURIComponent(id) + ".jpg?v=3&lang=" + lang() : "";
  }

  function links() {
    const w = words.wordsFor(lang());
    const facts = deck.facts || {};
    const browse = /^\/[a-z]/i.test(String(facts.browse || "")) ? facts.browse : "/";
    const more = Number(facts.total) > Number(facts.exact) && words.typeOf(facts.type) !== "any";
    const onSite = (path) => /^\/[a-z]/i.test(String(path || ""));
    if (facts.mixed && onSite(facts.browseRent) && onSite(facts.browseSale)) {
      const [rent, buy] = words.rentAndBuy(lang());
      return [
        { key: "rent", label: rent, href: facts.browseRent, primary: true },
        { key: "buy", label: buy, href: facts.browseSale, primary: true },
        { key: "ask", label: w.ask, href: WHATSAPP, external: true }
      ];
    }
    return [
      more ? { key: "all", label: words.fill(w.seeAll, { n: words.num(facts.total) }), href: browse, primary: true } : null,
      { key: "search", label: w.search, href: browse, primary: !more },
      { key: "ask", label: w.ask, href: WHATSAPP, external: true }
    ].filter(Boolean);
  }

  const options = {
    get gridEl() { return byId("shuffle-grid"); },
    keepOrder: true,
    keepAll: true,
    cardNote: noteFor,
    pictureFor,
    end: () => ({ links: links() })
  };

  function plainCard(item) {
    const place = [item.area, item.district].filter((part, index, all) => part && all.indexOf(part) === index).join(", ");
    const id = encodeURIComponent(String(item.id));
    return '<a href="/property/' + id + '" class="mk-deck-first-card">'
      + '<span class="mk-deck-first-photo"><img src="' + escapeHtml(item.img || pictureFor(item)) + '" alt="' + escapeHtml(item.title) + '" loading="lazy" decoding="async"></span>'
      + '<span class="mk-deck-first-words"><strong>' + escapeHtml(item._shufflePrice || "") + "</strong><span>" + escapeHtml(item.title) + "</span><small>" + escapeHtml(place) + "</small></span></a>";
  }

  function gridCard(item, number) {
    let card = "";
    if (appReady()) {
      try { card = window.propCard(item); } catch (_error) { card = ""; }
    }
    const note = noteFor(item);
    // Numbered as in the chat: "the second one" is number 2 here too.
    return '<div class="mk-deck-item"><span class="mk-deck-number" data-no-translate>' + number + (note ? " · " + escapeHtml(note) : "") + "</span>" + (card || plainCard(item)) + "</div>";
  }

  function drawWords() {
    const l = lang();
    const w = words.wordsFor(l);
    const facts = deck.facts || {};
    const title = byId("shuffle-deck-title");
    const sub = byId("shuffle-deck-sub");
    const foot = byId("shuffle-deck-foot");
    const heading = words.heading(facts, l);
    if (title) {
      title.textContent = heading;
      const head = title.closest(".mk-deck-head");
      if (head) head.setAttribute("dir", l === "ar" ? "rtl" : "ltr");
    }
    if (sub) sub.textContent = [words.closeLine(facts, l), words.asked(facts, l)].filter(Boolean).join(" · ");
    if (foot) {
      foot.setAttribute("dir", l === "ar" ? "rtl" : "ltr");
      const notes = words.sources(facts, l).map((line) => "<p>" + escapeHtml(line) + (line.startsWith("🌐") ? ' <a href="/terms">' + escapeHtml(w.terms) + "</a>" : "") + "</p>");
      const buttons = links().map((link) => '<a href="' + escapeHtml(link.href) + '"' + (link.external ? ' target="_blank" rel="noopener noreferrer"' : "") + ' data-deck-link="' + link.key + '">' + escapeHtml(link.label) + "</a>");
      foot.innerHTML = notes.join("") + '<div class="mk-deck-links">' + buttons.join("") + "</div>";
    }
    if (heading && document.title !== heading + " | makaug") document.title = heading + " | makaug";
  }

  /** Another search's place in its cards is not this one's. */
  function forgetOtherDeck(cards) {
    const session = cards.loadShuffleSession();
    if (!session || session.scope !== SCOPE) return;
    const from = String(session.returnUrl || "").split(/[?#]/)[0].replace(/\/+$/, "");
    if (from !== window.location.pathname.replace(/\/+$/, "")) cards.clearShuffleSession();
  }

  function render() {
    const page = byId("page-shuffle");
    const grid = byId("shuffle-grid");
    if (!page || !grid) return false;
    drawWords();
    const items = itemsNow();
    grid.innerHTML = items.map((item, index) => gridCard(item, index + 1)).join("");
    const cards = shuffle();
    let dealt = false;
    if (cards && typeof cards.renderPropertyShuffleOrList === "function") {
      forgetOtherDeck(cards);
      dealt = cards.renderPropertyShuffleOrList(SCOPE, items, options);
    }
    if (!dealt) grid.classList.remove("hidden");
    const first = byId("shuffle-deck-first");
    if (first) first.remove();
    return dealt;
  }

  window.MakaugShuffleDeck = { render, deck, lang };

  // The site's words for a language come with a title of their own, a moment
  // after ours ("makaug.com – Jami me cato…"): this page keeps the cards' title.
  const titleTag = document.querySelector("head > title");
  if (titleTag && typeof MutationObserver === "function") {
    new MutationObserver(() => {
      const page = byId("page-shuffle");
      const mine = words.heading(deck.facts || {}, lang()) + " | makaug";
      if (page && page.classList.contains("active") && document.title !== mine) document.title = mine;
    }).observe(titleTag, { childList: true, characterData: true, subtree: true });
  }

  // The language changed in the menu: the words of this page change with it.
  let drawn = lang();
  if (typeof MutationObserver === "function") {
    new MutationObserver(() => {
      if (lang() === drawn) return;
      drawn = lang();
      render();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  }
  render();
})();
