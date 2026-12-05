# Short stays: where to find them for free, and host outreach drafts

Written 5 Dec 2026. Nothing here is sent or run on its own. No phone numbers or
names of people are kept in this file.

## 1. Free source queries (Kampala, Entebbe, Jinja)

Rule for every query: it must name a short stay (Airbnb, per night, short stay).
Plain "apartment for rent" brings in monthly rentals, and that is what filled the
stay queue with rentals before migration 272. A post with no nightly price is still
worth saving: it goes to the **Needs price** list in the staff short-stay desk.

### TikTok (free public pages, no key)

Hashtag feeds already read by the free sweep (`services/freeCategoryHashtagSources.js`):
`airbnbkampala`, `kampalaairbnb`, `shortstayuganda`, `entebbeairbnb`, `jinjaairbnb`,
and, added with this change, `airbnbuganda`, `ugandaairbnb`, `airbnbentebbe`,
`entebbeshortstay`, `kampalashortstay`, `jinjashortstay`, `pernightkampala`.

Search phrases to try by hand on tiktok.com/search (copy the post link into the
staff desk's "Add a place", or let the sweep find it):

- `airbnb kampala per night`, `airbnb entebbe per night`, `airbnb jinja per night`
- `apartment kampala per night`, `furnished apartment entebbe per night`
- `guest house jinja per night`, `guest house entebbe booking`
- `kampala airbnb 1 bedroom ugx per night`, `munyonyo airbnb`, `kololo airbnb`,
  `kisaasi airbnb`, `ntinda airbnb`, `najjera airbnb`, `bunga airbnb`

### YouTube (free search; the Data API's free daily quota covers it)

- `airbnb for rent kampala per night`, `airbnb entebbe`, `airbnb jinja`
- `short stay apartment kampala`, `furnished apartment per night kampala`
- `guest house for hire per night uganda`, `apartment tour kampala airbnb`
- Area words to add: Munyonyo, Kololo, Nakasero, Naguru, Ntinda, Bugolobi, Muyenga,
  Kisaasi, Kira, Najjera, Entebbe town, Kitoro, Njeru, Jinja town.

### X (queries only; not switched on)

Reading X posts through the X API is metered (this app caps it at 10,000 reads a
month in `services/xSourceDripService.js`), so it is **not free** and the short-stay
X harvest was left off. If Arthur decides to spend, these are the queries to use
with the existing drip (`lang:en`, no retweets):

- `("airbnb" OR "short stay") (kampala OR entebbe OR jinja) ("per night" OR "/night" OR "a night") -is:retweet`
- `("guest house" OR "apartment") (kampala OR entebbe OR jinja) "per night" -is:retweet`
- `("furnished apartment") (kampala OR entebbe OR jinja) ("daily" OR "per day") -is:retweet`

## 2. Host outreach drafts (nothing sent; no WhatsApp)

Found-online stays are never messaged by the desk. These are drafts for Arthur to
approve before anyone uses them, by email or a normal phone call only.
`{name}` and `{place}` are filled by hand.

**Call opener (about 20 seconds)**
"Hello {name}, I'm calling from MakAug, a Ugandan property site. I saw your
{place} on {platform} and we would like to list it for free so renters and visitors
can find it and call you directly. May I confirm the nightly price and the exact
area?"

**Email (subject: "List {place} on MakAug")**
"Hello {name},

I saw your {place} online. MakAug is a Ugandan property site and we would like to
list it so guests can find you and contact you directly. It costs nothing to be
listed with the details you already published.

To list it properly, could you reply with:
1. The price per night, in UGX or USD.
2. The exact area (for example Kisaasi, Bunga, Munyonyo).
3. Two or three clear photos of the place, if you have them.

If you would rather we did not list it, just tell us and we will leave it out.

Kind regards,
MakAug"

**If they say no / "take it down"**: reject the stay in the desk the same day and
note it. **If they ask about fees**: a non-agent host pays UGX 20,000 a month once
live; agent-plan short stays are included. Say nothing else about price.
