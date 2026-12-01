import { esc, join, jsonScript } from './html.js';
import { routeCard } from './components.js';
import { urlPage, urlRoute } from '../lib/paths.js';
import { monthRange } from '../lib/derive.js';
import { FREQUENCIES, MAX_GAIN_OPTIONS, MAX_HOURS_OPTIONS, EXPERIENCE } from '../lib/fitness.js';
import { tipIndex, todayInSlovenia } from '../lib/calendar.js';
import { icon } from '../lib/icons.js';

// "Načrtuj turo" (the planner), "Za začetnike" (beginner guide) and the tip of the day.
//
// The planner is one route at a time, in three steps, as on the design sheet:
//   1. Pripravljenost   -- is this route for me? (four questions, then the verdict)
//   2. Vreme in odhod   -- the day: weather, when to leave and turn round, crowds
//   3. Oprema           -- what to pack, with the water and food for that day
// The day comes before the gear because the gear depends on it: water on the
// temperature, the headlamp on the start time.
//
// The page is the form plus empty result boxes. src/assets/plan.js fills them in the
// browser with the modules from src/lib/, which the build copies to /assets/lib/ -- the
// same code the tests run. Everything it needs about the routes is inlined below, so
// the only requests the page makes are the forecast and, where the account server
// runs, /api/fitness.

/**
 * Modules from src/lib/ that the browser imports; the build copies them to /assets/lib/.
 * They must not use node: modules and may only import each other (plan.test.js checks).
 */
export const BROWSER_LIB = ['enums.js', 'calendar.js', 'sun.js', 'planner.js', 'fitness.js',
                            'nutrition.js', 'weather.js', 'crowd.js', 'packing.js', 'icons.js'];

/** The three steps, in order; the keys are also the ?step= values. */
export const STEPS = ['ready', 'day', 'pack'];

/** i18n prefixes the planner script needs at run time. */
const CLIENT_PREFIXES = ['plan.', 'step.', 'ready.', 'fitness.', 'verdict.', 'reason.', 'weather.', 'time.',
                         'food.', 'pack.', 'gear.', 'done.', 'crowd.', 'ics.', 'difficulty.', 'month.', 'status.'];

export function planLabels(i18n, dict) {
  return Object.fromEntries(Object.keys(dict)
    .filter(k => CLIENT_PREFIXES.some(p => k.startsWith(p)))
    .map(k => [k, i18n.t(k)]));
}

/** Plain-text season, "julij – oktober", for the script (the route page renders its own). */
function seasonText(route, i18n) {
  const m = route.seasonMonths;
  if (!m.length || m.length === 12) return i18n.t('plan.allYear');
  return `${i18n.t(`month.${m[0]}`)} – ${i18n.t(`month.${m[m.length - 1]}`)}`;
}

/**
 * One route as the planner script sees it. Shape matches what planner.js, fitness.js,
 * nutrition.js and packing.js take, so the browser passes it straight in.
 */
export function planRoute(route, i18n) {
  const hut = route.approachEndsAtHut;
  return {
    id: route.id,
    name: route.name,
    mountain: route.mountain.name,
    mountainId: route.mountainId,
    elevation: route.mountain.elevation,
    coords: route.mountain.coords,
    difficulty: route.difficulty,
    approachDifficulty: route.approachDifficulty ?? null,
    viaFerrata: Boolean(route.viaFerrata),
    gear: route.gear,
    gainM: route.gainM,
    distanceKm: route.distanceKm,
    timeUpMin: route.timeUpMin,
    timeDownMin: route.timeDownMin,
    seasonMonths: route.seasonMonths,
    season: seasonText(route, i18n),
    seasonNote: i18n.loc(route.season?.note, `route ${route.id} season.note`),
    waterNote: i18n.loc(route.water, `route ${route.id} water`),
    url: urlRoute(route.id, i18n.lang),
    trailhead: {
      name: route.trailhead.name,
      elevation: route.trailhead.elevation,
      coords: route.trailhead.coords
    },
    approachHut: hut ? {
      name: hut.name,
      elevation: hut.elevation,
      seasonMonths: monthRange(hut.season?.from, hut.season?.to)
    } : null
  };
}

/** One fitness question as a row of tap-sized chips (radio buttons underneath). */
function choice(i18n, name, values, labelOf) {
  return `<fieldset class="choice">
    <legend>${esc(i18n.t(`fitness.${name}`))}</legend>
    <div class="chips">
      ${join(values.map(v => `<label class="chip"><input type="radio" name="${name}" value="${esc(v)}"><span>${esc(labelOf(v))}</span></label>`))}
    </div>
  </fieldset>`;
}

const nextButton = (i18n, step) =>
  `<button type="button" class="button button-block" data-next="${step}">${esc(i18n.t(`step.next.${step}`))}${icon('chevron', 'icon-end')}</button>`;

export function planPage({ i18n, site, dict }) {
  const t = (k) => esc(i18n.t(k));
  // One flat list, A to Z by mountain, and every option names its mountain: a closed
  // select shows only the chosen option, and "Iz Bohinja" alone does not say which peak.
  const options = [...site.routes]
    .sort((a, b) => a.mountain.name.localeCompare(b.mountain.name, 'sl') || a.name.localeCompare(b.name, 'sl'))
    .map(r => `<option value="${esc(r.id)}">${esc(`${r.mountain.name} · ${r.name} · ${i18n.t(`difficulty.${r.difficulty}`)}`)}</option>`);

  const data = {
    routes: site.routes.map(r => planRoute(r, i18n)),
    labels: planLabels(i18n, dict)
  };

  return `<h1>${t('plan.heading')}</h1>
<noscript><p class="notice">${t('plan.needsJs')}</p></noscript>

<div class="plan" data-plan hidden>
<div class="card plan-route">
  <div class="field">
    <label for="p-route">${t('plan.route')}</label>
    <select id="p-route" name="route">
      <option value="">${t('plan.routeChoose')}</option>
      ${join(options)}
    </select>
  </div>
  <p class="muted small" data-route-meta hidden></p>
  <a data-result-link href="#" hidden>${t('plan.openRoute')}</a>
  <p class="muted small" data-browse-hint><a href="${esc(urlPage('browse', i18n.lang))}">${t('plan.browseHint')}</a></p>
  <!-- The day drives all three steps: suggestions and season, the weather and times,
       and the water and gear. So it sits with the route, above the steps. -->
  <div class="field">
    <label for="p-date">${t('plan.date')}</label>
    <input id="p-date" name="date" type="date">
  </div>
</div>

<!-- The steps are about one route, so they show once a route is chosen. Until then the
     first step's questions stand alone, as "Ne veš, kam?", and suggest routes. -->
<nav class="steps" aria-label="${t('plan.stepsLabel')}">
  <ol>
    ${join(STEPS.map(s => `<li><button type="button" data-goto="${s}"><span>${t(`step.${s}`)}</span><small class="step-status" data-step-status></small></button></li>`))}
  </ol>
</nav>

<section class="step" data-step="ready" aria-labelledby="h-ready">
  <h2 id="h-ready" data-ready-heading>${t('ready.headingNoRoute')}</h2>
  <p class="muted" data-ready-lead>${t('ready.leadNoRoute')}</p>
  <div data-profile-summary hidden>
    <p class="profile-summary"><span class="muted">${t('fitness.yours')}</span> <span data-profile-tags></span></p>
    <button type="button" class="link-button" data-edit-fitness>${t('fitness.edit')}</button>
  </div>
  <form class="fitness-form" data-fitness-form novalidate>
    ${choice(i18n, 'frequency', FREQUENCIES, v => i18n.t(`fitness.frequency.${v}`))}
    ${choice(i18n, 'maxGainM', MAX_GAIN_OPTIONS, v => i18n.t(`fitness.maxGainM.${v}`))}
    ${choice(i18n, 'maxHours', MAX_HOURS_OPTIONS, v => i18n.t(`fitness.maxHours.${v}`))}
    ${choice(i18n, 'experience', EXPERIENCE, v => i18n.t(`fitness.experience.${v}`))}
  </form>
  <p class="form-ok" role="status" data-fitness-status hidden></p>
  <!-- The answer comes after the questions, where the last one was answered. -->
  <div data-verdict></div>
  <div class="panel" data-suggest hidden>
    <h3 class="panel-title" data-suggest-heading></h3>
    <ul class="plain-list" data-suggest-list></ul>
  </div>
  ${nextButton(i18n, 'day')}
</section>

<section class="step" data-step="day" aria-labelledby="h-day" hidden>
  <h2 id="h-day">${t('step.day.heading')}</h2>
  <section class="panel" data-box="weather">
    <h3 class="panel-title">${icon('weather')}${t('plan.weather')}</h3>
    <div data-out></div>
    <p class="muted small">${t('weather.source')}</p>
  </section>

  <section class="panel" data-box="time">
    <h3 class="panel-title">${icon('clock')}${t('plan.time')}</h3>
    <div class="field">
      <label for="p-start">${t('time.startInput')}</label>
      <input id="p-start" type="time" step="900" aria-describedby="p-start-hint">
      <p class="muted small" id="p-start-hint" data-start-hint></p>
    </div>
    <div data-out></div>
  </section>

  <section class="panel" data-box="crowd">
    <h3 class="panel-title">${icon('users')}${t('plan.crowd')}</h3>
    <div data-out></div>
    <p class="muted small">${t('crowd.basis')}</p>
  </section>
  ${nextButton(i18n, 'pack')}
</section>

<section class="step" data-step="pack" aria-labelledby="h-pack" hidden>
  <h2 id="h-pack">${t('pack.heading')}</h2>
  <section class="panel" data-box="pack">
    <div class="pack-progress" aria-hidden="true"><span data-pack-bar></span></div>
    <p class="muted small" role="status" data-pack-count></p>
    <div data-out></div>

    <!-- The water and food are items on the list above; this only explains and
         adjusts how much. -->
    <details class="adjust" data-box="food">
      <summary>${t('food.adjust')}</summary>
      <div data-out></div>
      <div class="field-row">
        <div class="field">
          <label for="p-weight">${t('food.weight')}</label>
          <input id="p-weight" type="number" inputmode="numeric" min="30" max="200" step="1" aria-describedby="p-weight-hint">
          <p class="muted" id="p-weight-hint">${t('food.weightHint')}</p>
        </div>
        <div class="field">
          <label for="p-temp">${t('food.temp')}</label>
          <input id="p-temp" type="number" inputmode="numeric" min="-30" max="45" step="1" aria-describedby="p-temp-hint">
          <p class="muted" id="p-temp-hint" data-temp-source></p>
        </div>
      </div>
      <p class="muted small">${t('food.basis')}</p>
    </details>
  </section>

  <section class="panel done-card" data-box="done">
    <h3>${t('done.heading')}</h3>
    <div data-out></div>
    <div data-reminder-box>
      <p><button type="button" class="button" data-reminder>${icon('bell')}${t('time.reminder')}</button></p>
      <p class="small">${t('time.reminderHint')}</p>
    </div>
  </section>
</section>
</div>

<p class="muted"><a href="${esc(urlPage('beginners', i18n.lang))}">${t('plan.beginnersLink')}</a></p>
<script type="application/json" id="plan-data">${jsonScript(data)}</script>`;
}

/**
 * Safety tip of the day. The build fills in today's tip so the page reads well without
 * JavaScript; src/assets/tip.js swaps in the tip for the reader's day.
 */
export function tipBox(i18n, tips, today = todayInSlovenia()) {
  const texts = tips.map(x => i18n.loc(x.text, `tip ${x.id}`));
  return `<aside class="tip" data-tip>
  ${icon('book')}
  <div>
    <h2>${esc(i18n.t('tip.heading'))}</h2>
    <p data-tip-text>${esc(texts[tipIndex(today, texts.length)])}</p>
  </div>
  <script type="application/json" id="tips-data">${jsonScript(texts)}</script>
</aside>`;
}

export function beginnersPage({ i18n, site }) {
  const t = (k) => esc(i18n.t(k));
  const g = site.guide;
  const beginner = site.routes
    .filter(r => r.difficulty === 'lahka')
    .sort((a, b) => a.gainM - b.gainM)
    .slice(0, 3);
  const sections = g.sections.map(s => `<section class="guide-section" id="${esc(s.id)}">
  <h2>${esc(i18n.loc(s.title, `guide ${s.id} title`))}</h2>
  <ul>${join(s.items.map((item, k) => `<li>${esc(i18n.loc(item, `guide ${s.id} item ${k + 1}`))}</li>`))}</ul>
</section>`);

  // The emergency number first: on this page someone may be looking for it in a hurry.
  return `<h1>${t('beginners.heading')}</h1>
<p class="lead">${esc(i18n.loc(g.lead, 'guide lead'))}</p>

<aside class="sos" id="sos">
  <h2>${icon('phone')}${t('sos.heading')}</h2>
  <p>${t('sos.text')}</p>
  <a class="button button-danger button-block" href="tel:112">${icon('phone')}${t('sos.call')}</a>
</aside>

${tipBox(i18n, site.tips)}

${join(sections)}

<section>
  <h2>${t('home.beginnerHeading')}</h2>
  <div class="grid">${join(beginner.map(r => routeCard(r, i18n)))}</div>
  <p><a class="button button-block" href="${esc(urlPage('plan', i18n.lang))}">${t('beginners.planLink')}${icon('chevron', 'icon-end')}</a></p>
</section>`;
}
