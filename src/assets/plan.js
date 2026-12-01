/* "Načrtuj turo" in three steps: 1. is the route for me, 2. the day (weather, when to
   leave and turn round, crowds), 3. what to pack (gear, water, food).

   All the arithmetic lives in src/lib/ and is imported from /assets/lib/, the same files
   the tests run; this script only reads the form, calls those functions and writes the
   answers as text. Requests: the forecast from Open-Meteo (only the route's two
   coordinate pairs are sent) and, where the account server runs, /api/fitness. */
import { parseFitness, rateRoute, suggestRoutes } from './lib/fitness.js';
import { dayPlan, planProblems, clock, duration, parseClock, reminderIcs } from './lib/planner.js';
import { provisions, parseWeight, typicalTemperature, DEFAULT_WEIGHT_KG } from './lib/nutrition.js';
import { forecastUrl, forecastAvailable, assess, outlook } from './lib/weather.js';
import { crowdLevel, quieterDays } from './lib/crowd.js';
import { todayInSlovenia, addDays, monthOf } from './lib/calendar.js';
import { packingList } from './lib/packing.js';
import { icon } from './lib/icons.js';

const STEPS = ['ready', 'day', 'pack'];
const QUESTIONS = ['frequency', 'maxGainM', 'maxHours', 'experience'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const root = document.querySelector('[data-plan]');
const data = root && JSON.parse(document.getElementById('plan-data').textContent);
if (root) start();

function start() {
  const L = data.labels;
  const lang = document.documentElement.lang;
  const locale = lang === 'sl' ? 'sl-SI' : 'en-GB';
  const byId = new Map(data.routes.map(r => [r.id, r]));
  const today = todayInSlovenia();

  const t = (key, vars = {}) => (L[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  const num = (x) => Number(x).toLocaleString(locale, { maximumFractionDigits: 2 });
  const oneDecimal = (x) => Math.round(x * 10) / 10;
  const degrees = (x) => num(Math.round(x) || 0);   // never "-0 °C"
  const longDate = (iso) => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`));

  // --- tiny DOM helpers: text goes in as text, never as HTML ---------------------------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props ?? {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  }
  // Icons are fixed strings from lib/icons.js, never data, so parsing them is safe.
  const svg = (name) => {
    const tpl = document.createElement('template');
    tpl.innerHTML = icon(name);
    return tpl.content.firstChild;
  };
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(k => k != null && k !== false));
  const out = (name) => root.querySelector(`[data-box="${name}"] > [data-out]`);
  const notice = (text) => h('p', { class: 'notice' }, text);

  const MARK = { good: '✓', caution: '!', bad: '✕', ok: '✓', tight: '!', late: '✕', dark: '✕', low: '✓', medium: '!', high: '✕' };
  const MARK_ICON = { primerna: 'check', izziv: 'alert', prezahtevna: 'cross', good: 'check', caution: 'alert', bad: 'cross' };
  const OPTION_MARK = { primerna: '✓', izziv: '!', prezahtevna: '✕' };
  // The step bar doubles as the summary: one short line under each step.
  const STATUS_MARK = { good: '✓', caution: '!', bad: '✕' };
  const VERDICT_LEVEL = { primerna: 'good', izziv: 'caution', prezahtevna: 'bad' };
  const TIME_LEVEL = { ok: 'good', tight: 'caution', late: 'bad', dark: 'bad' };
  const LEVELS = ['good', 'caution', 'bad'];
  const worst = (...levels) => LEVELS[Math.max(...levels.filter(Boolean).map(l => LEVELS.indexOf(l)))];
  const marked = (cls, mark, text) => h('p', { class: `verdict ${cls}` },
    h('span', { class: 'badge-mark', 'aria-hidden': 'true' }, mark), h('span', null, text));
  const verdictCard = (cls, mark, title, ...body) => h('div', { class: `verdict-card ${cls}` },
    h('span', { class: 'vc-mark' }, svg(mark)),
    h('div', null, h('strong', null, title), ...body));

  // localStorage can be unavailable (private mode, blocked storage); the page still works.
  const local = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* not kept */ } }
  };
  const KEYS = { fitness: 'kekec.fitness', weight: 'kekec.weightKg', last: 'kekec.lastPlan', packed: 'kekec.packed' };

  const els = {
    route: root.querySelector('#p-route'),
    routeMeta: root.querySelector('[data-route-meta]'),
    link: root.querySelector('[data-result-link]'),
    browseHint: root.querySelector('[data-browse-hint]'),
    date: root.querySelector('#p-date'),
    form: root.querySelector('[data-fitness-form]'),
    readyHeading: root.querySelector('[data-ready-heading]'),
    readyLead: root.querySelector('[data-ready-lead]'),
    readyNext: root.querySelector('[data-step="ready"] [data-next]'),
    status: root.querySelector('[data-fitness-status]'),
    summary: root.querySelector('[data-profile-summary]'),
    tags: root.querySelector('[data-profile-tags]'),
    verdict: root.querySelector('[data-verdict]'),
    suggest: root.querySelector('[data-suggest]'),
    suggestHeading: root.querySelector('[data-suggest-heading]'),
    suggestList: root.querySelector('[data-suggest-list]'),
    steps: root.querySelector('.steps'),
    start: root.querySelector('#p-start'),
    startHint: root.querySelector('[data-start-hint]'),
    routeCard: root.querySelector('.plan-route'),
    weight: root.querySelector('#p-weight'),
    temp: root.querySelector('#p-temp'),
    tempSource: root.querySelector('[data-temp-source]'),
    packBar: root.querySelector('[data-pack-bar]'),
    packCount: root.querySelector('[data-pack-count]'),
    doneCard: root.querySelector('[data-box="done"]'),
    doneHeading: root.querySelector('[data-box="done"] h3'),
    reminderBox: root.querySelector('[data-reminder-box]'),
    reminders: [...root.querySelectorAll('[data-reminder]')]
  };

  const state = {
    profile: null,
    editing: false,           // fitness questions open although a profile exists
    signedIn: false,
    forecasts: new Map(),     // route id -> { status: 'loading'|'ok'|'error', data }
    startTouched: false,
    tempTouched: false,
    step: 'ready',
    plan: null,
    packed: local.get(KEYS.packed) ?? {}    // route id -> [item keys already packed]
  };

  // --- initial values: ?route=&date=&step= in the URL, then what this browser remembers --
  const params = new URLSearchParams(location.search);
  const last = local.get(KEYS.last) ?? {};
  const wanted = params.get('route') ?? last.route;
  if (byId.has(wanted)) els.route.value = wanted;
  const qDate = params.get('date') ?? '';
  els.date.value = ISO.test(qDate) ? qDate
    : ISO.test(last.date ?? '') && last.date >= today && last.route === els.route.value ? last.date
    : addDays(today, 1);
  els.date.min = today;
  if (STEPS.includes(params.get('step'))) state.step = params.get('step');
  els.weight.value = parseWeight(local.get(KEYS.weight)) ?? DEFAULT_WEIGHT_KG;
  setProfile(parseFitness(local.get(KEYS.fitness) ?? {}).profile ?? null);
  root.hidden = false;

  // The account's profile wins over the browser's. An account without one gets the
  // browser's, so answering before signing up is not wasted.
  fetch('/api/fitness', { credentials: 'same-origin' })
    .then(res => res.json().then(j => ({ status: res.status, j })))
    .then(({ status, j }) => {
      if (status !== 200 || !j.ok) return;
      state.signedIn = true;
      const saved = j.fitness && parseFitness(j.fitness).profile;
      if (saved) { local.set(KEYS.fitness, saved); setProfile(saved); update(); }
      else if (state.profile) saveProfile(state.profile);
    })
    .catch(() => { /* static host: no accounts, the browser copy is all there is */ });

  // --- fitness profile ---------------------------------------------------------------------
  function setProfile(p) {
    state.profile = p;
    if (p) for (const k of QUESTIONS) els.form.elements[k].value = String(p[k]);
  }

  function showStatus(text) { els.status.textContent = text; els.status.hidden = false; }

  function saveProfile(p) {
    local.set(KEYS.fitness, p);
    showStatus(t('fitness.savedLocal'));
    if (!state.signedIn) return;
    fetch('/api/fitness', {
      method: 'PUT', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(p)
    }).then(res => res.json())
      .then(j => showStatus(t(j.ok ? 'fitness.savedAccount' : 'fitness.saveFailed')))
      .catch(() => showStatus(t('fitness.saveFailed')));
  }

  els.form.addEventListener('change', () => {
    const parsed = parseFitness(Object.fromEntries(QUESTIONS.map(k => [k, els.form.elements[k].value])));
    // Keep the questions open while someone is answering them.
    if (!state.profile) state.editing = true;
    state.profile = parsed.profile ?? null;
    if (parsed.profile) saveProfile(parsed.profile);
    update();
  });

  root.querySelector('[data-edit-fitness]').addEventListener('click', () => {
    state.editing = true;
    update();
    els.form.querySelector('input')?.focus();
  });

  // --- steps -------------------------------------------------------------------------------
  function goTo(step) {
    state.step = step;
    update();
    els.steps.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  for (const b of root.querySelectorAll('[data-goto]')) b.addEventListener('click', () => goTo(b.dataset.goto));
  for (const b of root.querySelectorAll('[data-next]')) b.addEventListener('click', () => goTo(b.dataset.next));

  // --- other events ------------------------------------------------------------------------
  const resetTouched = () => { state.startTouched = false; state.tempTouched = false; };
  const chooseRoute = (id) => { els.route.value = id; resetTouched(); update(); };
  els.route.addEventListener('change', () => chooseRoute(els.route.value));
  els.date.addEventListener('change', () => { resetTouched(); update(); });
  els.start.addEventListener('change', () => { state.startTouched = parseClock(els.start.value) !== null; update(); });
  els.weight.addEventListener('input', () => {
    const w = parseWeight(els.weight.value);
    if (w) local.set(KEYS.weight, w);
    update();
  });
  els.temp.addEventListener('input', () => { state.tempTouched = els.temp.value !== ''; update(); });
  for (const b of els.reminders) b.addEventListener('click', downloadReminder);

  // --- the forecast: one request per route covers all 16 days -------------------------------
  function forecastFor(route) {
    let fc = state.forecasts.get(route.id);
    if (fc) return fc;
    fc = { status: 'loading', data: null };
    state.forecasts.set(route.id, fc);
    const url = forecastUrl([
      { lat: route.trailhead.coords[0], lon: route.trailhead.coords[1], elevation: route.trailhead.elevation },
      { lat: route.coords[0], lon: route.coords[1], elevation: route.elevation }
    ]);
    fetch(url)
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(j => { fc.status = 'ok'; fc.data = j; })
      .catch(() => { fc.status = 'error'; })
      .finally(update);
    return fc;
  }

  // --- render ------------------------------------------------------------------------------
  function update() {
    render();
    renderSteps();
  }

  function render() {
    const route = byId.get(els.route.value);
    const date = els.date.value;
    // The steps are about one route: without one only the questions and suggestions show.
    if (!route) state.step = 'ready';
    els.steps.hidden = !route;

    const q = new URLSearchParams();
    if (route) q.set('route', route.id);
    if (ISO.test(date)) q.set('date', date);
    q.set('step', state.step);
    history.replaceState(null, '', `${location.pathname}?${q}`);
    // The name is kept too, for the "continue your plan" card on the home page.
    if (route) local.set(KEYS.last, { route: route.id, date, name: `${route.mountain} · ${route.name}` });

    for (const s of STEPS) setStatus(s, null, '');
    renderRouteHead(route);
    markOptions();

    const rating = route && state.profile ? rateRoute(route, state.profile) : null;
    renderReady(route, rating);
    renderSuggestions(route, rating);

    if (!route) { state.plan = null; return; }
    if (!ISO.test(date)) {
      state.plan = null;
      for (const name of ['weather', 'time', 'crowd', 'pack', 'food', 'done']) fill(out(name), notice(t('plan.needDate')));
      for (const b of els.reminders) b.disabled = true;
      return;
    }

    const upMin = rating?.upMin ?? route.timeUpMin;
    const downMin = rating?.downMin ?? route.timeDownMin;
    const past = date < today;

    const plan = dayPlan(route, { date, upMin, downMin,
      startMin: state.startTouched ? parseClock(els.start.value) : null });
    state.plan = { route, date, plan };
    if (!state.startTouched) els.start.value = clock(plan.start);
    renderTime(route, plan, past);

    const fc = !past && forecastAvailable(date, today) ? forecastFor(route) : null;
    const weather = fc?.status === 'ok' ? assess(fc.data, date, route.elevation) : null;
    renderWeather(route, past, fc, weather);
    renderCrowd(route, date, fc?.status === 'ok' ? outlook(fc.data, route.elevation) : {});
    if (!past) {
      // All well: the start time. Otherwise name what is wrong, the worst thing first.
      const factors = [
        [TIME_LEVEL[plan.verdict], `status.time.${plan.verdict}`],
        [weather?.level, `status.weather.${weather?.level}`],
        [plan.inSeason ? null : 'caution', 'status.season']
      ];
      const level = worst(...factors.map(([l]) => l));
      const problem = level !== 'good' && factors.find(([l]) => l === level);
      setStatus('day', level, problem ? t(problem[1]) : t('status.start', { time: clock(plan.start) }));
    }

    const p = renderFood(route, plan, date, upMin, downMin, weather);
    renderPack(route, plan, date, p);
    renderDone(route, plan, past, planProblems({ rating, weather, plan }));
  }

  /** A step behind the current one counts as done only if it gave an answer: skipping the
      questions leaves step 1 open, with "4 vprašanja" under it. */
  function renderSteps() {
    const at = STEPS.indexOf(state.step);
    for (const b of root.querySelectorAll('[data-goto]')) {
      const i = STEPS.indexOf(b.dataset.goto);
      const answered = /\bs-(good|caution|bad)\b/.test(b.querySelector('[data-step-status]').className);
      if (i === at) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.classList.toggle('done', i < at && answered);
    }
    for (const s of root.querySelectorAll('[data-step]')) s.hidden = s.dataset.step !== state.step;
  }

  function setStatus(step, level, text) {
    const el = root.querySelector(`[data-goto="${step}"] [data-step-status]`);
    el.textContent = text && level ? `${STATUS_MARK[level]} ${text}` : text;
    el.className = `step-status${level ? ` s-${level}` : ''}`;
  }

  function renderRouteHead(route) {
    els.browseHint.hidden = Boolean(route);
    els.link.hidden = !route;
    els.routeMeta.hidden = !route;
    if (!route) return;
    els.link.href = route.url;
    els.routeMeta.textContent = t('plan.routeMeta', {
      elevation: route.elevation, gain: route.gainM, up: duration(route.timeUpMin), trailhead: route.trailhead.name
    });
  }

  /** With a profile, every route in the list carries its verdict: ✓ suits you, ! a challenge, ✕ too hard. */
  function markOptions() {
    for (const opt of els.route.querySelectorAll('option[value]')) {
      if (!opt.value) continue;
      opt.dataset.text ??= opt.textContent;
      const v = state.profile ? rateRoute(byId.get(opt.value), state.profile).verdict : null;
      opt.textContent = v ? `${OPTION_MARK[v]} ${opt.dataset.text}` : opt.dataset.text;
    }
  }

  function reasonText(r) {
    const grade = (k) => L[`difficulty.${k}`] ?? k;
    switch (r.code) {
      case 'gain': return t('reason.gain', { route: r.routeValue, you: r.yourValue });
      case 'time': return t('reason.time', { route: duration(r.routeValue), you: duration(r.yourValue) });
      case 'grade': return t(`reason.grade.${r.level}`, { route: grade(r.routeValue), you: grade(r.yourValue) });
      case 'approach_ok': return t('reason.approach_ok', { route: grade(r.routeValue) });
      default: return t(`reason.${r.code}`);
    }
  }

  function renderReady(route, rating) {
    const p = state.profile;
    els.form.hidden = Boolean(p) && !state.editing;
    els.summary.hidden = !p || state.editing;
    els.readyHeading.textContent = t(route ? 'ready.heading' : 'ready.headingNoRoute');
    els.readyLead.textContent = t(route ? 'ready.lead' : 'ready.leadNoRoute');
    els.readyLead.hidden = els.form.hidden;
    els.readyNext.hidden = !route;
    if (p) {
      fill(els.tags, QUESTIONS.map(k => h('span', { class: 'tag' },
        t(k === 'experience' ? `fitness.expShort.${p[k]}` : `fitness.${k}.${p[k]}`))));
    }

    if (!p) setStatus('ready', null, t('status.answer'));
    if (!rating) return fill(els.verdict);
    setStatus('ready', VERDICT_LEVEL[rating.verdict], t(`status.${rating.verdict}`));
    fill(els.verdict, verdictCard(`v-${rating.verdict}`, MARK_ICON[rating.verdict], t(`verdict.${rating.verdict}`),
      h('ul', null, (rating.reasons.length ? rating.reasons.map(reasonText) : [t('reason.none')]).map(x => h('li', null, x))),
      h('p', { class: 'muted' }, t('plan.yourTimes', {
        up: duration(rating.upMin), down: duration(rating.downMin), total: duration(rating.totalMin)
      }))));
  }

  /** Routes that suit the profile: when none is chosen yet, or the chosen one does not suit. */
  function renderSuggestions(route, rating) {
    const show = state.profile && (!route || rating?.verdict !== 'primerna');
    els.suggest.hidden = !show;
    if (!show) return;
    const date = els.date.value;
    const month = ISO.test(date) ? monthOf(date) : null;
    const list = suggestRoutes(data.routes, state.profile, { limit: 6, month })
      .filter(x => x.route.id !== route?.id).slice(0, 5);
    els.suggestHeading.textContent = t(route ? 'ready.alternatives' : 'plan.suggestHeading');
    fill(els.suggestList, list.map(({ route: r }) => h('li', null,
      h('a', { href: `?route=${encodeURIComponent(r.id)}`, onclick: (e) => {
        e.preventDefault();
        chooseRoute(r.id);
        els.routeCard.scrollIntoView({ block: 'start', behavior: 'smooth' });
      } },
        `${r.mountain} · ${r.name}`),
      ' ', h('span', { class: 'muted' }, `${L[`difficulty.${r.difficulty}`]} · ${r.gainM} m · ${duration(r.timeUpMin)}`))));
    if (!list.length) fill(els.suggestList, h('li', { class: 'muted' }, t('ready.noSuggestions')));
  }

  function renderTime(route, plan, past) {
    for (const b of els.reminders) b.disabled = past || plan.turnBy <= plan.start;
    // The latest start belongs with the start field, and names the rule that sets it:
    // the 14:00 storm rule, or daylight.
    els.startHint.textContent = past || !plan.fitsInDay ? ''
      : plan.stormRelevant && plan.stormStartBy <= plan.startBy ? t('time.stormRule', { time: clock(plan.stormStartBy) })
      : t('time.startBy', { time: clock(plan.startBy) });
    if (past) return fill(out('time'), notice(t('plan.pastDate')));

    // The day as a timeline. The turn-round time is a limit, not an event, so it sits
    // below as its own line rather than between the summit and the return.
    const events = [
      { min: plan.sunrise, icon: 'sunrise', label: t('time.sunrise'), cls: 'tl-sun' },
      { min: plan.start, icon: 'start', label: t('time.start'), cls: 'tl-key' },
      { min: plan.summitAt, icon: 'summit', label: t('time.summit') },
      { min: plan.returnAt, icon: 'finish', label: t('time.return') },
      { min: plan.sunset, icon: 'sunset', label: t('time.sunset'), cls: 'tl-sun' }
    ].sort((a, b) => a.min - b.min);

    fill(out('time'),
      !plan.inSeason && h('p', { class: 'warning-inline' },
        t('time.outOfSeason', { season: route.season }), route.seasonNote ? ` ${route.seasonNote}` : ''),
      h('ol', { class: 'timeline' }, events.map(e => h('li', { class: e.cls },
        svg(e.icon), h('span', { class: 'tl-time' }, clock(e.min)), h('span', null, e.label)))),
      // Spare time is said against sunset, the time people know, not against the margin.
      marked(`t-${plan.verdict}`, MARK[plan.verdict], t(`time.verdict.${plan.verdict}`, { spare: duration(Math.max(0, plan.sunset - plan.returnAt)) })),
      h('p', null, h('strong', null, t('time.turnByLine', { time: clock(plan.turnBy) }))),
      !plan.fitsInDay && h('p', { class: 'warning-inline' }, t('time.notInDay')),
      plan.beforeSunrise && h('p', null, t('time.headlamp')),
      plan.stormLate && h('p', { class: 'warning-inline' }, t('time.stormLate')),
      h('p', { class: 'muted small' }, t('time.breaks', { breaks: duration(plan.breaksUp + plan.breaksDown) })));
  }

  function renderWeather(route, past, fc, weather) {
    const box = out('weather');
    if (past) return fill(box, notice(t('plan.pastDate')));
    if (!fc) return fill(box, notice(t('weather.unavailable')));
    if (fc.status === 'loading') return fill(box, h('p', { class: 'muted' }, t('weather.loading')));
    if (fc.status === 'error') return fill(box, notice(t('weather.error')));
    if (!weather) return fill(box, notice(t('weather.unavailable')));

    const row = (label, place, elev, d) => h('li', null, svg(d.kind),
      h('div', null,
        h('strong', null, `${label}: ${place} (${elev} m)`),
        t('weather.row', {
          kind: t(`weather.kind.${d.kind}`), tmin: degrees(d.tMin), tmax: degrees(d.tMax),
          mm: num(oneDecimal(d.precipMm ?? 0)), prob: d.precipProb ?? '–', gust: Math.round(d.gustKmh ?? 0)
        })));
    const warnText = (w) => {
      const key = w.level === 'bad' && (w.code === 'rain' || w.code === 'wind') ? `weather.w.${w.code}.bad` : `weather.w.${w.code}`;
      return t(key, { from: w.from, mm: num(oneDecimal(w.mm ?? 0)), kmh: Math.round(w.kmh ?? 0), c: degrees(w.c ?? 0), m: w.m });
    };
    fill(box,
      verdictCard(`w-${weather.level}`, MARK_ICON[weather.level], t(`weather.level.${weather.level}`)),
      h('ul', { class: 'wx-rows' },
        row(t('weather.trailhead'), route.trailhead.name, route.trailhead.elevation, weather.trailhead),
        row(t('weather.summit'), route.mountain, route.elevation, weather.summit)),
      weather.warnings.length > 0 && h('ul', { class: 'warn-list' }, weather.warnings.map(w =>
        h('li', { class: `w-${w.level}` }, svg('alert'), h('span', null, warnText(w))))));
  }

  /** Water and food for the day; returns the numbers for the packing list, or null. */
  function renderFood(route, plan, date, upMin, downMin, weather) {
    const month = monthOf(date);
    if (!state.tempTouched) {
      const typical = Math.round((typicalTemperature(month, route.trailhead.elevation) + typicalTemperature(month, route.elevation)) / 2);
      els.temp.value = weather?.hikeTempC ?? typical;
      els.tempSource.textContent = t(weather?.hikeTempC != null ? 'food.tempForecast' : 'food.tempTypical');
    }
    const weightKg = parseWeight(els.weight.value);
    const tempC = Number(els.temp.value);
    if (!weightKg || els.temp.value === '' || !Number.isFinite(tempC) || tempC < -30 || tempC > 45) {
      fill(out('food'), notice(t('food.invalid')));
      return null;
    }
    const p = provisions({ route, upMin, downMin, breaksMin: plan.breaksUp + plan.breaksDown, weightKg, tempC, month });
    fill(out('food'),
      h('p', null, t('food.energy', { kcal: num(p.kcal) }), ' ', t('food.rate', { rate: num(p.rateLPerH), temp: num(tempC) })));
    return p;
  }

  function renderPack(route, plan, date, p) {
    const month = monthOf(date);
    const list = packingList(route, { month, plan });
    const hut = route.approachHut;
    const hutOpen = hut && hut.seasonMonths.includes(month);

    const provisionsItems = p ? [
      { key: 'water', label: t('pack.water', { l: num(p.waterL) }),
        // Where to refill: the open hut on the way if there is one, else what the route's
        // own description says about water, else carry it all.
        note: p.refill ? t('food.carryRefill', { l: num(p.carryL), hut: hut.name })
          : `${hut && !hutOpen ? `${t('food.hutClosed', { hut: hut.name })} ` : ''}${route.waterNote || t('food.carryAll')}` },
      { key: 'food', label: t('pack.food', { kcal: num(p.foodKcal) }),
        note: Object.entries(p.foods).filter(([, n]) => n > 0).map(([k, n]) => t(`food.${k}`, { n })).join(', ') }
    ] : [];
    const gear = (x) => ({ key: x.key, label: t(`gear.${x.key}`), note: x.why ? t(`pack.why.${x.why}`) : null });
    const groups = [
      ['pack.group.provisions', provisionsItems],
      ['pack.group.route', list.route.map(gear)],
      ['pack.group.base', list.base.map(gear)]
    ].filter(([, items]) => items.length);

    const all = groups.flatMap(([, items]) => items.map(x => x.key));
    const packed = new Set((state.packed[route.id] ?? []).filter(k => all.includes(k)));
    const progress = () => {
      els.packBar.style.width = `${Math.round((packed.size / all.length) * 100)}%`;
      els.packCount.textContent = t('pack.count', { n: packed.size, total: all.length });
      setStatus('pack', packed.size === all.length ? 'good' : null, t('status.packed', { n: packed.size, total: all.length }));
    };
    const toggle = (key, on) => {
      if (on) packed.add(key); else packed.delete(key);
      state.packed[route.id] = [...packed];
      local.set(KEYS.packed, state.packed);
      progress();
    };

    fill(out('pack'),
      !plan.inSeason && h('p', { class: 'warning-inline' }, t('pack.outOfSeason')),
      groups.flatMap(([heading, items]) => [
        h('p', { class: 'packing-group' }, t(heading)),
        h('ul', { class: 'packing' }, items.map(x => h('li', null, h('label', null,
          h('input', { type: 'checkbox', checked: packed.has(x.key), onchange: (e) => toggle(x.key, e.target.checked) }),
          h('span', { class: 'pk-text' }, h('strong', null, x.label), x.note && h('small', null, x.note))))))
      ]));
    progress();
  }

  function renderDone(route, plan, past, problems) {
    // No "have a good hike" for a route too hard for you, a bad forecast or a return in
    // the dark: say what is wrong and where to change it.
    const unsafe = !past && problems.length > 0;
    els.doneCard.classList.toggle('done-warn', unsafe);
    els.doneHeading.textContent = t(unsafe ? 'done.headingWarn' : 'done.heading');
    els.reminderBox.hidden = unsafe || past;
    if (past) return fill(out('done'), h('p', null, t('plan.pastDate')));
    if (unsafe) return fill(out('done'), h('ul', null, problems.map(code => h('li', null, t(`done.why.${code}`)))));
    fill(out('done'),
      h('p', null, t('done.start', { time: clock(plan.start), place: route.trailhead.name })),
      h('p', null, t('done.turn', { time: clock(plan.turnBy) })),
      h('p', null, t('done.back', { time: clock(plan.returnAt), sunset: clock(plan.sunset) })),
      h('p', null, t('done.tell')));
  }

  function renderCrowd(route, date, weatherByDay) {
    const chosen = crowdLevel(date, route);
    const why = chosen.reasons.length ? chosen.reasons.map(r => t(`crowd.reason.${r}`)).join(', ') : t('crowd.workday');
    // A week either side of the chosen day, but nothing in the past.
    const weekBefore = addDays(date, -7);
    const from = weekBefore > today ? weekBefore : today;
    const quieter = quieterDays(from, route, { days: 15, outlook: weatherByDay, limit: 3 })
      .filter(d => d.score < chosen.score && d.date !== date);
    fill(out('crowd'),
      marked(`c-${chosen.level}`, MARK[chosen.level], `${t('crowd.chosen', { level: t(`crowd.level.${chosen.level}`) })} (${why})`),
      chosen.level !== 'low' && (quieter.length
        ? [h('p', null, t('crowd.suggest')), h('ul', { class: 'plain-list' }, quieter.map(d => h('li', null,
            `${longDate(d.date)} – ${t(`crowd.level.${d.level}`)}`,
            d.weather ? ` · ${t(`crowd.weather.${d.weather}`)}` : '', ' ',
            h('button', { type: 'button', class: 'link-button', onclick: () => { els.date.value = d.date; resetTouched(); update(); } },
              t('crowd.pick')))))]
        : h('p', { class: 'muted' }, t('crowd.none'))),
      h('p', null, t('crowd.time')));
  }

  function downloadReminder() {
    if (!state.plan) return;
    const { route, date, plan } = state.plan;
    const name = `${route.mountain} · ${route.name}`;
    const ics = reminderIcs({
      date, turnBy: plan.turnBy, backBy: plan.backBy,
      title: t('ics.title', { route: name }),
      description: t('ics.description', { turn: clock(plan.turnBy), back: clock(plan.backBy), sunset: clock(plan.sunset) }),
      uid: `${route.id}-${date}@kekec`
    });
    const a = h('a', {
      href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' })),
      download: `kekec-${route.id}-${date}.ics`
    });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  update();
}
