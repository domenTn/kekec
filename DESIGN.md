# Kekec – planinski vodnik / Mountain Guide
## Design & feature spec (v0.4 — no trail geometry, difficulty-first)

> Working doc. English, with Slovenian domain terms kept as-is.
> **All numeric route data in here is indicative and must be verified before publishing.**

**Decisions locked in this revision:** trail geometry is **out of scope**. The site is a
bilingual **SI + EN** route reference whose primary payload is **accurate difficulty**.

---

## 1. What changed

**v0.1 → v0.2:** added the map. That made the *route*, not the mountain, the primary entity.

**v0.2 → v0.3:** JS allowed; bilingual SI/EN.

**v0.3 → v0.4, one big cut and one correction:**

1. **Trail geometry is dropped.** No traced lines, no GeoJSON, no mapshaper, no elevation
   profiles, no GPX. §2.2 of v0.3 estimated this at "roughly a day of grunt work" and
   called it the single biggest time sink — that estimate was optimistic, and it was
   buying the *least* safety-critical part of the product. What remains is what actually
   matters: **which routes exist, how hard each one is, and what that means for gear.**
   The map survives as **points, not lines** (§4).
2. **Difficulty is not one number per route.** Working through Triglav exposed a modelling
   bug that would have shipped: a single `difficulty` field per route makes the two
   *easiest* approaches to the most dangerous mountain in the country display as **lahka**.
   Fixed in §2.1 and §5.

Everything else from v0.1–v0.3 stays: tiered equipment list, V sili / 112, PZS scale,
bonton, slovarček, bilingual SI/EN, static generation.

---

## 2. The data that's left

### 2.1 Difficulty — the whole product now, so get it right

Slovenia has an official scale used on every signpost, so there is nothing to invent:

| PZS | Meaning | Gear implication |
|---|---|---|
| **lahka pot** | walking, no hands | boots |
| **zahtevna pot** | exposed sections, occasional hands, some varovala | boots, head for heights |
| **zelo zahtevna pot** | continuous varovala, real exposure | **čelada + samovarovalni komplet, always** |
| **brezpotje** | unmarked terrain | navigation, experience |

#### The two-field rule

A route to a summit is graded by **its hardest section**, not its average. On big mountains
the hardest section is usually shared with every other route up the same peak. So each
route carries **two** grades:

```jsonc
"difficulty":         "zelo-zahtevna",  // hardest grade anywhere on the route → drives GEAR
"approachDifficulty": "lahka",          // izhodišče → hut/plateau → drives ROUTE CHOICE
```

- **`difficulty` is the headline.** It is what the card shows, what the filter filters on,
  and what the gear list is derived from. It is never lower than the mountain's
  `commonSection.difficulty`.
- **`approachDifficulty` is the discriminator.** It is what actually distinguishes Krma from
  Tominškova, and it is the number a hiker uses to *pick* a route.
- Display them together, never apart:
  > **zelo zahtevna** · pristop lahka (do Planike) · *zadnji del skupen vsem smerem*

**Why this is non-negotiable:** with one field, "Triglav čez Krmo — lahka pot" is a page this
site could publish. Someone walks to Planika in trainers, looks at the ridge, and either
turns around having wasted a day or doesn't turn around. This is the single most consequential
design decision in the doc.

#### Sourcing

- **Type it in by hand.** ~10 min per route against PZS classification, a guidebook, or
  signpost photos. Do not automate.
- OSM `sac_scale` exists but **coverage in Slovenia is patchy**. Treat as a hint, never a source.
- **Facts are not copyrightable.** Verify elevation, gain, time and difficulty against
  Hribi.net or Gore-ljudje and re-state them. Never copy their prose — write your own.

**Verdict: easy to collect, high consequence if wrong. This is where the review effort goes.**

### 2.2 Trail geometry — cut

Deferred indefinitely. Tracing lines in geojson.io, Overpass stitching, GPX conversion,
`mapshaper -simplify`, elevation profiles from GURS LIDAR — all of it is out.

**What the site loses:** a line on a map, hover-to-scrub elevation profiles, GPX download.
**What the site does not lose:** anything a hiker needs to *choose* a route or *pack* for it.

Nobody navigates Triglav from a website. They navigate from markacije, a signpost, and
(if sensible) a dedicated GPS app. Route lines were the most expensive thing in the project
and the most redundant. Cut cleanly rather than shipping twelve half-traced lines.

**Re-entry path if it ever comes back:** the data model keeps an optional `geometry` field.
It is `null` everywhere and the build ignores it. Nothing else needs to change.

### 2.3 Points, not lines

Two coordinate pairs per route, both single points, both ~30 seconds to look up:

- `Mountain.coords` — the summit
- `Trailhead.coords` — the parking / izhodišče

That is enough for a marker map (§4), a "navigate here" link to the trailhead, and
weather lookups later. It is **not** a tracing job.

### 2.4 Multiple routes per mountain — the stress test

Triglav's marked walking routes to the summit. **Approach grades follow PZS classification
and standard guidebook grading; every row still needs a second reader before publishing.**

| Route | Izhodišče | Approach → | Approach grade | Full route grade | Approx. gain |
|---|---|---|---|---|---|
| **Čez Krmo** | Krma (~870 m) | Planika / Kredarica | **lahka** | zelo zahtevna | ~2000 m |
| **Čez Pokljuko** | Rudno polje (~1347 m) | Vodnikov dom → Planika | **lahka** | zelo zahtevna | ~1550 m |
| **Pot čez Prag** | Vrata (~1015 m) | Kredarica | **zahtevna** | zelo zahtevna | ~1850 m |
| **Čez Kot** | Kot (~900 m) † | Kredarica | **zahtevna** † | zelo zahtevna | ~1900 m |
| **Iz Bohinja** (Komarča → Sedmera jezera → Dolič) | Savica (~653 m) † | Dolič | **zahtevna** (Komarča) | zelo zahtevna | ~2350 m |
| **Tominškova pot** | Vrata (~1015 m) | Kredarica | **zelo zahtevna** | zelo zahtevna | ~1850 m |
| **Plemenice / Bamberjeva pot** | Zadnjica, Trenta (~700 m) † | summit ridge direct | **zelo zahtevna** | zelo zahtevna | ~2100 m |

† Lower-confidence figures — pin down before publishing.

**Read the two grade columns.** Seven routes, **three** approach grades
(2 lahka / 3 zahtevna / 2 zelo zahtevna), and **one** full-route grade. That is the whole
point of §2.1.

The shared section:

```jsonc
"commonSection": {
  "name": "Greben čez Mali Triglav",
  "difficulty": "zelo-zahtevna",
  "gear": ["celada", "samovarovalni-komplet"],
  "note": {
    "sl": "Skupen vsem smerem — velja ne glede na izbrano pot.",
    "en": "Common to every route — applies whichever approach you choose."
  }
}
```

Two design consequences:

- **`Mountain` is a hub page that lists `Route`s.** Grade, time and gain live on the Route.
  The Mountain page carries elevation, region, photo, `commonSection`, and a **route
  comparison table sorted by `approachDifficulty`** — that table is now the site's
  centrepiece, since it is what the map used to be.
- **`commonSection` propagates.** At build time, every route's `difficulty` is
  `max(routeDifficulty, mountain.commonSection.difficulty)` and every route's `gear` is a
  union with `commonSection.gear`. Not a rendering convention — a build step, so it cannot
  be forgotten on one route out of seven.

**Verdict: not hard, now that the model is right.**

---

## 3. Bilingual SI/EN

*(unchanged from v0.3 — reproduced because it still governs)*

### 3.1 Why EN is worth doing properly

Slovenia gets a large number of foreign hikers, concentrated on exactly the routes this site
covers. **The EN version needs *more* safety context than the SI version, not less.** A
Slovenian beginner grew up knowing 112 is the emergency number, that a red-and-white circle
is a Knafelčeva markacija, and that the koča probably will not take a card. A foreign
visitor knows none of that.

### 3.2 The rule that matters: do not translate proper nouns

**Route, mountain, valley and hut names stay Slovenian in both languages.** Rendering
"Tominškova pot" as "Tominšek Route" is a safety problem: the signpost at the junction says
*Tominškova pot*.

Pattern for EN: **Slovenian name first, gloss in parentheses on first mention.**

> Tominškova pot — starts from Vrata (a glacial valley north of Triglav)

Same for the PZS scale — *zahtevna* is the word painted on the sign:

> **zahtevna pot** — demanding: exposed sections, occasional use of hands, some cable

**Translated:** UI labels, prose, safety pages, equipment names, filters, glossary.
**Not translated:** mountain / route / valley / hut / region proper nouns, PZS scale labels,
"markacija", "koča", "žig".

### 3.3 Implementation

```
/sl/gore/triglav              /en/mountains/triglav
/sl/poti/triglav-tominskova   /en/routes/triglav-tominskova
```

Path segments translated, **slug ID identical across languages**. `/` serves SI. Emit
`<link rel="alternate" hreflang="sl|en|x-default">`, set `<html lang>`, and make the language
switcher land on *the same page*, never the homepage.

Localized fields are objects (`{ "sl": "…", "en": "…" }`). UI strings live in `i18n/sl.json`
and `i18n/en.json`, keyed.

**Fallback policy:** SI is canonical. Missing EN renders SI with a visible
"Ni še prevedeno / Not yet translated" notice, and the build **warns on every missing EN key**.

**Do not machine-translate the safety pages.** V sili, Vreme and Oprema are hand-written and
reviewed by someone other than the author.

---

## 4. The map — markers only

Leaflet + OpenTopoMap tiles, but the layers are **points**:

- summit markers, styled and labelled by `difficulty` (of the hardest route on that mountain)
- trailhead markers, each linking out to a directions URL
- optional hut markers

Click a marker → side panel with the mountain card and its route table.

**No polylines. No GeoJSON files. No tracing.**

Deliberately: a marker map answers *"what's near me / in this region"*, which is a real
question and the one a beginner actually asks. It answers it with data the model already
holds (§2.3). A line map answers *"where exactly does the path go"*, which this site should
not be answering anyway.

**Architecture: progressive enhancement, not an SPA.** Every page is real static HTML at build
time; the map, filters and search enhance it. Pages work when tiles fail or signal drops —
the normal condition in the mountains — and screen readers and search engines get real content.

**Accessibility:** the map is an enhancement. Every mountain and route also exists as an
ordinary linked list. Text alternative on the map container, all controls keyboard-reachable,
and **never encode difficulty by colour alone** — always pair with a label or icon.

### 4.1 What JS is for now

1. **Real search.** Client-side over the JSON, no backend. Names, regions, trailheads.
2. **Sort and filter** — by `approachDifficulty`, `difficulty`, gain, time, region, season.
   With geometry gone this is the primary way to explore the site.
3. **Start-time helper** (§4.2) — hydrates a static value into a live one.
4. **Offline support (service worker).** No signal on these routes, which is exactly when
   someone wants the route page and the emergency page. The site is now small enough to
   cache in full. Cache tiles **opportunistically as viewed — never pre-fetch a region**
   (OpenTopoMap usage policy).

Cut with geometry: interactive elevation profiles, GPX download, hover-to-scrub.

### 4.2 Weather and start time — the answer to the open question

Three features were on the table. They are not equally good.

| Feature | Verdict | Why |
|---|---|---|
| **Current temperature at trailhead** | **Cut** | Actively misleading. Vrata (1015 m) at 18 °C means roughly **6 °C** on the summit (2864 m) before wind chill. Publishing the trailhead number invites exactly the wrong packing decision. |
| **Live forecast (Open-Meteo)** | **Defer to v2** | Real value, real risk: a generic model grid point will sometimes disagree with **ARSO's mountain forecast**, which is the authoritative source Slovenian hikers use. Being the second-best forecast on someone's phone is worse than not being a forecast at all. v1 links out to ARSO and to the **Kredarica station (2514 m)**, which is real measured mountain data. |
| **"When should I start?"** | **Build it — MVP** | The best of the three, and it needs **no API at all.** |

**The start-time helper**, computed at build time from fields already required:

- **Storm rule.** Julian Alps summer convection typically builds through the early afternoon.
  Target: off the exposed section by ~14:00.
  `startBy = 14:00 − timeUpMin − breaks`
  > Tominškova pot: 6 h 40 up. **Leave Vrata by 06:30** to clear the ridge before the
  > afternoon storm window.
- **Daylight check.** `timeUpMin + timeDownMin` against sunrise/sunset for the month
  (a static table, computed once — Slovenia is one small latitude band).
  > 11 h 40 round trip. In September that does not fit in one day from Vrata — plan a
  > night at Kredarica.
- **Lapse-rate line.** −0.65 °C per 100 m, applied to the mountain's own elevation:
  > Summit is ~12 °C colder than the trailhead, before wind.

All three are static text on the route page. JS optionally upgrades the first to "if you left
right now…". This is the feature that turns the site from a list into advice, and it costs a
build-script function rather than an integration.

---

## 5. Data model

Plain JSON files, no database. No `geo/` directory.

```
data/
  mountains.json
  routes.json
  trailheads.json
  huts.json
i18n/
  sl.json
  en.json
```

```jsonc
// mountains.json
{
  "id": "triglav",
  "name": "Triglav",                     // not localized
  "elevation": 2864,
  "region": "julijske-alpe",
  "coords": [46.3785, 13.8370],
  "summary": { "sl": "…", "en": "…" },   // own prose, 2–3 sentences
  "commonSection": {
    "name": "Greben čez Mali Triglav",
    "difficulty": "zelo-zahtevna",
    "gear": ["celada", "samovarovalni-komplet"],
    "note": {
      "sl": "Skupen vsem smerem — velja ne glede na izbrano pot.",
      "en": "Common to every route — applies whichever approach you choose."
    }
  },
  "hutIds": ["kredarica", "planika", "dom-valentina-stanica"],
  "photo": { "src": "…", "alt": { "sl": "…", "en": "…" }, "credit": "…", "license": "…" }
}
```

```jsonc
// routes.json
{
  "id": "triglav-cez-krmo",
  "mountainId": "triglav",
  "name": "Čez Krmo",              // not localized
  "trailheadId": "krma",

  "difficulty": "zelo-zahtevna",   // hardest grade on the route; build-enforced ≥ commonSection
  "approachDifficulty": "lahka",   // izhodišče → hut/plateau
  "approachEndsAt": "planika",     // hutId or free label — where the approach grade stops applying

  "viaFerrata": true,
  "gainM": 2000,
  "distanceKm": 13.0,
  "timeUpMin": 420,                // ALWAYS one-way
  "timeDownMin": 330,
  "shape": "linijska",             // linijska | krozna
  "season": {
    "from": 7, "to": 10,
    "note": { "sl": "Snežišča pogosto do julija.", "en": "Snowfields often persist into July." }
  },
  "water": { "sl": "V Krmi zadnja voda pri koči.", "en": "Last water at the hut in Krma." },
  "gear": ["celada", "samovarovalni-komplet"],
  "description": { "sl": "…", "en": "…" },
  "geometry": null,                // reserved, unused — see §2.2
  "verified": { "source": "PZS / lasten obisk", "date": "2026-05-01" }
}
```

Non-negotiable conventions:

- **`difficulty` ≥ `mountain.commonSection.difficulty`, enforced at build.** The build fails,
  not warns, if a route grades below the shared section it must cross. §2.1.
- **`approachDifficulty` is required** where a `commonSection` exists. Without it the
  comparison table has nothing to compare.
- **`timeUpMin` is one-way**, matching Slovenian signposts. Render as
  `7 h (v eno smer) · ~12 h 30 skupaj` / `7 h (one way) · ~12 h 30 return`.
- **`gainM` is required.** Better effort signal than summit elevation. Nanos at 1262 m is a
  real workout; Krvavec at 1853 m from the gondola is a stroll.
- **`season` is required.** Snowfields on north faces into June/July are the number one
  beginner hazard in Slovenia.
- **`difficulty`, `approachDifficulty` and `gear` are enum keys, never free text** — they
  drive filters, marker styling, the gear list and both translations.

---

## 6. Pages

Each exists at `/sl/…` and `/en/…`.

| SI | EN | Content |
|---|---|---|
| **Domov** | Home | Pitch, marker map, 3 genuinely beginner-friendly routes, disclaimer |
| **Zemljevid** | Map | Marker map + filters + search |
| **Gore** | Mountains | Grid of mountain cards → hub pages |
| `gore/<id>` | `mountains/<id>` | Hub: elevation, photo, **`commonSection` warning above the fold**, **route comparison table**, huts |
| `poti/<id>` | `routes/<id>` | Route detail: both grades, all fields, gear, **start-time helper**, ARSO link, trailhead directions |
| **Oprema** | Gear | Tiered checklist (vedno / poleti / pozimi / zavarovane poti), printable |
| **Nasveti** | Advice | General safety |
| **V sili** | Emergency | 112, GRZS, what to report, distress signal (6× per minute) |
| **Vreme** | Weather | Why mountain weather differs, −0.65 °C per 100 m, afternoon storms, ARSO + Kredarica station |
| **Bonton** | Etiquette | Pozdrav, spuščajoči se umakne, ne režeš serpentin, zapiraj ograje |
| **Slovarček** | Glossary | markacija, sedlo, greben, žleb, melišče, snežišče, žig, brezpotje |
| **Viri** | Sources | PZS, ARSO, GRZS, OSM attribution, photo credits |

**EN-only additions** — short explainer boxes a Slovenian reader does not need: the PZS
difficulty system, Knafelčeva markacija, 112 and how mountain rescue works here, **huts are
often cash-only**, planinska izkaznica (PZS membership: rescue cover + hut discounts),
Triglav National Park rules.

**One new page-level rule:** any mountain with a `commonSection` renders its warning **above**
the route table, not below it. The table sorted by `approachDifficulty` puts "lahka" at the
top of the page; the warning has to arrive first.

---

## 7. Build pipeline

```
data/*.json ──┐
i18n/*.json ──┴──▶ build script ──▶ dist/sl/  dist/en/
                                     (static HTML, CSS, JS)
```

One script, no framework, **no geo toolchain** (`mapshaper`, `togeojson`, `d3-geo`,
overpass-turbo and geojson.io are all dropped — that was most of the tooling).

The build script must:
- emit both language trees from one data source
- **propagate `commonSection`** into every route's `difficulty` and `gear` (§2.4)
- compute the **start-time and daylight lines** for every route (§4.2)
- **warn** on any missing EN string
- **fail** on: any route missing `gainM`, `season`, `difficulty` or `verified`; any route
  whose `difficulty` is below its mountain's `commonSection.difficulty`; any route with a
  `commonSection` mountain and no `approachDifficulty`

Runtime JS stays small and hand-written: Leaflet markers, a search index, filters, the service
worker. No bundler.

---

## 8. Phasing

**MVP** — 8 mountains, 12 routes, marker map, difficulty + region filters, gear checklist,
V sili page, start-time helper, **both languages complete**. Include **Triglav with all
seven routes** — it is now cheap (no tracing) and it is the case that proves the two-field
difficulty model.

**v2** — search, live weather via Open-Meteo (with the ARSO caveat in §4.2 resolved), 20+
mountains with real regional spread (Pohorje, Boč, Kum, Nanos, Slavnik, Peca, Krn — not just
Gorenjska), hut data.

**v3** — offline / service worker, print stylesheet producing a one-page route sheet you can
carry in a pocket, dark mode.

**Not planned** — trail geometry, elevation profiles, GPX.

Bilingual is in the MVP deliberately: retrofitting i18n after the templates exist is
significantly more work than building with it from the start.

With geometry gone, the MVP is content work and a build script. The critical path is now
**difficulty review**, not tracing.

---

## 9. Risks

| Risk | Mitigation |
|---|---|
| **A route displays a grade lower than the section it must cross** | Two-field model (§2.1); `commonSection` propagated at build; build **fails** on violation |
| **`commonSection` warning appears below the fold** | Page-level rule in §6; check at review |
| Wrong times or difficulty → someone gets hurt | Prominent disclaimer; `verified` field on every route; build fails on unverified routes; **second reader on every grade** |
| Bilingual doubles the content workload | Cap MVP route count; SI canonical with visible fallback |
| Half-translated pages shipping silently | Build warns on every missing EN key |
| Machine-translated safety copy being wrong | V sili / Vreme / Oprema hand-written and reviewed |
| Translated proper nouns making signposts unfindable | §3.2 rule enforced in review |
| Overreliance on OSM `sac_scale` | Hand-enter PZS difficulty; treat OSM as a hint only |
| Copying Hribi.net descriptions | Facts yes, prose never — write your own |
| Gorenjska-only bias | `region` required; enforce spread at review |
| **Marker map read as a navigation tool** | No lines to mislead; disclaimer names markacije and a GPS app as the actual navigation |
| **Trailhead temperature mistaken for summit conditions** | Feature cut (§4.2); lapse-rate line shipped instead |
| JS failure or no signal leaves a blank page | Static generation + progressive enhancement (§4) |
| Tile usage policy violation via offline pre-fetch | Cache tiles opportunistically only (§4.1) |

---

## 10. Sources & licensing

| Source | Use | Terms |
|---|---|---|
| **OpenStreetMap** | Summit / trailhead / hut coordinates | ODbL — "© OpenStreetMap contributors" attribution required |
| **OpenTopoMap** | Map tiles | CC-BY-SA + tile usage policy — no bulk downloading |
| **PZS** | Difficulty classification, trail cadastre | Reference — **the primary source for §2.1** |
| **ARSO** | Weather | Link out, do not scrape |
| **GRZS** | 112 / rescue information | Reference |
| **Wikimedia Commons** | Photos | Per-image CC — record credit + license in `photo` |
| **Hribi.net / Gore-ljudje** | Fact-checking only | Copyrighted prose — do not copy |
| **Open-Meteo** | Live forecast (v2 only) | Free, keyless; attribute |

Footer disclaimer on every page, in both languages:

> *Informacije so informativne narave. Pred odhodom vedno preveri vreme in aktualno
> stanje poti.*
>
> *This information is indicative. Always check the weather and current trail
> conditions before setting out.*

---

## 11. Open questions

1. ~~Is JS forbidden?~~ **No — resolved, v0.3 §4.**
2. ~~Slovenian only, or SI/EN?~~ **Both — resolved, v0.3 §3.**
3. ~~Trail geometry?~~ **Out — resolved, §2.2.**
4. ~~Current temperature / forecast / start-time advice?~~ **Cut / defer to v2 / build in
   MVP — resolved, §4.2.**
5. Target route count for submission? MVP says 12 + Triglav's 7. Confirm.
6. Hosting — GitHub Pages is the obvious fit for a static build. Confirm?
7. **Who is the second reader on the difficulty grades?** With geometry gone this is the
   project's only remaining safety-critical dependency, and it should not be the person
   who entered them.
8. Who reviews the EN safety copy? Also not the person who wrote it.
