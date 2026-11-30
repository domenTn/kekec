import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Report } from './lib/report.js';
import { validate } from './lib/validate.js';
import { derive } from './lib/derive.js';
import { duration } from './lib/planner.js';
import { createI18n } from './lib/i18n.js';
import { alternate, urlRoute, urlMountain, urlPage, LANGS } from './lib/paths.js';
import { harder } from './lib/enums.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, ...p), 'utf8'));

const REAL = {
  mountains: readJson('data', 'mountains.json'),
  routes: readJson('data', 'routes.json'),
  trailheads: readJson('data', 'trailheads.json'),
  huts: readJson('data', 'huts.json')
};
const DICTS = { sl: readJson('i18n', 'sl.json'), en: readJson('i18n', 'en.json') };
const SLOVENIA = readJson('data', 'slovenia.json');

/** A minimal valid fixture: one mountain with a commonSection, one route up it. */
function fixture(overrides = {}) {
  const data = {
    mountains: [{
      id: 'testna-gora', name: 'Testna gora', elevation: 2000, region: 'julijske-alpe',
      coords: [46.2, 14.0], summary: { sl: 'Opis.', en: 'Summary.' },
      commonSection: {
        name: 'Skupni greben', difficulty: 'zelo-zahtevna',
        gear: ['celada', 'samovarovalni-komplet'],
        note: { sl: 'Skupen vsem smerem.', en: 'Common to every route.' }
      },
      hutIds: [], photo: null
    }],
    trailheads: [{ id: 'testno', name: 'Testno', elevation: 800, coords: [46.1, 14.0], region: 'julijske-alpe' }],
    huts: [],
    routes: [{
      id: 'testna-pot', mountainId: 'testna-gora', name: 'Testna pot', trailheadId: 'testno',
      difficulty: 'zelo-zahtevna', approachDifficulty: 'lahka', approachEndsAt: null,
      viaFerrata: true, gainM: 1300, distanceKm: 8, timeUpMin: 240, timeDownMin: 180,
      shape: 'linijska', season: { from: 7, to: 9, note: { sl: '', en: '' } },
      water: { sl: '', en: '' }, gear: [], description: { sl: 'Opis.', en: 'Description.' },
      geometry: null, verified: { source: 'test', date: '2026-01-01', secondReader: 'test' }
    }]
  };
  if (overrides.route) Object.assign(data.routes[0], overrides.route);
  if (overrides.mountain) Object.assign(data.mountains[0], overrides.mountain);
  return data;
}

function errorsFor(data) {
  const r = new Report();
  validate(data, r);
  return [...r.errors.keys()];
}

// --------------------------------------------------------------------------
// DESIGN.md §2.1 / §5 -- the single most consequential rule in the document.
// --------------------------------------------------------------------------

test('§5: a route graded below its commonSection FAILS the build', () => {
  // This is the exact page §2.1 says the site must never publish:
  // "Triglav čez Krmo — lahka pot".
  const errs = errorsFor(fixture({ route: { difficulty: 'lahka' } }));
  assert.equal(errs.length, 1, 'expected exactly one error');
  assert.match(errs[0], /graded "lahka" but must cross/);
  assert.match(errs[0], /hardest section/);
});

test('§5: the rule fails, it does not warn', () => {
  // §5 is explicit: "The build fails, not warns". Other, unrelated warnings (region
  // spread, a missing approachEndsAt) are expected on a one-mountain fixture -- what
  // matters is that the commonSection violation is never among them.
  const r = new Report();
  validate(fixture({ route: { difficulty: 'zahtevna' } }), r);
  assert.equal(r.failed, true);
  const asWarning = [...r.warnings.keys()].filter(w => /must cross|commonSection/.test(w));
  assert.deepEqual(asWarning, [], 'the commonSection rule must not be downgraded to a warning');
});

test('§5: approachDifficulty is required where a commonSection exists', () => {
  const errs = errorsFor(fixture({ route: { approachDifficulty: null } }));
  assert.equal(errs.length, 1);
  assert.match(errs[0], /commonSection but has no approachDifficulty/);
});

test('§5: approachDifficulty is NOT required without a commonSection', () => {
  const errs = errorsFor(fixture({
    mountain: { commonSection: null },
    route: { difficulty: 'lahka', approachDifficulty: null }
  }));
  assert.deepEqual(errs, []);
});

// --------------------------------------------------------------------------
// DESIGN.md §7 -- required fields.
// --------------------------------------------------------------------------

for (const [field, value, pattern] of [
  ['gainM', undefined, /missing gainM/],
  ['season', undefined, /missing season/],
  ['difficulty', undefined, /missing difficulty/],
  ['verified', undefined, /missing verified/]
]) {
  test(`§7: build fails on a route with no ${field}`, () => {
    const errs = errorsFor(fixture({ route: { [field]: value } }));
    assert.ok(errs.some(e => pattern.test(e)), `expected an error matching ${pattern}\ngot: ${errs.join('\n')}`);
  });
}

test('§5: difficulty must be an enum key, never free text', () => {
  const errs = errorsFor(fixture({ route: { difficulty: 'srednje težka' } }));
  assert.ok(errs.some(e => /unknown difficulty/.test(e)));
});

test('a route cannot gain less than the net climb to the summit', () => {
  // trailhead 800 m, summit 2000 m -> 1200 m minimum
  const errs = errorsFor(fixture({ route: { gainM: 900 } }));
  assert.ok(errs.some(e => /cannot be less than the net climb/.test(e)));
});

test('coords outside Slovenia fail (catches a swapped lat/lon)', () => {
  const errs = errorsFor(fixture({ mountain: { coords: [14.0, 46.2] } }));
  assert.ok(errs.some(e => /outside Slovenia/.test(e)));
});

// --------------------------------------------------------------------------
// DESIGN.md §2.4 -- propagation as a build step, "so it cannot be forgotten on
// one route out of seven".
// --------------------------------------------------------------------------

test('§2.4: commonSection raises a route difficulty via max()', () => {
  // Validation would reject this data; derive() is the second line of defence, so it
  // is tested independently of validation on purpose.
  const site = derive(fixture({ route: { difficulty: 'lahka' } }));
  const r = site.routes[0];
  assert.equal(r.authoredDifficulty, 'lahka');
  assert.equal(r.difficulty, 'zelo-zahtevna', 'no renderer may ever see the under-graded value');
  assert.equal(r.raisedByCommonSection, true);
});

test('§2.4: route gear is a union with commonSection gear', () => {
  const site = derive(fixture({ route: { gear: ['dereze'] } }));
  const gear = site.routes[0].gear;
  for (const g of ['celada', 'samovarovalni-komplet', 'dereze']) {
    assert.ok(gear.includes(g), `expected ${g} in ${gear.join(', ')}`);
  }
});

test('§2.4: the gear implication survives even when max() picks brezpotje', () => {
  // The caveat documented in enums.js: brezpotje outranks zelo-zahtevna for ordering,
  // but gear is unioned separately, so the helmet requirement cannot be lost.
  const site = derive(fixture({ route: { difficulty: 'brezpotje' } }));
  const r = site.routes[0];
  assert.equal(r.difficulty, 'brezpotje');
  assert.ok(r.gear.includes('celada'), 'commonSection gear must survive the max()');
  assert.ok(r.gear.includes('samovarovalni-komplet'));
});

test('§2.4: the comparison table sorts by approachDifficulty', () => {
  const site = derive(REAL);
  const triglav = site.mountains.find(m => m.id === 'triglav');
  const approaches = triglav.routes.map(r => r.approachDifficulty);
  const ranked = approaches.map(a => ({ lahka: 1, zahtevna: 2, 'zelo-zahtevna': 3 })[a]);
  assert.deepEqual(ranked, [...ranked].sort((a, b) => a - b), 'not sorted by approach grade');

  // §2.4's whole point: seven routes, three approach grades, one full-route grade.
  assert.equal(triglav.routes.length, 7);
  assert.equal(new Set(approaches).size, 3);
  assert.equal(new Set(triglav.routes.map(r => r.difficulty)).size, 1);
});

test('§2.1: the easiest approach on Triglav still reads zelo-zahtevna', () => {
  const site = derive(REAL);
  const krma = site.routes.find(r => r.id === 'triglav-cez-krmo');
  assert.equal(krma.approachDifficulty, 'lahka');
  assert.equal(krma.difficulty, 'zelo-zahtevna',
    'the failure mode §2.1 exists to prevent: "Triglav čez Krmo — lahka pot"');
});

// --------------------------------------------------------------------------
// Times on the route page.
// --------------------------------------------------------------------------

test('times read the way the guidebooks print them', () => {
  const site = derive(REAL);
  const t = site.routes.find(r => r.id === 'triglav-tominskova');
  assert.equal(duration(t.timeUpMin), '6 h 40', 'Tominškova pot: 6 h 40 up');
  assert.equal(duration(t.totalTimeMin), '11 h 40', 'and 11 h 40 there and back');
  assert.equal(duration(45), '45 min');
  assert.equal(duration(120), '2 h');
});

// --------------------------------------------------------------------------
// DESIGN.md §3 -- bilingual.
// --------------------------------------------------------------------------

test('§3.3: the language switcher lands on the same page, never the homepage', () => {
  const urls = [
    urlPage('home', 'sl'), urlPage('browse', 'sl'),
    urlMountain('triglav', 'sl'), urlRoute('triglav-tominskova', 'sl')
  ];
  for (const url of urls) {
    const there = alternate(url, 'sl', 'en');
    const back = alternate(there, 'en', 'sl');
    assert.equal(back, url, `${url} did not round-trip (via ${there})`);
  }
  assert.equal(alternate(urlRoute('triglav-tominskova', 'sl'), 'sl', 'en'), '/en/routes/triglav-tominskova/');
});

test('§3.3: the slug id is identical across languages', () => {
  for (const r of REAL.routes) {
    assert.equal(urlRoute(r.id, 'sl').split('/')[3], urlRoute(r.id, 'en').split('/')[3]);
  }
});

test('§3.3: SI is canonical -- a missing EN data field falls back and flags the page', () => {
  const report = new Report();
  const i18n = createI18n('en', DICTS, report);
  assert.equal(i18n.hadFallback(), false);
  assert.equal(i18n.loc({ sl: 'Samo slovensko', en: '' }, 'test field'), 'Samo slovensko');
  assert.equal(i18n.hadFallback(), true, 'the page must be able to render the "not yet translated" notice');
  assert.equal(report.warnings.size, 1, '§3.3: the build warns on every missing EN string');
});

test('§3.3: a missing SI string is a build failure, not a fallback', () => {
  const report = new Report();
  createI18n('sl', DICTS, report).t('no.such.key');
  assert.equal(report.failed, true);
});

test('§3.2: proper nouns are stored unlocalized and pass through both languages', () => {
  for (const lang of LANGS) {
    const i18n = createI18n(lang, DICTS, new Report());
    assert.equal(i18n.loc('Tominškova pot'), 'Tominškova pot');
  }
});

test('§3.2: PZS scale labels keep the Slovenian word in English', () => {
  const en = createI18n('en', DICTS, new Report());
  for (const key of ['lahka', 'zahtevna', 'zelo-zahtevna']) {
    assert.match(en.t(`difficulty.${key}`), new RegExp(key.replace('-', ' ')),
      'the sign at the junction says the Slovenian word');
  }
});

test('§3.3: EN has a string for every SI key', () => {
  const { have, total } = createI18n('en', DICTS, new Report()).coverage();
  assert.equal(have, total, `${total - have} EN keys missing`);
});

// --------------------------------------------------------------------------
// The real data set.
// --------------------------------------------------------------------------

test('the shipped data validates with no errors', () => {
  const report = new Report();
  validate(REAL, report);
  assert.deepEqual([...report.errors.keys()], []);
  assert.deepEqual([...report.warnings.keys()], []);
});

test('every route resolves its mountain and trailhead', () => {
  for (const r of derive(REAL).routes) {
    assert.ok(r.mountain, `${r.id} has no mountain`);
    assert.ok(r.trailhead, `${r.id} has no trailhead`);
  }
});

test('§9: every unreviewed grade is reported, not silently accepted', () => {
  const report = new Report();
  validate(REAL, report);
  const unreviewed = REAL.routes.filter(r => !r.verified.secondReader);
  assert.equal(report.reviews.length, unreviewed.length);
  assert.ok(unreviewed.length > 0, 'this data set is not yet reviewed; the count must be visible');
});

test('harder() is a total order over the PZS scale', () => {
  assert.equal(harder('lahka', 'zelo-zahtevna'), 'zelo-zahtevna');
  assert.equal(harder('zelo-zahtevna', 'lahka'), 'zelo-zahtevna');
  assert.equal(harder('zahtevna', 'zahtevna'), 'zahtevna');
  assert.throws(() => harder('lahka', 'nonsense'), /unknown difficulty/);
});

// --------------------------------------------------------------------------
// Page structure after the v0.5 cuts: Bonton, Slovarček, V sili, Zemljevid and
// Oprema no longer exist as pages; Gore and Poti are one index.
// --------------------------------------------------------------------------

import { PAGES } from './lib/paths.js';
import * as core from './render/pages-core.js';
import { layout } from './render/layout.js';

const renderCtx = (lang = 'sl') => ({
  i18n: createI18n(lang, DICTS, new Report()),
  site: { ...derive(REAL), slovenia: SLOVENIA }
});

test('the tabs are Domov, Poti, Načrtuj and Profil; the beginners guide is a page without a tab', () => {
  assert.deepEqual(PAGES.map(p => p.key), ['home', 'browse', 'plan', 'beginners']);
  assert.deepEqual(NAV_PAGES.map(p => p.key), ['home', 'browse', 'plan']);
  const i18n = createI18n('sl', DICTS, new Report());
  const html = layout({ i18n, url: urlPage('plan', 'sl'), title: 'x', body: '', activePage: 'plan' });
  const tabs = html.match(/<nav class="tabbar"[^>]*>(.*?)<\/nav>/s)[1];
  const hrefs = [...tabs.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(hrefs, ['/sl/', '/sl/gore/', '/sl/nacrtuj/', '/sl/moj-racun/']);
  assert.match(tabs, /href="\/sl\/nacrtuj\/" aria-current="page"/);
  assert.equal((tabs.match(/aria-current/g) ?? []).length, 1);
});

for (const gone of ['map', 'gear', 'emergency', 'etiquette', 'glossary', 'mountains', 'routes']) {
  test(`urlPage("${gone}") no longer resolves`, () => {
    assert.throws(() => urlPage(gone, 'sl'), /unknown page/);
  });
}

test('route detail URLs survive even though the routes index does not', () => {
  assert.equal(urlRoute('triglav-tominskova', 'sl'), '/sl/poti/triglav-tominskova/');
  assert.equal(urlRoute('triglav-tominskova', 'en'), '/en/routes/triglav-tominskova/');
});

test('the merged browse page lists every mountain and every route', () => {
  const ctx = renderCtx();
  const html = core.browsePage(ctx);
  // Mountains are anchors on this page now, not links to a hub page of their own.
  for (const m of ctx.site.mountains) assert.ok(html.includes(`id="${m.id}"`), `missing anchor ${m.id}`);
  for (const r of ctx.site.routes) assert.ok(html.includes(urlRoute(r.id, 'sl')), `missing ${r.id}`);
});

test('the home page leads with search, beginner routes and a way into the index', () => {
  const html = core.homePage(renderCtx());
  assert.ok(html.includes('id="q"'), 'search input');
  assert.ok(html.includes(urlPage('browse', 'sl')), 'link to Gore in poti');
  assert.ok(html.indexOf("home.beginnerHeading") === -1, 'heading is rendered, not left as a key');
  assert.ok(!html.includes('id="oprema"'), 'the gear checklist is no longer on the home page');
});

test('the home page asks one question, offers one big button and two shortcuts', () => {
  const ctx = renderCtx();
  const html = core.homePage(ctx);
  // The hero is a question, not a repeat of the site name the header already shows.
  assert.match(html, /<h1>Kam greš danes\?<\/h1>/);
  assert.ok(!html.includes(`<h1>${DICTS.sl['site.title']}`));
  assert.match(html, new RegExp(`<a class="cta" href="${urlPage('browse', 'sl')}">`));
  const tiles = [...html.matchAll(/<a class="tile[^"]*" href="([^"]+)"/g)].map(m => m[1]);
  // Weather, gear and fitness had tiles of their own, but all three opened the same
  // planner; the tiles left lead somewhere different from the tabs and the big button.
  assert.deepEqual(tiles, ['/sl/za-zacetnike/', '/sl/za-zacetnike/#sos']);
  assert.ok(!html.includes('?step='), 'no shortcuts into a planner step');
  assert.ok(!/<p class="lead">/.test(html), 'no lead paragraph');
});

test('the home page offers to continue a plan, hidden until the script finds one', () => {
  const html = core.homePage(renderCtx());
  assert.match(html, /<a class="resume" href="\/sl\/nacrtuj\/" data-resume hidden>/);
});

test('signed out, the header has no login links: the Profil tab is the one way in', () => {
  const i18n = createI18n('sl', DICTS, new Report());
  const html = layout({ i18n, url: urlPage('home', 'sl'), title: null, body: '', activePage: 'home' });
  const header = html.match(/<header class="site-header">(.*?)<\/header>/s)[1];
  assert.ok(!header.includes('/sl/prijava/'), 'no login link in the header');
  assert.ok(!header.includes('/sl/registracija/'), 'no register link in the header');
  assert.match(header, /<span class="account" data-account[^>]*><\/span>/);
});

test('the browse count reads as a sentence', () => {
  const ctx = renderCtx();
  const html = core.browsePage(ctx);
  const n = ctx.site.routes.length;
  assert.ok(html.includes(`Prikazanih <span id="f-count">${n}</span> od ${n} poti`));
});

test('every mountain has at least one route, so no browse block renders empty', () => {
  for (const m of derive(REAL).mountains) {
    assert.ok(m.routes.length > 0, `${m.id} has no routes`);
  }
});

test('the search index carries names, regions and trailheads (§4.1)', () => {
  const site = derive(REAL);
  // These are the three things §4.1 says search must cover.
  assert.ok(site.mountains.every(m => m.name && m.region));
  assert.ok(site.routes.every(r => r.name && r.trailhead?.name));
  assert.ok(site.trailheads.length >= 30, 'trailheads must be in the payload to be searchable');
});

test('regional spread: no longer a Gorenjska-only data set (§9)', () => {
  const regions = new Set(derive(REAL).mountains.map(m => m.region));
  assert.ok(regions.size >= 8, `only ${regions.size} regions represented`);
  for (const wanted of ['pohorje', 'primorska', 'notranjska', 'stajerska', 'prekmurje']) {
    assert.ok(regions.has(wanted), `missing ${wanted}`);
  }
});

// --------------------------------------------------------------------------
// v0.6: mountain hub pages removed, Viri out of the nav, multi-select filters.
// --------------------------------------------------------------------------

import { NAV_PAGES } from './lib/paths.js';

test('a mountain is an anchor on the browse page, not a page of its own', () => {
  assert.equal(urlMountain('triglav', 'sl'), '/sl/gore/#triglav');
  assert.equal(urlMountain('triglav', 'en'), '/en/mountains/#triglav');
  assert.equal(typeof core.mountainPage, 'undefined', 'mountainPage must not exist any more');
});

test('every mountain anchor a link points at actually exists on the browse page', () => {
  const ctx = renderCtx();
  const html = core.browsePage(ctx);
  for (const r of ctx.site.routes) {
    const anchor = urlMountain(r.mountainId, 'sl').split('#')[1];
    assert.ok(html.includes(`id="${anchor}"`), `route ${r.id} links to a missing anchor #${anchor}`);
  }
});

test('filters render as checkbox groups, so several can be selected at once', () => {
  const html = core.browsePage(renderCtx());
  const diffBoxes = [...html.matchAll(/name="difficulty" value="([a-z-]+)"/g)].map(m => m[1]);
  const regionBoxes = [...html.matchAll(/name="region" value="([a-z-]+)"/g)].map(m => m[1]);
  assert.ok(diffBoxes.length >= 3, `expected several difficulty checkboxes, got ${diffBoxes.length}`);
  assert.ok(regionBoxes.length >= 8, `expected several region checkboxes, got ${regionBoxes.length}`);
  assert.ok(!/<select/.test(html), 'single-select dropdowns should be gone');
});

test('the browse page carries its own search, keyed on diacritic-folded text', () => {
  const html = core.browsePage(renderCtx());
  assert.ok(html.includes('id="browse-q"'), 'search input');
  // "storzic" must match Storžič without the carons a visitor cannot type.
  const block = html.slice(html.indexOf('id="storzic"'));
  const key = block.match(/data-search="([^"]*)"/)[1];
  assert.ok(key.includes('storzic'), 'search key must be diacritic-folded');
  assert.ok(key.includes('jezersko'), 'search key must include trailhead names');
});

// --------------------------------------------------------------------------
// Data provenance.
// --------------------------------------------------------------------------

test('summit coordinates and elevations come from OSM, not from guesses', () => {
  for (const m of REAL.mountains) {
    assert.equal(m.coordsApprox, false, `${m.id} coordinates still approximate`);
    assert.match(m.coordsSource ?? '', /OpenStreetMap|OSM/, `${m.id} has no coordinate source`);
  }
});

test('trailhead elevations are DEM values at the trailhead coordinates', () => {
  for (const t of REAL.trailheads) {
    assert.match(t.elevationSource ?? '', /DEM/, `${t.id} elevation is not sourced`);
  }
});

test('every trailhead sits below its summit', () => {
  const site = derive(REAL);
  for (const r of site.routes) {
    assert.ok(r.trailhead.elevation < r.mountain.elevation,
      `${r.id}: trailhead ${r.trailhead.elevation} m is not below summit ${r.mountain.elevation} m`);
  }
});

test('at most one coordinate pair is still flagged approximate', () => {
  const approx = [...REAL.mountains, ...REAL.trailheads, ...REAL.huts].filter(x => x.coordsApprox);
  assert.ok(approx.length <= 1, `still approximate: ${approx.map(x => x.id).join(', ')}`);
});

test('the search hint is the placeholder, not a paragraph under the box', () => {
  for (const render of [core.homePage, core.browsePage]) {
    const html = render(renderCtx());
    assert.match(html, /placeholder="Išči po imenu gore/, 'hint must be the placeholder');
    assert.ok(!/id="[a-z-]*-hint"/.test(html), 'the separate hint paragraph must be gone');
    assert.ok(!/aria-describedby/.test(html), 'nothing left to describe the input');
  }
});

test('the browse page has no lead paragraph', () => {
  assert.ok(!core.browsePage(renderCtx()).includes('class="lead"'));
});

// --------------------------------------------------------------------------
// The route page.
// --------------------------------------------------------------------------

test('the route page shows the grade, the facts, the Moja tura box and the way there', () => {
  for (const lang of LANGS) {
    const ctx = renderCtx(lang);
    const route = ctx.site.routes.find(r => r.id === 'triglav-tominskova');
    const html = core.routePage({ ...ctx, route });
    assert.match(html, /class="grade-pair"/);
    assert.match(html, /<dl class="facts facts-wide">/);
    assert.ok(html.includes('6 h 40'), `${lang}: time up`);
    assert.match(html, /data-my-route="triglav-tominskova"/);
    assert.match(html, /openstreetmap\.org\/\?mlat=/, `${lang}: directions to the trailhead`);
    assert.ok(!html.includes('[['), `${lang}: no missing i18n keys`);
  }
});

// --------------------------------------------------------------------------
// The locator map: where in Slovenia a route is (render/locator.js).
// --------------------------------------------------------------------------

import { locatorMap, fromLjubljana } from './render/locator.js';
import { validateContent } from './lib/validate.js';

const RING = SLOVENIA.outline;                                  // [lon, lat]
const KM_LAT = 111.32, KM_LON = KM_LAT * Math.cos(46.15 * Math.PI / 180);
const peak = (id) => REAL.mountains.find(m => m.id === id);

/** Point in polygon by ray casting. The point is [lat, lon], like Mountain.coords. */
function inSlovenia([lat, lon]) {
  let inside = false;
  for (let i = 0, j = RING.length - 1; i < RING.length; j = i++) {
    const [xi, yi] = RING[i], [xj, yj] = RING[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Kilometres from a point to the nearest stretch of the border. */
function kmToBorder([lat, lon]) {
  const px = lon * KM_LON, py = lat * KM_LAT;
  let best = Infinity;
  for (let i = 1; i < RING.length; i++) {
    const ax = RING[i - 1][0] * KM_LON, ay = RING[i - 1][1] * KM_LAT;
    const dx = RING[i][0] * KM_LON - ax, dy = RING[i][1] * KM_LAT - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
  }
  return best;
}

test('every summit, trailhead and hut lies in Slovenia, or on its border', () => {
  // Golica, Stol, Košutnikov turn and Sotinski breg are on the border itself, and the
  // simplified outline passes up to a few hundred metres from them. A swapped lat/lon
  // or a slipped digit lands tens of kilometres out.
  for (const x of [...REAL.mountains, ...REAL.trailheads, ...REAL.huts].filter(x => x.coords)) {
    assert.ok(inSlovenia(x.coords) || kmToBorder(x.coords) < 0.5,
      `${x.id} at ${x.coords} is ${kmToBorder(x.coords).toFixed(1)} km outside Slovenia`);
  }
});

test('the outline follows the coast, not the territorial sea', () => {
  // The OSM national boundary runs out into the Gulf of Trieste. Drawn as land, that
  // sea gives the country a beak. Piran, at 13.564 E, is as far west as the coast goes.
  assert.deepEqual(RING.filter(([lon, lat]) => lat < 45.65 && lon < 13.56), []);
});

test('an outline in [lat, lon] order fails the build', () => {
  const content = {
    tips: [{ id: 'a', text: { sl: 'x' } }],
    guide: { lead: { sl: 'x' }, sections: [{ id: 'b', title: { sl: 'x' }, items: [{ sl: 'x' }] }] }
  };
  const ok = new Report();
  validateContent({ ...content, slovenia: SLOVENIA }, ok);
  assert.equal(ok.failed, false);
  const swapped = new Report();
  validateContent({ ...content, slovenia: { outline: RING.map(([lon, lat]) => [lat, lon]) } }, swapped);
  assert.equal(swapped.failed, true);
});

test('every route page shows where it is, on a map of Slovenia', () => {
  for (const lang of LANGS) {
    const ctx = renderCtx(lang);
    for (const route of ctx.site.routes) {
      const html = core.routePage({ ...ctx, route });
      const at = html.indexOf('<figure class="locator">');
      assert.ok(at > html.indexOf('class="route-head"'), `${lang} ${route.id}: no map under the title`);
      const map = html.slice(at, html.indexOf('</figure>', at) + 9);
      const [, h] = map.match(/<svg viewBox="0 0 600 (\d+)" role="img" aria-label="[^"]+"/);
      const pins = [...map.matchAll(/class="loc-pin" cx="([\d.]+)" cy="([\d.]+)"/g)];
      assert.equal(pins.length, 1, `${route.id}: one summit marker`);
      const [, x, y] = pins[0];
      assert.ok(x > 0 && x < 600 && y > 0 && y < +h, `${route.id}: the marker is off the map`);
      assert.ok(map.length < 2.5 * 1024, `${route.id}: the map is ${map.length} bytes`);
      assert.match(map, /openstreetmap\.org\/copyright/, 'the outline is ODbL: credit it');
    }
  }
});

test('the caption says how far from Ljubljana, and which way', () => {
  assert.deepEqual(fromLjubljana(peak('triglav').coords), { km: 63, dir: 'nw' });
  assert.deepEqual(fromLjubljana(peak('smarna-gora').coords), { km: 9, dir: 'n' });
  assert.deepEqual(fromLjubljana(peak('sneznik').coords), { km: 52, dir: 's' });
  assert.deepEqual(fromLjubljana(peak('boc').coords), { km: 88, dir: 'e' });

  for (const [lang, text] of [['sl', '63 km severozahodno od Ljubljane'], ['en', '63 km north-west of Ljubljana']]) {
    const ctx = renderCtx(lang);
    const route = ctx.site.routes.find(r => r.id === 'triglav-cez-krmo');
    assert.ok(core.routePage({ ...ctx, route }).includes(text), `${lang}: "${text}"`);
  }
});

test('the map keeps true proportions: distances on it match distances on the ground', () => {
  const ctx = renderCtx();
  const offset = (id) => {
    const svg = locatorMap({ i18n: ctx.i18n, outline: RING, coords: peak(id).coords, name: id });
    const [, px, py] = svg.match(/class="loc-pin" cx="([\d.]+)" cy="([\d.]+)"/);
    const [, cx, cy] = svg.match(/class="loc-city" cx="([\d.]+)" cy="([\d.]+)"/);
    return [px - cx, py - cy];                                   // from Ljubljana, y down
  };
  // Directions: Triglav up and left of Ljubljana, Snežnik below it, Boč to the right.
  const [tx, ty] = offset('triglav'), [sx, sy] = offset('sneznik'), [bx] = offset('boc');
  assert.ok(tx < 0 && ty < 0 && sy > 0 && bx > 0);
  // Scale: Triglav is mostly west of Ljubljana and Snežnik due south, so a projection
  // that stretched east-west would get their ratio wrong by a third.
  const ratio = Math.hypot(tx, ty) / Math.hypot(sx, sy);
  const truth = fromLjubljana(peak('triglav').coords).km / fromLjubljana(peak('sneznik').coords).km;
  assert.ok(Math.abs(ratio / truth - 1) < 0.03, `map ratio ${ratio.toFixed(3)}, ground ${truth.toFixed(3)}`);
});

test('"Ljubljana" moves out of the way of a summit right next to it', () => {
  const ctx = renderCtx();
  const anchor = (id) => locatorMap({ i18n: ctx.i18n, outline: RING, coords: peak(id).coords, name: id })
    .match(/class="loc-label"[^>]*text-anchor="(\w+)"/)[1];
  assert.equal(anchor('triglav'), 'start');      // far away: right of the dot
  assert.equal(anchor('kum'), 'end');            // 44 km east, level with it: to the left
  assert.equal(anchor('smarna-gora'), 'middle'); // 9 km north: underneath
});

test('without an outline the route page simply has no map', () => {
  const ctx = renderCtx();
  const route = ctx.site.routes[0];
  assert.equal(locatorMap({ i18n: ctx.i18n, outline: undefined, coords: route.mountain.coords }), '');
  assert.ok(!core.routePage({ ...ctx, site: derive(REAL), route }).includes('class="locator"'));
});

// --------------------------------------------------------------------------
// The overview map over Gore in poti, and filters.js greying it out.
// --------------------------------------------------------------------------

import vm from 'node:vm';
import { DIFFICULTY_KEYS } from './lib/enums.js';
import { SHAPES } from './render/locator.js';

const PIN_RE = /<a class="om-pin" href="([^"]+)" data-mountain="([^"]+)" data-difficulty="([^"]+)" tabindex="-1"><title>([^<]*)<\/title><use href="([^"]+)"/g;

test('Gore in poti opens with a map of every mountain, between the search and the filters', () => {
  const ctx = renderCtx();
  const html = core.browsePage(ctx);
  const at = html.indexOf('<div class="overview"');
  assert.ok(at > html.indexOf('id="browse-q"') && at < html.indexOf('id="filters"'), 'map under the search box');
  const map = html.slice(at, html.indexOf('id="filters"'));
  assert.match(map, /^<div class="overview" id="overview" data-order="lahka zahtevna zelo-zahtevna brezpotje">\s*<figure aria-hidden="true">/);
  assert.match(map, /<div class="om-choice" id="om-choice" hidden>/, 'the box that lists a mountain\'s routes');
  assert.ok(map.length < 14 * 1024, `the map is ${map.length} bytes`);

  const pins = [...map.matchAll(PIN_RE)];
  assert.equal(pins.length, ctx.site.mountains.length, 'one marker per mountain');
  for (const [, href, id, grade, , use] of pins) {
    const m = ctx.site.mountains.find(x => x.id === id);
    // One route: its page. More: the mountain in the list, for a reader without the script.
    if (m.routes.length === 1) assert.equal(href, urlRoute(m.routes[0].id, 'sl'), `${id}: straight to its route`);
    else assert.ok(href === `#${id}` && html.includes(`<section class="mountain-block" id="${id}"`), `${id}: links to nothing`);
    assert.equal(grade, m.hardestDifficulty, `${id}: coloured by its hardest route`);
    assert.equal(use, `#om-${grade}`);
  }
  // Never colour alone (§4): every grade has its own shape, as on the badges.
  for (const k of DIFFICULTY_KEYS) assert.ok(map.includes(`<path id="om-${k}" d="${SHAPES[k]}"/>`), `${k}: no shape`);
  assert.equal(new Set(Object.values(SHAPES)).size, DIFFICULTY_KEYS.length);
});

/**
 * Just enough DOM for filters.js, built from the real browse page: the search box, the
 * checkboxes, the mountain blocks with their route rows and links, and the map's
 * markers and route box.
 */
function browseInFakeDom(html) {
  class El {
    constructor(tag, attrs = {}) {
      Object.assign(this, { tag, attrs, children: [], parentNode: null, listeners: {}, hidden: false, textContent: '', value: '', checked: false });
      Object.assign(this, { name: attrs.name, value: attrs.value ?? '' });
      const cls = new Set((attrs.class ?? '').split(' ').filter(Boolean));
      this.classList = { contains: (c) => cls.has(c), toggle: (c, on) => ((on ?? !cls.has(c)) ? cls.add(c) : cls.delete(c)) };
      this.dataset = Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith('data-'))
        .map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase()), v]));
    }
    get href() { return this.attrs.href; }
    getAttribute(n) { return this.attrs[n] ?? null; }
    setAttribute(n, v) { this.attrs[n] = String(v); }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    fire(type, event) { (this.listeners[type] ?? []).forEach(fn => fn(event)); }
    appendChild(child) {
      if (child.parentNode) child.parentNode.children.splice(child.parentNode.children.indexOf(child), 1);
      this.children.push(child); child.parentNode = this; return child;
    }
    replaceChildren(...nodes) { this.children = []; nodes.forEach(n => this.appendChild(n)); }
    cloneNode() { const c = new El(this.tag, { ...this.attrs }); this.children.forEach(k => c.appendChild(k.cloneNode())); return c; }
    matches(sel) {
      if (sel[0] === '.') return this.classList.contains(sel.slice(1));
      if (sel[0] === '[') return sel.slice(1, -1) in this.attrs;
      return this.tag === sel;
    }
    closest(sel) { return this.matches(sel) ? this : this.parentNode?.closest?.(sel) ?? null; }
    scrollIntoView() { El.scrolled = true; }
    all() { return this.children.flatMap(c => [c, ...c.all()]); }
    querySelectorAll(sel) { return this.all().filter(e => e.matches(sel)); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  }
  const attrs = (s) => Object.fromEntries([...s.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));

  const browse = new El('div');
  for (const [, open, body] of html.matchAll(/<section( class="mountain-block"[^>]*)>([\s\S]*?)<\/section>/g)) {
    const block = browse.appendChild(new El('section', attrs(open)));
    for (const [, row, href] of body.matchAll(/<li( class="route-row"[^>]*)>\s*<a href="([^"]+)">/g)) {
      block.appendChild(new El('li', attrs(row))).appendChild(new El('a', { href }));
    }
  }
  const map = new El('div', attrs(html.match(/<div( class="overview"[^>]*)>/)[1]));
  const layer = map.appendChild(new El('g'));
  for (const [whole, , , , title, use] of html.matchAll(PIN_RE)) {
    const pin = layer.appendChild(new El('a', attrs(whole.split('><')[0])));
    pin.appendChild(new El('title')).textContent = title;
    pin.appendChild(new El('use', { href: use }));
  }
  const choice = map.appendChild(new El('div', { id: 'om-choice' }));
  choice.hidden = true;
  choice.appendChild(new El('strong', { 'data-om-name': '' }));
  choice.appendChild(new El('button', { 'data-om-close': '' }));
  const list = choice.appendChild(new El('ul', { 'data-om-routes': '' }));

  const boxes = [...html.matchAll(/<input type="checkbox"([^>]*)>/g)].map(([, a]) => new El('input', attrs(a)));
  const q = new El('input');
  const byId = { 'browse': browse, 'overview': map, 'om-choice': choice, 'browse-q': q, 'f-count': new El('span'), 'no-results': new El('p'), 'f-clear': new El('button') };
  const location = { search: '', pathname: '/sl/gore/', hash: '', href: '/sl/gore/' };

  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'src', 'assets', 'filters.js'), 'utf8'), {
    document: {
      getElementById: (id) => byId[id] ?? null, querySelectorAll: () => boxes,
      createElement: (tag) => new El(tag), addEventListener() {}
    },
    location, history: { replaceState() {} }, URLSearchParams
  });

  const pins = () => layer.children;
  return {
    search(text) { q.value = text; q.fire('input'); },
    tick(value) { const b = boxes.find(x => x.value === value); b.checked = !b.checked; b.fire('change'); },
    /** A tap lands on the marker's shape, inside the link. */
    tap(id) {
      const pin = pins().find(p => p.dataset.mountain === id);
      const event = { target: pin.querySelector('use'), preventDefault() { this.defaultPrevented = true; } };
      map.fire('click', event);
      return event;
    },
    /** Where the page went, whether anything scrolled it, and the route box under the map: null while it is shut. */
    at: () => location.href,
    scrolled: () => El.scrolled === true,
    choice: () => choice.hidden ? null : {
      name: choice.querySelector('[data-om-name]').textContent,
      routes: list.children.map(li => li.querySelector('a').href)
    },
    /** The markers still in colour, as id: grade shown. */
    lit: () => Object.fromEntries(pins().filter(p => !p.classList.contains('is-off'))
      .map(p => [p.dataset.mountain, p.querySelector('use').getAttribute('href').slice(4)])),
    order: () => pins().map(p => p.classList.contains('is-off') ? 'off' : 'on'),
    shown: () => byId['f-count'].textContent
  };
}

test('the map greys out every mountain the search leaves out, and draws the rest on top', () => {
  const page = browseInFakeDom(core.browsePage(renderCtx()));
  assert.equal(Object.keys(page.lit()).length, REAL.mountains.length, 'everything in colour to start with');

  page.search('storžič');
  assert.deepEqual(page.lit(), { storzic: 'zahtevna' });
  assert.equal(page.shown(), String(REAL.routes.filter(r => r.mountainId === 'storzic').length));
  const order = page.order();
  assert.deepEqual(order.slice(-1), ['on'], 'the one left in colour is drawn last, over the grey');
  assert.ok(!order.slice(0, -1).includes('on'));

  page.search('');
  assert.equal(Object.keys(page.lit()).length, REAL.mountains.length, 'back in colour when the box is cleared');
});

test('a difficulty filter recolours a mountain by its routes still listed', () => {
  const page = browseInFakeDom(core.browsePage(renderCtx()));
  page.tick('lahka');
  const lit = page.lit();
  const easy = new Set(REAL.routes.filter(r => r.difficulty === 'lahka').map(r => r.mountainId));
  assert.deepEqual(Object.keys(lit).sort(), [...easy].sort(), 'lit: exactly the mountains with an easy route');
  assert.ok(Object.values(lit).every(g => g === 'lahka'));
  // Vogel's hardest route is zahtevna; with only the easy ones listed it turns green.
  assert.equal(derive(REAL).mountains.find(m => m.id === 'vogel').hardestDifficulty, 'zahtevna');
  assert.equal(lit.vogel, 'lahka');
  assert.equal(lit.triglav, undefined, 'Triglav has no easy route: grey');

  page.tick('lahka');
  assert.equal(page.lit().vogel, 'zahtevna', 'unticked, back to its hardest route');
});

test('tapping a marker opens its route, or lists its routes under the map, and never scrolls', () => {
  const page = browseInFakeDom(core.browsePage(renderCtx()));
  const routesOf = (id) => derive(REAL).mountains.find(m => m.id === id).routes.map(r => urlRoute(r.id, 'sl'));

  // One route: straight to its page.
  assert.ok(page.tap('sotinski-breg').defaultPrevented, 'not the #anchor jump');
  assert.equal(page.at(), urlRoute('sotinski-breg-iz-sotine', 'sl'));

  // Several: listed under the map in the list's own order, and the page goes nowhere.
  const before = page.at();
  assert.ok(page.tap('triglav').defaultPrevented);
  assert.deepEqual(page.choice(), { name: 'Triglav, 2864 m', routes: routesOf('triglav') });
  assert.equal(page.at(), before);
  page.tap('storzic');
  assert.deepEqual(page.choice().routes, routesOf('storzic'), 'another marker swaps the list');
  page.tap('storzic');
  assert.equal(page.choice(), null, 'tapping it again shuts it');

  // The filters decide what "its routes" are: Vogel has one easy route, so with only
  // easy routes listed its marker goes straight there.
  page.tap('vogel');
  assert.equal(page.choice().routes.length, 2);
  page.tick('lahka');
  assert.equal(page.choice(), null, 'a change to the filters shuts the list');
  page.tap('vogel');
  assert.equal(page.at(), urlRoute('vogel-z-nihalke', 'sl'));
  assert.equal(page.scrolled(), false, 'nothing scrolled the page');
});
