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
  site: derive(REAL)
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

test('the home page asks one question, offers one big button and four shortcuts', () => {
  const ctx = renderCtx();
  const html = core.homePage(ctx);
  // The hero is a question, not a repeat of the site name the header already shows.
  assert.match(html, /<h1>Kam greš danes\?<\/h1>/);
  assert.ok(!html.includes(`<h1>${DICTS.sl['site.title']}`));
  assert.match(html, new RegExp(`<a class="cta" href="${urlPage('browse', 'sl')}">`));
  const tiles = [...html.matchAll(/<a class="tile[^"]*" href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(tiles, ['/sl/nacrtuj/?step=day', '/sl/nacrtuj/?step=pack', '/sl/nacrtuj/?step=ready', '/sl/za-zacetnike/#sos']);
  assert.ok(!/<p class="lead">/.test(html), 'no lead paragraph');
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
// GitHub Pages: the static build lives under /kekec/ and has no accounts.
// --------------------------------------------------------------------------

import { setBase, basePath, urlHome, urlAsset, urlAccount, fileFor } from './lib/paths.js';
import * as planPages from './render/pages-plan.js';

/** Runs `fn` with the base set, and always puts it back: the base is module state. */
function underBase(base, fn) {
  setBase(base);
  try { return fn(); } finally { setBase(''); }
}

test('setBase normalises the project path', () => {
  for (const [given, want] of [['/kekec', '/kekec'], ['/kekec/', '/kekec'], ['kekec', '/kekec'], ['', ''], ['/', '']]) {
    assert.equal(underBase(given, basePath), want, `setBase(${JSON.stringify(given)})`);
  }
  assert.equal(basePath(), '', 'the base is reset after each run');
});

test('under a base every URL builder prefixes it, and dist/ paths do not', () => {
  underBase('/kekec', () => {
    assert.equal(urlHome('sl'), '/kekec/sl/');
    assert.equal(urlPage('plan', 'en'), '/kekec/en/plan/');
    assert.equal(urlRoute('triglav-tominskova', 'sl'), '/kekec/sl/poti/triglav-tominskova/');
    assert.equal(urlMountain('triglav', 'sl'), '/kekec/sl/gore/#triglav');
    assert.equal(urlAccount('profile', 'sl'), '/kekec/sl/moj-racun/');
    assert.equal(urlAsset('site.css'), '/kekec/assets/site.css');
    assert.equal(fileFor(urlRoute('triglav-tominskova', 'sl')), 'sl/poti/triglav-tominskova/index.html');
    assert.equal(fileFor(urlHome('sl')), 'sl/index.html');
    assert.equal(alternate(urlRoute('triglav-tominskova', 'sl'), 'sl', 'en'), '/kekec/en/routes/triglav-tominskova/');
    assert.equal(alternate(urlHome('en'), 'en', 'sl'), '/kekec/sl/');
  });
});

test('the static layout has three tabs, no login links and no auth.js', () => {
  const i18n = createI18n('sl', DICTS, new Report());
  const html = underBase('/kekec', () => layout({
    i18n, url: urlPage('plan', 'sl'), title: 'x', body: '', activePage: 'plan',
    scripts: [{ module: 'plan.js' }], accounts: false
  }));
  const tabs = html.match(/<nav class="tabbar"[^>]*>(.*?)<\/nav>/s)[1];
  assert.deepEqual([...tabs.matchAll(/href="([^"]+)"/g)].map(m => m[1]),
    ['/kekec/sl/', '/kekec/sl/gore/', '/kekec/sl/nacrtuj/']);
  assert.doesNotMatch(html, /prijava|registracija|moj-racun|auth\.js|data-account/);
  assert.match(html, /<link rel="stylesheet" href="\/kekec\/assets\/site\.css">/);
  assert.match(html, /<script type="module" src="\/kekec\/assets\/plan\.js">/);
  assert.match(html, /<a class="lang-switch" href="\/kekec\/en\/plan\/"/);
});

test('the static route page has no "my hike" box, and the planner does not ask /api/', () => {
  const ctx = { ...renderCtx(), dict: DICTS.sl, accounts: false };
  const route = ctx.site.routes[0];
  assert.doesNotMatch(core.routePage({ ...ctx, route }), /data-my-route/);
  assert.match(core.routePage({ ...renderCtx(), route }), /data-my-route/, 'the server build keeps it');

  const data = (html) => JSON.parse(html.match(/<script type="application\/json" id="plan-data">(.*?)<\/script>/s)[1]);
  assert.equal(data(planPages.planPage(ctx)).accounts, false);
  assert.equal(data(planPages.planPage({ ...ctx, accounts: true })).accounts, true);
});

test('no asset points at the site root, so nothing breaks under a base path', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src', 'assets', 'site.css'), 'utf8');
  assert.deepEqual(css.match(/url\(\s*["']?\/[^)]*\)/g) ?? [], [], 'site.css: use url("x.svg"), relative to the stylesheet');
  for (const f of fs.readdirSync(path.join(ROOT, 'src', 'assets')).filter(f => f.endsWith('.js'))) {
    const js = fs.readFileSync(path.join(ROOT, 'src', 'assets', f), 'utf8');
    assert.doesNotMatch(js, /['"]\/assets\//, `${f} fetches from /assets/ at the site root`);
  }
});
