// The prototype features: fitness profile and route rating, weather for the chosen day,
// start time and the "back before sunset" reminder, water and food, quieter days, the
// beginners guide and the tip of the day.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

import { Report } from './lib/report.js';
import { createI18n } from './lib/i18n.js';
import { derive } from './lib/derive.js';
import { validateContent } from './lib/validate.js';
import { alternate, urlPlan, urlPage } from './lib/paths.js';
import { parseFitness, rateRoute, suggestRoutes, personalMinutes, FREQUENCIES, MAX_GAIN_OPTIONS,
         MAX_HOURS_OPTIONS, EXPERIENCE } from './lib/fitness.js';
import { easter, holidays, utcOffsetMin, isBridgeDay, isSchoolHoliday, tipIndex, weekday, addDays } from './lib/calendar.js';
import { sunTimes } from './lib/sun.js';
import { dayPlan, planProblems, clock, parseClock, reminderIcs, breaksFor } from './lib/planner.js';
import { provisions, foodExamples, parseWeight, typicalTemperature, FOODS } from './lib/nutrition.js';
import { forecastUrl, forecastAvailable, weatherKind, assess, outlook, LIMITS } from './lib/weather.js';
import { crowdLevel, quieterDays } from './lib/crowd.js';
import { packingList, BASE_GEAR } from './lib/packing.js';
import { icon, ICONS } from './lib/icons.js';
import { openStore } from './auth/store.js';
import { createApi } from './auth/api.js';
import { toRows, toSql } from './lib/sql-export.js';
import { planPage, planRoute, beginnersPage, tipBox, BROWSER_LIB, STEPS } from './render/pages-plan.js';
import * as core from './render/pages-core.js';

const ROOT = new URL('..', import.meta.url);
const readJson = (p) => JSON.parse(fs.readFileSync(new URL(p, ROOT), 'utf8'));
const RAW = {
  mountains: readJson('data/mountains.json'),
  routes: readJson('data/routes.json'),
  trailheads: readJson('data/trailheads.json'),
  huts: readJson('data/huts.json')
};
const CONTENT = { tips: readJson('data/tips.json'), guide: readJson('data/guide.json'), slovenia: readJson('data/slovenia.json') };
const DICTS = { sl: readJson('i18n/sl.json'), en: readJson('i18n/en.json') };
const SITE = { ...derive(RAW), ...CONTENT };
const FORECAST = readJson('src/fixtures/open-meteo-krma-triglav.json');   // real answer, trimmed to 2 days

const i18nFor = (lang) => createI18n(lang, DICTS, new Report());
/** A route exactly as the planner page hands it to the browser modules. */
const route = (id) => planRoute(SITE.routes.find(r => r.id === id), i18nFor('sl'));
const near = (actual, expected, tolerance, msg) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${msg}: ${actual} vs ${expected} (±${tolerance})`);

const BEGINNER = { frequency: 'redko', maxGainM: 500, maxHours: 3, experience: 'lahka' };
const STRONG = { frequency: 'tedensko', maxGainM: 2000, maxHours: 10, experience: 'zelo-zahtevna' };

// --------------------------------------------------------------------------
// Fitness profile and the rating
// --------------------------------------------------------------------------

test('fitness profile: form strings are accepted, anything off the list names the field', () => {
  assert.deepEqual(parseFitness({ frequency: 'mesecno', maxGainM: '1000', maxHours: '5', experience: 'zahtevna' }),
    { profile: { frequency: 'mesecno', maxGainM: 1000, maxHours: 5, experience: 'zahtevna' } });
  const field = (over) => parseFitness({ ...BEGINNER, ...over }).field;
  assert.equal(field({ frequency: 'vcasih' }), 'frequency');
  assert.equal(field({ maxGainM: 750 }), 'maxGainM', 'only the offered answers');
  assert.equal(field({ maxHours: '' }), 'maxHours');
  assert.equal(field({ experience: 'brezpotje' }), 'experience', 'nobody self-rates into pathless terrain');
  assert.equal(parseFitness(null).error, 'bad_request');
});

test('personal times: occasional hikers are slower than the signpost, weekly ones faster', () => {
  assert.equal(personalMinutes(100, { frequency: 'redko' }), 120);
  assert.equal(personalMinutes(100, { frequency: 'mesecno' }), 100);
  assert.equal(personalMinutes(100, { frequency: 'tedensko' }), 90);
});

test('rating: Šmarna gora suits a beginner, Triglav čez Krmo does not -- but its approach does', () => {
  const easy = rateRoute(route('smarna-gora-iz-tacna'), BEGINNER);
  assert.equal(easy.verdict, 'primerna');
  assert.deepEqual(easy.reasons, []);

  const triglav = rateRoute(route('triglav-cez-krmo'), BEGINNER);
  assert.equal(triglav.verdict, 'prezahtevna');
  const codes = triglav.reasons.map(r => r.code);
  for (const c of ['gain', 'time', 'grade', 'ferrata', 'approach_ok']) assert.ok(codes.includes(c), c);
  assert.ok(triglav.approachOk, 'the lahka walk to Planika is a real plan for this person');
});

test('rating: one grade above your experience is a challenge, two is too much, pathless always too much', () => {
  const jalovec = route('jalovec-iz-vrsica');   // zelo zahtevna, 1300 m, 10 h
  const oneUp = rateRoute(jalovec, { ...STRONG, frequency: 'mesecno', experience: 'zahtevna' });
  assert.equal(oneUp.verdict, 'izziv');
  assert.deepEqual(oneUp.reasons.find(r => r.code === 'grade'), {
    code: 'grade', level: 'izziv', routeValue: 'zelo-zahtevna', yourValue: 'zahtevna' });

  assert.equal(rateRoute(jalovec, { ...STRONG, experience: 'lahka' }).verdict, 'prezahtevna');

  const pathless = { difficulty: 'brezpotje', gainM: 400, timeUpMin: 60, timeDownMin: 45, viaFerrata: false };
  assert.equal(rateRoute(pathless, STRONG).verdict, 'prezahtevna');
});

test('rating: the load is compared with what you said you manage, with a 25 % challenge band', () => {
  const r = { difficulty: 'lahka', gainM: 1100, timeUpMin: 120, timeDownMin: 60, viaFerrata: false };
  const p = { frequency: 'mesecno', maxGainM: 1000, maxHours: 5, experience: 'lahka' };
  assert.equal(rateRoute(r, p).verdict, 'izziv', '1100 m against 1000 m');
  assert.equal(rateRoute({ ...r, gainM: 1300 }, p).verdict, 'prezahtevna', '1300 m against 1000 m');
  assert.equal(rateRoute({ ...r, gainM: 900 }, p).reasons[0]?.code, 'near_limit');
  // A rating can add caution, never remove it: a strong hiker still gets the challenge on a 12 h day.
  assert.equal(rateRoute(route('triglav-cez-krmo'), STRONG).verdict, 'izziv');
});

test('suggestions: only suitable routes, only in season, the biggest day first', () => {
  const profile = { frequency: 'mesecno', maxGainM: 1500, maxHours: 8, experience: 'zahtevna' };
  const all = SITE.routes.map(r => planRoute(r, i18nFor('sl')));
  const december = suggestRoutes(all, profile, { month: 12, limit: 10 });
  assert.ok(december.length > 0);
  for (const { route: r, rating } of december) {
    assert.equal(rating.verdict, 'primerna', r.id);
    assert.ok(r.seasonMonths.includes(12), `${r.id} is not in season in December`);
  }
  const gains = december.map(x => x.route.gainM);
  assert.deepEqual(gains, [...gains].sort((a, b) => b - a));
});

// --------------------------------------------------------------------------
// Calendar and sun
// --------------------------------------------------------------------------

test('calendar: Easter, the Slovenian work-free days and the summer-time switch', () => {
  assert.equal(easter(2025), '2025-04-20');
  assert.equal(easter(2026), '2026-04-05');
  assert.equal(easter(2027), '2027-03-28');
  const h = holidays(2026);
  assert.equal(h.size, 14);
  for (const d of ['2026-02-08', '2026-04-06', '2026-06-25', '2026-08-15', '2026-11-01', '2026-12-26']) assert.ok(h.has(d), d);
  assert.equal(utcOffsetMin('2026-03-28'), 60);
  assert.equal(utcOffsetMin('2026-03-29'), 120);
  assert.equal(utcOffsetMin('2026-10-24'), 120);
  assert.equal(utcOffsetMin('2026-10-25'), 60);
  assert.equal(weekday('2026-11-28'), 6);
});

test('calendar: bridge days and school holidays', () => {
  assert.ok(isBridgeDay('2026-06-26'), 'Friday after Thursday 25 June');
  assert.ok(isBridgeDay('2027-04-26'), 'Monday before Tuesday 27 April');
  assert.ok(!isBridgeDay('2026-06-24'));
  assert.ok(!isBridgeDay('2026-06-27'), 'a Saturday is a weekend, not a bridge');
  assert.ok(isSchoolHoliday('2026-07-20'));
  assert.ok(isSchoolHoliday('2026-10-30'));
  assert.ok(!isSchoolHoliday('2026-11-25'));
});

test('tip of the day: the same all day, a different one tomorrow, always a valid index', () => {
  const n = CONTENT.tips.length;
  let day = '2026-01-01';
  for (let i = 0; i < 400; i++, day = addDays(day, 1)) {
    const k = tipIndex(day, n);
    assert.ok(k >= 0 && k < n);
    assert.notEqual(k, tipIndex(addDays(day, 1), n), day);
  }
});

test('sun: Ljubljana on the solstices, to within a few minutes of the almanac', () => {
  const june = sunTimes('2026-06-21', 46.0569, 14.5058);
  near(june.sunrise, 5 * 60 + 11, 3, 'June sunrise 05:11');
  near(june.sunset, 20 * 60 + 57, 3, 'June sunset 20:57');
  const dec = sunTimes('2026-12-21', 46.0569, 14.5058);
  near(dec.sunrise, 7 * 60 + 42, 3, 'December sunrise 07:42');
  near(dec.sunset, 16 * 60 + 20, 3, 'December sunset 16:20');
  assert.ok(june.dusk > june.sunset && june.dusk - june.sunset < 50);
});

test('sun: agrees with Open-Meteo for Krma on the fixture days', () => {
  const d = FORECAST[0].daily;
  const minutes = (s) => Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16));
  d.time.forEach((day, i) => {
    const s = sunTimes(day, FORECAST[0].latitude, FORECAST[0].longitude);
    near(s.sunrise, minutes(d.sunrise[i]), 3, `${day} sunrise`);
    near(s.sunset, minutes(d.sunset[i]), 3, `${day} sunset`);
  });
});

// --------------------------------------------------------------------------
// Start time, return and the reminder
// --------------------------------------------------------------------------

test('§4.2 worked example: Tominškova pot, 6 h 40 up -- leave Vrata by 06:30', () => {
  const p = dayPlan(route('triglav-tominskova'), { date: '2026-07-15' });
  assert.equal(breaksFor(400), 50);
  assert.equal(clock(p.stormStartBy), '06:30');
  assert.ok(p.stormRelevant);
  assert.equal(clock(p.startBy), '06:30');
  assert.equal(clock(p.start), '06:30');
  assert.ok(p.inSeason && p.fitsInDay);
});

test('a short winter walk starts at first light, not before it', () => {
  const p = dayPlan(route('smarna-gora-iz-tacna'), { date: '2026-11-28' });
  assert.ok(p.start >= p.sunrise, `${clock(p.start)} before sunrise ${clock(p.sunrise)}`);
  assert.ok(!p.beforeSunrise && !p.stormRelevant);
  assert.equal(p.verdict, 'ok');
});

test('a day too long for the light says so instead of suggesting a 01:30 start', () => {
  const p = dayPlan(route('triglav-cez-krmo'), { date: '2026-12-05' });
  assert.ok(!p.fitsInDay);
  assert.ok(!p.inSeason);
  assert.ok(p.start >= p.sunrise - 60, clock(p.start));
  assert.ok(['late', 'dark'].includes(p.verdict));
});

test('the verdict follows the chosen start: ok, tight, late, dark', () => {
  const r = route('smarna-gora-iz-tacna');
  const at = (hhmm) => dayPlan(r, { date: '2026-11-28', startMin: parseClock(hhmm) });
  const p = at('09:00');
  assert.equal(p.returnAt - p.start, p.roundTripMin);
  assert.equal(p.verdict, 'ok');
  assert.equal(at(clock(p.backBy - p.roundTripMin - 30)).verdict, 'tight');
  assert.equal(at(clock(p.backBy - p.roundTripMin + 15)).verdict, 'late');
  assert.equal(at('15:30').verdict, 'dark');
  const descent = p.roundTripMin - (p.summitAt - p.start);
  assert.equal(p.turnBy + descent, p.backBy, 'turning round at turnBy gets you back exactly at backBy');
});

test('parseClock reads what <input type="time"> sends and nothing else', () => {
  assert.equal(parseClock('06:30'), 390);
  assert.equal(parseClock('6:30'), 390);
  for (const bad of ['', '24:00', '06:60', 'six', null]) assert.equal(parseClock(bad), null, String(bad));
});

test('the reminder is a valid calendar file with two alarms at the turn-round time', () => {
  const ics = reminderIcs({
    date: '2026-07-15', turnBy: 13 * 60 + 5, backBy: 20 * 60 + 20,
    title: 'Kekec: čas za sestop, Triglav · Tominškova pot', description: 'Obrni se do 13:05; nazaj do 20:20',
    uid: 'triglav-tominskova-2026-07-15@kekec', now: new Date('2026-07-01T10:00:00Z')
  });
  const lines = ics.split('\r\n');
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), 'CRLF line ends only');
  assert.ok(lines.includes('DTSTART:20260715T130500'));
  assert.ok(lines.includes('DTEND:20260715T202000'));
  assert.ok(lines.includes('DTSTAMP:20260701T100000Z'));
  assert.equal(lines.filter(l => l === 'BEGIN:VALARM').length, 2);
  assert.ok(lines.includes('TRIGGER:-PT15M') && lines.includes('TRIGGER:PT0M'));
  assert.ok(lines.includes('DESCRIPTION:Obrni se do 13:05\\; nazaj do 20:20'), 'text is escaped');
});

// --------------------------------------------------------------------------
// Water and food
// --------------------------------------------------------------------------

const SIMPLE = { gainM: 1000, distanceKm: 5, elevation: 1800, trailhead: { elevation: 800 }, approachHut: null };

test('energy and food follow the named constants', () => {
  const p = provisions({ route: SIMPLE, upMin: 180, downMin: 120, breaksMin: 40, weightKg: 75, tempC: 10, month: 7 });
  // 75 kg x (0.5 x 10 km + 1.0 x 10 + 0.2 x 10 + 1.0 x 5.67 h) = 1700 kcal
  assert.equal(p.kcal, 1700);
  assert.equal(p.foodKcal, 850);
  assert.equal(p.waterL, 2, '0.4 L/h at 10 °C for 5 h of walking');
  assert.equal(provisions({ route: SIMPLE, upMin: 180, downMin: 120, breaksMin: 40, weightKg: 75, tempC: 30, month: 7 }).waterL, 4.5);
});

test('more heat or more weight never means less water or food', () => {
  const base = { route: SIMPLE, upMin: 180, downMin: 120, breaksMin: 40, month: 7 };
  let last = 0;
  for (const tempC of [-5, 5, 15, 25, 35]) {
    const w = provisions({ ...base, weightKg: 75, tempC }).waterL;
    assert.ok(w >= last, `${tempC} °C`);
    last = w;
  }
  const light = provisions({ ...base, weightKg: 55, tempC: 20 });
  const heavy = provisions({ ...base, weightKg: 95, tempC: 20 });
  assert.ok(heavy.kcal > light.kcal && heavy.waterL >= light.waterL);
});

test('an open hut on the route means less water to carry; a closed one does not', () => {
  const r = route('triglav-cez-krmo');   // Planika, open June to September
  const day = (month) => provisions({ route: r, upMin: 420, downMin: 330, breaksMin: 95, weightKg: 75, tempC: 15, month });
  const august = day(8);
  assert.ok(august.refill);
  assert.ok(august.carryL < august.waterL);
  const november = day(11);
  assert.ok(!november.refill);
  assert.equal(november.carryL, november.waterL);
});

test('food examples add up to at least the food to take', () => {
  for (const kcal of [150, 350, 850, 1950, 3000]) {
    const f = foodExamples(kcal);
    const sum = f.sandwich * FOODS.sandwich + f.bar * FOODS.bar + f.trailMix * FOODS.trailMix;
    assert.ok(sum >= kcal && sum < kcal + FOODS.trailMix, `${kcal}: ${JSON.stringify(f)}`);
  }
});

test('weight input and the typical temperature for days beyond the forecast', () => {
  assert.equal(parseWeight('75'), 75);
  assert.equal(parseWeight('72,6'), 73);
  for (const bad of ['', '20', '250', 'abc', null]) assert.equal(parseWeight(bad), null, String(bad));
  assert.equal(typicalTemperature(7, 300), 27);
  assert.equal(typicalTemperature(7, 2300), 14, '-0.65 °C per 100 m');
});

// --------------------------------------------------------------------------
// Weather
// --------------------------------------------------------------------------

test('one forecast request for trailhead and summit, with their elevations', () => {
  const r = route('triglav-cez-krmo');
  const url = new URL(forecastUrl([
    { lat: r.trailhead.coords[0], lon: r.trailhead.coords[1], elevation: r.trailhead.elevation },
    { lat: r.coords[0], lon: r.coords[1], elevation: r.elevation }
  ]));
  assert.equal(url.origin, 'https://api.open-meteo.com');
  assert.equal(url.searchParams.get('latitude'), `${r.trailhead.coords[0]},${r.coords[0]}`);
  assert.equal(url.searchParams.get('elevation'), `${r.trailhead.elevation},${r.elevation}`);
  assert.equal(url.searchParams.get('timezone'), 'Europe/Ljubljana');
  assert.equal(url.searchParams.get('forecast_days'), '16');
});

test('forecast range: today and the next 15 days', () => {
  assert.ok(forecastAvailable('2026-11-26', '2026-11-26'));
  assert.ok(forecastAvailable('2026-12-11', '2026-11-26'));
  assert.ok(!forecastAvailable('2026-12-12', '2026-11-26'));
  assert.ok(!forecastAvailable('2026-11-25', '2026-11-26'));
});

test('WMO weather codes map to words', () => {
  const cases = { 0: 'clear', 2: 'partly', 3: 'cloudy', 45: 'fog', 53: 'drizzle', 63: 'rain', 81: 'rain',
                  73: 'snow', 86: 'snow', 95: 'storm', 99: 'storm' };
  for (const [code, kind] of Object.entries(cases)) assert.equal(weatherKind(Number(code)), kind, code);
});

test('a real Open-Meteo answer: heavy snow on Triglav is a day to stay down', () => {
  const a = assess(FORECAST, '2026-11-26', 2864);
  assert.equal(a.summit.kind, 'snow');
  assert.equal(a.level, 'bad');
  assert.ok(a.warnings.some(w => w.code === 'snow' && w.level === 'bad'));
  assert.equal(typeof a.hikeTempC, 'number');
  assert.equal(assess(FORECAST, '2027-01-01', 2864), null, 'a day not in the answer');
  assert.deepEqual(Object.keys(outlook(FORECAST, 2864)), ['2026-11-25', '2026-11-26']);
});

/** A one-day, one-place Open-Meteo answer with every hour the same, unless overridden. */
function fakeLocation({ date = '2026-07-15', code = 1, tMax = 18, tMin = 8, precip = 0, prob = 10, gust = 20,
                        cape = 0, freezing = 4000, hourCodes = {} } = {}) {
  const hours = Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, '0')}:00`);
  return {
    daily: { time: [date], weather_code: [code], temperature_2m_max: [tMax], temperature_2m_min: [tMin],
             precipitation_sum: [precip], precipitation_probability_max: [prob], wind_gusts_10m_max: [gust] },
    hourly: { time: hours, temperature_2m: hours.map(() => (tMax + tMin) / 2),
              precipitation_probability: hours.map(() => prob), precipitation: hours.map(() => 0),
              weather_code: hours.map((_, h) => hourCodes[h] ?? code), wind_gusts_10m: hours.map(() => gust),
              cape: hours.map(() => cape), freezing_level_height: hours.map(() => freezing) }
  };
}
const warnings = (summit, base = {}) =>
  assess([fakeLocation(base), fakeLocation(summit)], '2026-07-15', 2500).warnings.map(w => `${w.code}:${w.level}`);

test('weather warnings: storms, wind, rain, cold and heat, each at its named threshold', () => {
  assert.deepEqual(warnings({}), [], 'a fine summer day');
  assert.deepEqual(warnings({ hourCodes: { 15: 95 } }), ['storm:bad']);
  assert.equal(assess([fakeLocation(), fakeLocation({ hourCodes: { 15: 95 } })], '2026-07-15', 2500)
    .warnings[0].from, 15, 'the hour the storm starts');
  assert.deepEqual(warnings({ cape: LIMITS.stormCapeJkg, prob: LIMITS.stormProbPct }), ['storm_risk:caution']);
  assert.deepEqual(warnings({ cape: LIMITS.stormCapeJkg, prob: 10 }), [], 'energy without rain chance is not a storm');
  assert.deepEqual(warnings({ gust: LIMITS.gustCautionKmh }), ['wind:caution']);
  assert.deepEqual(warnings({ gust: LIMITS.gustDangerKmh }), ['wind:bad']);
  assert.deepEqual(warnings({ precip: 3 }), ['rain:caution']);
  assert.deepEqual(warnings({ precip: 20 }), ['rain:bad']);
  assert.deepEqual(warnings({ tMin: -2 }), ['frost:caution']);
  assert.deepEqual(warnings({ freezing: 2200 }), ['freezing_level:caution'], 'freezing level under a 2500 m summit');
  assert.deepEqual(warnings({}, { tMax: 31 }), ['heat:caution'], 'heat is judged at the trailhead');
  assert.equal(assess([fakeLocation(), fakeLocation({ gust: 80 })], '2026-07-15', 2500).level, 'bad');
});

// --------------------------------------------------------------------------
// Crowds
// --------------------------------------------------------------------------

test('crowds: weekdays are quiet, weekends busier, holidays in the high summer busiest', () => {
  const smarna = route('smarna-gora-iz-tacna');
  const triglav = route('triglav-cez-krmo');
  assert.deepEqual(crowdLevel('2026-11-25', smarna), { level: 'low', score: 0, reasons: [] });
  assert.deepEqual(crowdLevel('2026-11-28', smarna).reasons, ['weekend']);
  assert.equal(crowdLevel('2026-11-28', smarna).level, 'medium');
  const ferragosto = crowdLevel('2026-08-15', triglav);
  assert.equal(ferragosto.level, 'high');
  assert.deepEqual(ferragosto.reasons, ['holiday', 'school', 'peak_season']);
  assert.deepEqual(crowdLevel('2026-06-26', smarna).reasons, ['bridge', 'school']);
});

test('quieter days: in season, no bad forecast, quietest first', () => {
  const smarna = route('smarna-gora-iz-tacna');
  const days = quieterDays('2026-11-25', smarna, { outlook: { '2026-11-25': 'bad', '2026-11-26': 'good' }, limit: 5 });
  assert.ok(!days.some(d => d.date === '2026-11-25'), 'bad weather is never suggested');
  assert.equal(days[0].date, '2026-11-26', 'good weather breaks the tie');
  assert.ok(days.every(d => d.level === 'low'));
  assert.ok(days.every(d => ![0, 6].includes(weekday(d.date))));
  assert.deepEqual(quieterDays('2026-11-25', route('triglav-cez-krmo')), [], 'Triglav has no season in December');
});

// --------------------------------------------------------------------------
// The fitness profile on the server
// --------------------------------------------------------------------------

const ROUTE_IDS = new Set(RAW.routes.map(r => r.id));
const PASSWORD = 'dolgo-geslo-za-test';

async function withServer(fn, file = null) {
  const store = openStore(file);
  const api = createApi({ store, routeIds: ROUTE_IDS });
  const server = http.createServer(async (req, res) => { if (!(await api(req, res))) res.writeHead(404).end(); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, cookie) => {
    const headers = { ...(cookie && { cookie }), ...(body !== undefined && { 'content-type': 'application/json' }) };
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json(), setCookie: res.headers.get('set-cookie') };
  };
  const signUp = async (name) => {
    const res = await call('POST', '/api/register', {
      email: `${name}@example.com`, username: name, password: PASSWORD, passwordConfirm: PASSWORD });
    assert.equal(res.status, 201);
    return res.setCookie.split(';')[0];
  };
  try { await fn({ call, signUp, store }); } finally { server.close(); }
}

test('fitness API: needs a session', async () => {
  await withServer(async ({ call }) => {
    assert.equal((await call('GET', '/api/fitness')).status, 401);
    assert.equal((await call('PUT', '/api/fitness', BEGINNER)).status, 401);
  });
});

test('fitness API: checked on the server, saved, replaced, and private to its owner', async () => {
  await withServer(async ({ call, signUp }) => {
    const ana = await signUp('ana');
    const bor = await signUp('bor');
    assert.deepEqual((await call('GET', '/api/fitness', undefined, ana)).body, { ok: true, fitness: null });

    const bad = await call('PUT', '/api/fitness', { ...BEGINNER, maxGainM: 750 }, ana);
    assert.equal(bad.status, 400);
    assert.deepEqual([bad.body.error, bad.body.field], ['invalid_fitness', 'maxGainM']);

    assert.equal((await call('PUT', '/api/fitness', BEGINNER, ana)).status, 200);
    const saved = await call('PUT', '/api/fitness', { ...BEGINNER, maxGainM: '1000' }, ana);
    assert.equal(saved.body.fitness.maxGainM, 1000, 'the second save replaces the first');

    const back = (await call('GET', '/api/fitness', undefined, ana)).body.fitness;
    assert.deepEqual({ ...back, updatedAt: undefined }, { ...BEGINNER, maxGainM: 1000, updatedAt: undefined });
    assert.match(back.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal((await call('GET', '/api/fitness', undefined, bor)).body.fitness, null, 'bor sees nothing of ana');
  });
});

test('fitness profiles survive a restart; a store file from last week still loads', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kekec-fit-'));
  const file = path.join(dir, 'db.json');
  try {
    await withServer(async ({ call, signUp }) => {
      await call('PUT', '/api/fitness', STRONG, await signUp('ana'));
    }, file);
    assert.equal(openStore(file).getFitness(1).max_hours, 10);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).fitness.length, 1);

    const old = path.join(dir, 'old.json');
    fs.writeFileSync(old, JSON.stringify({ nextUserId: 2, users: [], sessions: [], favourites: [], nextHikeId: 1, hikes: [] }));
    assert.equal(openStore(old).getFitness(1), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const sqlite = await import('node:sqlite').catch(() => null);

test('fitness_profile in SQL: one row per user, the CHECKs match the form', { skip: !sqlite && 'node:sqlite needs Node 22.5+' }, () => {
  const users = {
    users: [{ id: 1, email: 'ana@example.com', username: 'ana', password_hash: 'x', preferred_lang: 'sl', created_at: '2026-11-26T10:00:00.000Z' }],
    fitness: [{ user_id: 1, frequency: 'mesecno', max_gain_m: 1000, max_hours: 5, experience: 'zahtevna', updated_at: '2026-11-26T10:01:00.000Z' }]
  };
  const { tables } = toRows(RAW, DICTS, users);
  assert.equal(tables.fitness_profile.length, 1);
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec(toSql(fs.readFileSync(new URL('db/schema.sql', ROOT), 'utf8'), tables));
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.prepare('SELECT max_gain_m FROM fitness_profile WHERE user_id = 1').get().max_gain_m, 1000);
  assert.throws(() => db.exec("INSERT INTO fitness_profile VALUES (1, 'redko', 500, 3, 'lahka', 'x')"), /UNIQUE|PRIMARY KEY/);
  assert.throws(() => db.exec("INSERT INTO fitness_profile VALUES (2, 'redko', 500, 3, 'lahka', 'x')"), /FOREIGN KEY/);
  db.exec("INSERT INTO user_account VALUES (2, 'b@example.com', 'bor', 'x', 'sl', 'x')");
  assert.throws(() => db.exec("INSERT INTO fitness_profile VALUES (2, 'redko', 750, 3, 'lahka', 'x')"), /CHECK/);
  // The CHECK lists and the form's lists are the same lists.
  const schema = fs.readFileSync(new URL('db/schema.sql', ROOT), 'utf8');
  for (const v of [...FREQUENCIES, ...EXPERIENCE]) assert.ok(schema.includes(`'${v}'`), v);
  assert.ok(schema.includes(`max_gain_m IN (${MAX_GAIN_OPTIONS.join(', ')})`));
  assert.ok(schema.includes(`max_hours IN (${MAX_HOURS_OPTIONS.join(', ')})`));
  db.close();
});

// --------------------------------------------------------------------------
// Pages
// --------------------------------------------------------------------------

test('browser modules: no node: imports, and they only import each other', () => {
  for (const f of BROWSER_LIB) {
    const src = fs.readFileSync(new URL(`src/lib/${f}`, ROOT), 'utf8');
    assert.ok(!/from\s+['"]node:/.test(src), `${f} imports a node: module`);
    for (const [, spec] of src.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      assert.ok(spec.startsWith('./') && BROWSER_LIB.includes(spec.slice(2)), `${f} imports ${spec}`);
    }
  }
});

for (const lang of ['sl', 'en']) {
  test(`${lang}: the planner page carries every route and every string its script asks for`, () => {
    const i18n = i18nFor(lang);
    const html = planPage({ i18n, site: SITE, dict: DICTS.sl });
    assert.ok(!html.includes('[['), 'no missing i18n keys');
    assert.match(html, /<div class="plan" data-plan hidden>/, 'hidden until the script runs');
    const data = JSON.parse(html.match(/<script type="application\/json" id="plan-data">(.*?)<\/script>/s)[1]);
    assert.equal(data.routes.length, RAW.routes.length);

    // Every literal t('...') key in plan.js, and every key it builds from an enum.
    const script = fs.readFileSync(new URL('src/assets/plan.js', ROOT), 'utf8');
    const keys = new Set([...script.matchAll(/\bt\('([a-z][\w.-]*)'/g)].map(m => m[1]));
    const each = (prefix, values) => values.forEach(v => keys.add(`${prefix}${v}`));
    each('verdict.', ['primerna', 'izziv', 'prezahtevna']);
    each('reason.', ['gain', 'time', 'grade.izziv', 'grade.prezahtevna', 'ferrata', 'approach_ok', 'near_limit', 'none']);
    each('weather.kind.', ['clear', 'partly', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'storm', 'unknown']);
    each('weather.level.', ['good', 'caution', 'bad']);
    each('weather.w.', ['storm', 'storm_risk', 'rain', 'rain.bad', 'snow', 'wind', 'wind.bad', 'frost', 'freezing_level', 'fog', 'heat']);
    each('time.verdict.', ['ok', 'tight', 'late', 'dark']);
    each('food.', Object.keys(FOODS));
    each('crowd.level.', ['low', 'medium', 'high']);
    each('crowd.reason.', ['weekend', 'holiday', 'bridge', 'school', 'peak_season']);
    each('crowd.weather.', ['good', 'caution']);
    each('difficulty.', ['lahka', 'zahtevna', 'zelo-zahtevna', 'brezpotje']);
    each('status.', ['primerna', 'izziv', 'prezahtevna', 'season']);
    each('status.time.', ['tight', 'late', 'dark']);
    each('status.weather.', ['caution', 'bad']);
    each('done.why.', ['tooHard', 'weather', 'late', 'dark']);
    for (const k of keys) assert.ok(k in data.labels, `${lang}: plan.js needs "${k}"`);
    for (const k of keys) assert.ok(k in DICTS[lang], `${lang}: i18n/${lang}.json lacks "${k}"`);
  });
}

test('the fitness questions offer exactly the answers the server accepts', () => {
  const html = planPage({ i18n: i18nFor('sl'), site: SITE, dict: DICTS.sl });
  const options = (name) => [...html.matchAll(new RegExp(`<input type="radio" name="${name}" value="([^"]+)"`, 'g'))]
    .map(m => m[1]);
  assert.deepEqual(options('frequency'), FREQUENCIES);
  assert.deepEqual(options('maxGainM'), MAX_GAIN_OPTIONS.map(String));
  assert.deepEqual(options('maxHours'), MAX_HOURS_OPTIONS.map(String));
  assert.deepEqual(options('experience'), EXPERIENCE);
});

test('every route page links to the planner with that route chosen', () => {
  const i18n = i18nFor('sl');
  const r = SITE.routes.find(x => x.id === 'triglav-cez-krmo');
  assert.ok(core.routePage({ i18n, site: SITE, route: r }).includes(`href="${urlPlan(r.id, 'sl')}"`));
  assert.equal(urlPlan('triglav-cez-krmo', 'en'), '/en/plan/?route=triglav-cez-krmo');
});

test('the language switcher maps nacrtuj <-> plan and za-zacetnike <-> beginners', () => {
  assert.equal(alternate('/sl/nacrtuj/', 'sl', 'en'), '/en/plan/');
  assert.equal(alternate('/en/beginners/', 'en', 'sl'), '/sl/za-zacetnike/');
  assert.equal(urlPage('plan', 'sl'), '/sl/nacrtuj/');
});

for (const lang of ['sl', 'en']) {
  test(`${lang}: the beginners guide renders every section, the tip and three easy routes`, () => {
    const i18n = i18nFor(lang);
    const html = beginnersPage({ i18n, site: SITE });
    for (const s of CONTENT.guide.sections) assert.ok(html.includes(`id="${s.id}"`), s.id);
    assert.match(html, /data-tip/);
    assert.equal((html.match(/class="route-card"/g) ?? []).length, 3);
    assert.match(html, /<aside class="sos" id="sos">[\s\S]*href="tel:112"/, 'the emergency number comes first');
    assert.ok(html.indexOf('id="sos"') < html.indexOf('class="guide-section"'));
    assert.ok(!i18n.hadFallback(), `${lang}: nothing fell back to Slovenian`);
  });
}

test('the home page shows the tip of the day, the beginners guide and a way back to the plan', () => {
  const html = core.homePage({ i18n: i18nFor('sl'), site: SITE });
  assert.match(html, /data-tip/);
  assert.ok(html.includes(`href="${urlPage('plan', 'sl')}" data-resume`));
  assert.ok(html.includes(`href="${urlPage('beginners', 'sl')}"`));
});

test('the planner: date beside the route, a status line per step, one reminder button', () => {
  const html = planPage({ i18n: i18nFor('sl'), site: SITE, dict: DICTS.sl });
  const head = html.slice(0, html.indexOf('<nav class="steps"'));
  assert.ok(head.includes('id="p-route"') && head.includes('id="p-date"'), 'route and day come before the steps');
  assert.equal((html.match(/data-step-status/g) ?? []).length, STEPS.length);
  assert.equal((html.match(/data-reminder>/g) ?? []).length, 1, 'the reminder is offered once, on the last card');
  // The chosen option has to say which mountain it is on.
  assert.match(html, /<option value="triglav-cez-krmo">Triglav · Čez Krmo · zelo zahtevna pot<\/option>/);
  assert.ok(!html.includes('<optgroup'), 'one flat list');
  // Water and food are items in the packing list; the separate panel is gone.
  assert.ok(!/<section class="panel" data-box="food">/.test(html));
  assert.match(html, /<details class="adjust" data-box="food">/);
});

test('route pages fold the data source into "Več o poti" and say what the main button does', () => {
  const i18n = i18nFor('sl');
  const r = SITE.routes.find(x => x.id === 'triglav-cez-krmo');
  const html = core.routePage({ i18n, site: SITE, route: r });
  const more = html.slice(html.indexOf('<details class="panel more">'), html.indexOf('</details>'));
  assert.ok(more.includes(DICTS.sl['label.verified']), 'source is inside the fold');
  assert.ok(!html.includes('class="provenance"'));
  assert.ok(!html.includes('/ This difficulty grade'), 'no half-English notice on a Slovenian page');
  assert.ok(html.includes(DICTS.sl['plan.thisRoute']));
});

// --------------------------------------------------------------------------
// The planner in three steps, and the packing list of the third.
// --------------------------------------------------------------------------

test('the planner is three steps, in the order the answers depend on each other', () => {
  // The day comes before the gear: water needs the temperature, the headlamp the start.
  assert.deepEqual(STEPS, ['ready', 'day', 'pack']);
  const html = planPage({ i18n: i18nFor('sl'), site: SITE, dict: DICTS.sl });
  const sections = [...html.matchAll(/<section class="step" data-step="(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(sections, STEPS);
  const goto = [...html.matchAll(/data-goto="(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(goto, STEPS);
  assert.match(html, /<section class="step" data-step="ready"[^>]*>/);
  assert.doesNotMatch(html.match(/<section class="step" data-step="ready"[^>]*>/)[0], /hidden/);
  assert.equal(urlPlan('triglav-cez-krmo', 'sl', 'pack'), '/sl/nacrtuj/?route=triglav-cez-krmo&step=pack');
});

test('step 1 reads top to bottom: the questions, then the answer, then the way on', () => {
  const html = planPage({ i18n: i18nFor('sl'), site: SITE, dict: DICTS.sl });
  const ready = html.slice(html.indexOf('<section class="step" data-step="ready"'), html.indexOf('<section class="step" data-step="day"'));
  const at = (needle) => { const i = ready.indexOf(needle); assert.ok(i !== -1, needle); return i; };
  // Before a route is chosen the questions stand alone and suggest routes, so the page
  // opens on "Ne veš, kam?" rather than "Ali si pripravljen na to pot?" about no route.
  assert.ok(ready.includes(`>${DICTS.sl['ready.headingNoRoute']}</h2>`));
  assert.ok(at('data-fitness-form') < at('data-verdict'), 'the verdict comes after the questions');
  assert.ok(at('data-verdict') < at('data-suggest') && at('data-suggest') < at('data-next="day"'));
  assert.ok(!html.includes('data-need-route'), 'no step can be opened without a route, so no "choose a route" notices');
});

test('step 2: the latest start sits under the start field, and the route-free notices are gone', () => {
  const html = planPage({ i18n: i18nFor('en'), site: SITE, dict: DICTS.en });
  assert.match(html, /<input id="p-start" type="time" step="900" aria-describedby="p-start-hint">\s*<p class="muted small" id="p-start-hint" data-start-hint><\/p>/);
  for (const gone of ['plan.fitnessLead', 'plan.needProfile', 'plan.needRoute', 'ready.noRoute', 'time.lapse', 'done.fixIt']) {
    assert.ok(!(gone in DICTS.sl) && !(gone in DICTS.en), `${gone} is no longer shown anywhere`);
  }
});

test('the last card lists every reason the plan does not work, and only real ones', () => {
  const smarna = route('smarna-gora-iz-tacna');
  const krma = route('triglav-cez-krmo');
  const day = (r, start) => dayPlan(r, { date: '2026-07-18', startMin: start == null ? null : parseClock(start) });
  const plan = day(smarna);
  assert.equal(plan.verdict, 'ok');
  assert.deepEqual(planProblems({ plan }), [], 'no profile and no forecast yet: nothing to object to');
  assert.deepEqual(planProblems({ rating: rateRoute(smarna, BEGINNER), weather: { level: 'caution' }, plan }), [],
    'a careful forecast is a warning, not a reason to stay at home');
  assert.deepEqual(planProblems({ rating: rateRoute(krma, { ...STRONG, experience: 'zahtevna', frequency: 'mesecno' }), plan: day(krma) }), [],
    'a challenge is not a problem either');

  const tight = day(smarna, clock(plan.backBy - plan.roundTripMin - 30));
  assert.equal(tight.verdict, 'tight');
  assert.deepEqual(planProblems({ plan: tight }), []);
  assert.deepEqual(planProblems({ plan: day(smarna, clock(plan.backBy - plan.roundTripMin + 15)) }), ['late']);

  // Too hard, bad weather and back in the dark, in step order.
  assert.deepEqual(planProblems({ rating: rateRoute(krma, BEGINNER), weather: { level: 'bad' }, plan: day(krma, '15:00') }),
    ['tooHard', 'weather', 'dark']);
});

const packKeys = (list) => list.map(x => x.key);

test('packing: a via ferrata gets helmet, harness, set and gloves first', () => {
  const krma = SITE.routes.find(r => r.id === 'triglav-cez-krmo');
  const { route, base } = packingList(planRoute(krma, i18nFor('sl')), { month: 8 });
  for (const k of ['celada', 'samovarovalni-komplet', 'plezalni-pas', 'rokavice']) {
    assert.ok(packKeys(route).includes(k), `${k} missing from ${packKeys(route)}`);
  }
  assert.ok(!packKeys(route).includes('pohodni-cevlji'), 'shoes are base gear, not route gear');
  assert.ok(packKeys(base).includes('pohodni-cevlji'));
});

test('packing: an easy hill needs only the base list; cap and sun cream from May to September', () => {
  const easy = SITE.routes.find(r => r.difficulty === 'lahka');
  const route = planRoute(easy, i18nFor('sl'));
  const winter = packingList(route, { month: 1 });
  assert.deepEqual(winter.route, []);
  assert.deepEqual(packKeys(winter.base), BASE_GEAR);
  const summer = packingList(route, { month: 7 });
  assert.ok(packKeys(summer.base).includes('pokrivalo') && packKeys(summer.base).includes('soncna-krema'));
  assert.ok(!packKeys(winter.base).includes('soncna-krema'));
});

test('packing: the headlamp says why when the day starts or ends in the dark', () => {
  const route = { gear: ['pohodni-cevlji'], viaFerrata: false };
  const lamp = (plan) => packingList(route, { month: 6, plan }).base.find(x => x.key === 'celna-svetilka');
  assert.equal(lamp(null).why, null);
  assert.equal(lamp({ beforeSunrise: false, verdict: 'ok' }).why, null);
  assert.equal(lamp({ beforeSunrise: true, verdict: 'ok' }).why, 'dark');
  assert.equal(lamp({ beforeSunrise: false, verdict: 'tight' }).why, 'dark');
});

test('packing: navigation replaces the map, and nothing appears twice', () => {
  const { route, base } = packingList({ gear: ['pohodni-cevlji', 'navigacija', 'celada'] }, { month: 7 });
  assert.ok(packKeys(route).includes('navigacija'));
  assert.ok(!packKeys(base).includes('zemljevid'));
  const all = [...packKeys(route), ...packKeys(base)];
  assert.equal(new Set(all).size, all.length);
});

test('packing: every item has a label in both languages', () => {
  for (const r of SITE.routes) {
    for (const month of [1, 7]) {
      const { route, base } = packingList(planRoute(r, i18nFor('sl')), { month, plan: { beforeSunrise: true, verdict: 'ok' } });
      for (const x of [...route, ...base]) {
        for (const lang of ['sl', 'en']) assert.ok(`gear.${x.key}` in DICTS[lang], `${lang} gear.${x.key}`);
        if (x.why) for (const lang of ['sl', 'en']) assert.ok(`pack.why.${x.why}` in DICTS[lang]);
      }
    }
  }
});

test('icons: every name used by the pages and the planner exists', () => {
  const used = new Set();
  for (const f of ['src/render/layout.js', 'src/render/pages-core.js', 'src/render/pages-plan.js',
                   'src/render/components.js', 'src/render/pages-account.js', 'src/assets/plan.js']) {
    const src = fs.readFileSync(new URL(f, ROOT), 'utf8');
    for (const m of src.matchAll(/(?:icon|svg)\('([a-z]+)'\)/g)) used.add(m[1]);
    for (const m of src.matchAll(/icon: '([a-z]+)'/g)) used.add(m[1]);
  }
  for (const k of ['clear', 'partly', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'storm', 'unknown']) used.add(k);
  for (const name of used) assert.ok(ICONS.includes(name), `no icon "${name}"`);
  assert.equal(icon('no-such-icon'), '');
  assert.match(icon('home'), /^<svg class="icon"[^>]*aria-hidden="true"/);
});

test('the tip box shows the tip of its day and carries all tips for the script', () => {
  const html = tipBox(i18nFor('en'), CONTENT.tips, '2026-11-26');
  const tips = JSON.parse(html.match(/id="tips-data">(.*?)<\/script>/s)[1]);
  assert.equal(tips.length, CONTENT.tips.length);
  assert.ok(html.includes(`<p data-tip-text>${tips[tipIndex('2026-11-26', tips.length)].replace(/'/g, '&#39;')}</p>`));
});

test('content: the shipped tips and guide validate; a tip without Slovenian text fails the build', () => {
  const ok = new Report();
  validateContent(CONTENT, ok);
  assert.equal(ok.failed, false, [...ok.errors.keys()].join('\n'));

  const bad = new Report();
  validateContent({ ...CONTENT, tips: [...CONTENT.tips, { id: 'brez-sl', text: { en: 'English only' } }] }, bad);
  assert.ok([...bad.errors.keys()].some(e => e.includes('brez-sl')));

  const dup = new Report();
  validateContent({ ...CONTENT, tips: [...CONTENT.tips, CONTENT.tips[0]] }, dup);
  assert.ok(dup.failed);
});
