import { esc, join } from './html.js';
import { difficultyBadge, gradePair, timeLine, seasonLine, gearList, routeCard } from './components.js';
import { duration } from '../lib/planner.js';
import { DIFFICULTY_KEYS } from '../lib/enums.js';
import { urlMountain, urlRoute, urlPage, urlPlan } from '../lib/paths.js';
import { icon } from '../lib/icons.js';
import { myRouteSection } from './pages-account.js';
import { tipBox } from './pages-plan.js';

const directions = (c) => `https://www.openstreetmap.org/?mlat=${c[0]}&mlon=${c[1]}#map=15/${c[0]}/${c[1]}`;

/** Fold diacritics: a visitor without a Slovenian keyboard types "storzic". */
const fold = (s) => (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Everything a row can be matched on, baked into the HTML at build time so the browse
 * page's search needs no index fetch and works on the rows already rendered.
 */
function searchKey(mountain, i18n) {
  return fold([
    mountain.name,
    i18n.t(`region.${mountain.region}`),
    mountain.region,
    ...mountain.routes.flatMap(r => [r.name, r.trailhead?.name, i18n.t(`difficulty.${r.difficulty}`)])
  ].join(' '));
}

/**
 * Difficulty and region filters as checkbox groups rather than single selects: a reader
 * comparing "what can I do this weekend" wants lahka OR zahtevna, and the Julian Alps OR
 * the Karavanke. No boxes ticked in a group means no constraint from that group.
 */
function filterControls(i18n, site, total) {
  const difficulties = DIFFICULTY_KEYS.filter(d => site.routes.some(r => r.difficulty === d));
  const regions = [...new Set(site.mountains.map(m => m.region))]
    .sort((a, b) => i18n.t(`region.${a}`).localeCompare(i18n.t(`region.${b}`), i18n.lang));

  const boxes = (name, values, label) => `<fieldset class="filter-group">
  <legend>${esc(label)}</legend>
  ${join(values.map(v => `<label class="check"><input type="checkbox" name="${name}" value="${esc(v)}"> ${
    name === 'difficulty' ? difficultyBadge(v, i18n, { small: true }) : esc(i18n.t(`region.${v}`))
  }</label>`))}
</fieldset>`;

  // Difficulty is the question everyone asks, so its chips are always shown; the ten
  // regions fold away until asked for.
  return `${boxes('difficulty', difficulties, i18n.t('filter.difficulty'))}
<details>
  <summary>${esc(i18n.t('filter.moreRegions'))}</summary>
  ${boxes('region', regions, i18n.t('filter.region'))}
</details>
<p class="filter-status">
  <span id="f-count">${total}</span> / ${total} &middot; ${esc(i18n.t('filter.count'))}
  <button type="button" id="f-clear" class="link-button" hidden>${esc(i18n.t('filter.clear'))}</button>
</p>`;
}

/** The search box. Used on the home page and, with a different target, on browse. */
function searchBox(i18n, { id = 'q', results = true, hideLabel = false } = {}) {
  return `<div class="search">
  <label class="${hideLabel ? 'visually-hidden' : 'search-label'}" for="${id}">${esc(i18n.t('search.label'))}</label>
  <input type="search" id="${id}" autocomplete="off" placeholder="${esc(i18n.t('search.placeholder'))}"${
    results ? ' aria-controls="search-results"' : ''}>
  ${results ? '<ul class="search-results" id="search-results" hidden></ul>' : ''}
</div>`;
}

export function homePage({ i18n, site }) {
  const t = (k, vars) => esc(i18n.t(k, vars));
  const plan = urlPage('plan', i18n.lang);

  // "3 genuinely beginner-friendly routes" (§6). Beginner-friendly means the FULL
  // route grade is lahka -- not the approach grade. Sorting on approach here would
  // put Triglav čez Krmo on the front page, which is the exact failure §2.1 exists
  // to prevent.
  const beginner = site.routes
    .filter(r => r.difficulty === 'lahka')
    .sort((a, b) => a.gainM - b.gainM)
    .slice(0, 3);

  // Weather, gear and fitness are all about one route on one day, so those tiles open
  // the planner on that step; it asks for the route first if none is chosen yet.
  const tiles = [
    { href: `${plan}?step=day`, icon: 'weather', key: 'weather' },
    { href: `${plan}?step=pack`, icon: 'backpack', key: 'gear' },
    { href: `${plan}?step=ready`, icon: 'heart', key: 'fitness' },
    { href: `${urlPage('beginners', i18n.lang)}#sos`, icon: 'shield', key: 'safety', cls: 'tile-sos' }
  ];

  return `<section class="hero">
  <img class="hero-mascot" src="/assets/kekec-logo.png" alt="" width="203" height="320">
  <h1>${t('home.heroTitle')}</h1>
  <p>${t('home.heroLead')}</p>
  ${searchBox(i18n, { hideLabel: true })}
</section>

<a class="cta" href="${esc(urlPage('browse', i18n.lang))}">${icon('mountain')}<span><strong>${t('home.cta')}</strong><small>${t('home.ctaHint', { routes: site.routes.length })}</small></span>${icon('chevron')}</a>

<nav class="tiles" aria-label="${t('home.tilesLabel')}">
${join(tiles.map(x => `  <a class="tile${x.cls ? ` ${x.cls}` : ''}" href="${esc(x.href)}">${icon(x.icon)}<span>${t(`home.tile.${x.key}`)}</span><small>${t(`home.tile.${x.key}.hint`)}</small></a>`))}
</nav>

<section>
  <h2>${t('home.beginnerHeading')}</h2>
  <p class="muted">${t('home.beginnerLead')}</p>
  <div class="grid">${join(beginner.map(r => routeCard(r, i18n)))}</div>
  <p><a href="${esc(urlPage('beginners', i18n.lang))}">${t('home.beginnersLink')}</a></p>
</section>

${site.tips ? tipBox(i18n, site.tips) : ''}`;
}

export function browsePage({ i18n, site }) {
  const blocks = site.mountains.map(m => {
    // The whole row is the link: on a phone the name alone is too small a target.
    const rows = m.routes.map(r => `<li class="route-row" data-difficulty="${esc(r.difficulty)}">
  <a href="${esc(urlRoute(r.id, i18n.lang))}">
  <span class="rr-name">${esc(r.name)}</span>
  ${difficultyBadge(r.difficulty, i18n, { small: true })}
  ${r.approachDifficulty ? `<span class="muted">${esc(i18n.t('label.approachDifficulty'))}: ${esc(i18n.t(`difficulty.${r.approachDifficulty}`))}</span>` : ''}
  <span class="muted num">${r.gainM} m &middot; ${esc(duration(r.timeUpMin))}</span>
  </a>
</li>`);

    return `<section class="mountain-block" id="${esc(m.id)}" data-region="${esc(m.region)}" data-mountain="${esc(m.id)}"
      data-search="${esc(searchKey(m, i18n))}">
  <h2>${esc(m.name)}
    <span class="muted">${m.elevation} m &middot; ${esc(i18n.t(`region.${m.region}`))}</span></h2>
  ${m.commonSection ? `<p class="warning-inline">${difficultyBadge(m.commonSection.difficulty, i18n, { small: true })}
    ${esc(i18n.loc(m.commonSection.note, `mountain ${m.id} commonSection.note`))}</p>` : ''}
  <ul class="route-rows">${join(rows)}</ul>
</section>`;
  });

  return `<h1>${esc(i18n.t('browse.heading'))}</h1>

${searchBox(i18n, { id: 'browse-q', results: false })}

<section class="filters" id="filters">
  <h2 class="visually-hidden">${esc(i18n.t('filter.heading'))}</h2>
  ${filterControls(i18n, site, site.routes.length)}
</section>

<div id="browse">${join(blocks)}</div>
<p class="notice" id="no-results" hidden>${esc(i18n.t('filter.none'))}</p>`;
}

export function routePage({ i18n, route }) {
  const t = (k) => esc(i18n.t(k));
  const m = route.mountain;
  const th = route.trailhead;
  const cs = route.commonSection;

  // The three numbers people compare first, as on the design sheet; the rest folds away.
  const keyFacts = [
    ['clock', i18n.t('label.timeUp'),
     `${esc(duration(route.timeUpMin))}<span class="muted">${t('label.oneWay')} &middot; ~${esc(duration(route.totalTimeMin))} ${t('label.return')}</span>`],
    ['distance', i18n.t('label.distance'), `${route.distanceKm} km`],
    ['gain', i18n.t('label.gain'), `${route.gainM} m`]
  ];
  const facts = [
    [i18n.t('label.timeUp'), timeLine(route, i18n)],
    [i18n.t('label.timeDown'), esc(duration(route.timeDownMin))],
    [i18n.t('label.season'), seasonLine(route, i18n)],
    [i18n.t('label.shape'), esc(i18n.t(`shape.${route.shape}`))],
    [i18n.t('label.water'), esc(i18n.loc(route.water, `route ${route.id} water`))],
    [i18n.t('label.trailhead'), `${esc(th?.name ?? '')} <span class="muted">${th?.elevation ?? ''} m</span>`]
  ];

  return `<a class="back" href="${esc(urlMountain(m.id, i18n.lang))}">${icon('back')}${t('nav.browse')}</a>
<div class="route-hero" aria-hidden="true"></div>
<div class="route-head">
  <h1>${esc(m.name)} &middot; ${esc(route.name)}</h1>
  <p class="elev">${m.elevation} m &middot; ${esc(i18n.t(`region.${m.region}`))}</p>
  ${gradePair(route, i18n)}
</div>

${cs ? `<aside class="warning" role="note">
  <h2>${t('label.commonSection')}: ${esc(cs.name)}</h2>
  <p><strong>${esc(i18n.loc(cs.note, `mountain ${m.id} commonSection.note`))}</strong></p>
  <p>${esc(i18n.t(`difficulty.${cs.difficulty}.desc`))}</p>
</aside>` : ''}

<ul class="keyfacts">
${join(keyFacts.map(([ic, k, v]) => `  <li>${icon(ic)}<span class="kf-label">${esc(k)}</span><span class="kf-value">${v}</span></li>`))}
</ul>

<p>${esc(i18n.loc(route.description, `route ${route.id} description`))}</p>

<a class="button button-block" href="${esc(urlPlan(route.id, i18n.lang))}">${icon('heart')}${t('plan.thisRoute')}${icon('chevron', 'icon-end')}</a>

<section class="panel">
  <h2>${t('label.gear')}</h2>
  ${gearList(route.gear, i18n)}
  <p><a href="${esc(urlPlan(route.id, i18n.lang, 'pack'))}">${t('route.fullGearList')}</a></p>
</section>

<details class="panel more">
  <summary>${t('route.more')}</summary>
  <dl class="facts facts-wide">${join(facts.map(([k, v]) =>
    `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`))}</dl>
</details>

<section class="panel">
  <h2>${t('label.directions')}</h2>
  <p>${esc(i18n.loc(th?.access, `trailhead ${th?.id} access`))}</p>
  <p>${esc(i18n.loc(th?.parking, `trailhead ${th?.id} parking`))}</p>
  ${th ? `<p><a class="button button-quiet" href="${esc(directions(th.coords))}" rel="noopener">${icon('distance')}${t('route.openMap')}</a></p>` : ''}
</section>

${myRouteSection({ i18n, route })}

<section class="provenance">
  <h2>${t('label.verified')}</h2>
  <p class="muted">${esc(route.verified.source)} &middot; ${esc(route.verified.date)}</p>
  ${route.verified.secondReader
    ? `<p class="muted">2. bralec / second reader: ${esc(route.verified.secondReader)}</p>`
    : `<p class="notice">Ta ocena zahtevnosti še ni bila neodvisno pregledana. / This difficulty grade has not yet been independently reviewed.</p>`}
</section>`;
}
