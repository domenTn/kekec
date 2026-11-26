// Weather for the chosen day at the trailhead and on the summit, from Open-Meteo
// (https://open-meteo.com, free, no key, CC BY 4.0). Browser-safe: the page fetches the
// forecast itself, so it also works on a static host, and the request carries only the
// two coordinate pairs of the route -- nothing about the user.
//
// This module builds the request and turns the answer into a summary plus warnings as
// codes; the page words them. Thresholds are named so the page and the tests agree.

import { daysBetween } from './calendar.js';

export const API = 'https://api.open-meteo.com/v1/forecast';
export const FORECAST_DAYS = 16;   // Open-Meteo's limit

const HOURLY = ['temperature_2m', 'precipitation_probability', 'precipitation', 'weather_code',
                'wind_gusts_10m', 'cape', 'freezing_level_height'];
const DAILY = ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_sum',
               'precipitation_probability_max', 'wind_gusts_10m_max'];

/** Hours that matter for a day hike, local time. */
export const DAY_HOURS = { from: 6, to: 20 };

export const LIMITS = {
  stormCapeJkg: 800,        // convective energy that makes afternoon storms likely ...
  stormProbPct: 40,         // ... together with this chance of rain
  rainMm: 2,                // a wet day
  heavyRainMm: 15,          // a day to stay down
  rainProbPct: 70,
  gustCautionKmh: 50,       // unpleasant on a ridge
  gustDangerKmh: 70,        // hard to stand on exposed ground
  heatC: 28                 // at the trailhead: more water, start early
};

/** Is there a forecast for that day yet? 0 = today. */
export function forecastAvailable(date, today) {
  const d = daysBetween(today, date);
  return d >= 0 && d < FORECAST_DAYS;
}

/**
 * One request for both places and the whole forecast range: the chosen day's details
 * and the daily outlook the crowd estimate uses both come out of it.
 * @param {{ lat: number, lon: number, elevation: number }[]} points  trailhead, summit
 */
export function forecastUrl(points) {
  const p = new URLSearchParams({
    latitude: points.map(x => x.lat).join(','),
    longitude: points.map(x => x.lon).join(','),
    elevation: points.map(x => x.elevation).join(','),
    hourly: HOURLY.join(','),
    daily: DAILY.join(','),
    timezone: 'Europe/Ljubljana',
    forecast_days: String(FORECAST_DAYS)
  });
  return `${API}?${p}`;
}

/** WMO weather code -> a word key for the page. */
export function weatherKind(code) {
  if (code == null) return 'unknown';
  if (code <= 1) return 'clear';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'unknown';
}

const max = (xs) => xs.reduce((a, b) => (b != null && (a == null || b > a) ? b : a), null);
const min = (xs) => xs.reduce((a, b) => (b != null && (a == null || b < a) ? b : a), null);
const avg = (xs) => {
  const v = xs.filter(x => x != null);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
};

/** One location's numbers for one day; null when the day is not in the answer. */
export function daySummary(loc, date) {
  const i = loc?.daily?.time?.indexOf(date) ?? -1;
  if (i < 0) return null;
  const d = loc.daily;
  const h = loc.hourly;
  const hours = h.time
    .map((t, k) => ({ t, k, hour: Number(t.slice(11, 13)) }))
    .filter(x => x.t.startsWith(date) && x.hour >= DAY_HOURS.from && x.hour <= DAY_HOURS.to);
  const col = (name) => hours.map(x => h[name]?.[x.k] ?? null);
  const stormHour = hours.find(x => h.weather_code[x.k] >= 95);
  return {
    code: d.weather_code[i],
    kind: weatherKind(d.weather_code[i]),
    tMax: d.temperature_2m_max[i],
    tMin: d.temperature_2m_min[i],
    precipMm: d.precipitation_sum[i],
    precipProb: d.precipitation_probability_max[i],
    gustKmh: d.wind_gusts_10m_max[i],
    capeMax: max(col('cape')),
    precipProbDay: max(col('precipitation_probability')),
    freezingLevelMin: min(col('freezing_level_height')),
    stormFrom: stormHour ? stormHour.hour : null,
    tempDay: avg(col('temperature_2m'))
  };
}

/**
 * @param {object[]} answer   Open-Meteo's array answer: [trailhead, summit]
 * @param {string} date
 * @param {number} summitElevation
 * @returns {{ trailhead, summit, level: 'good'|'caution'|'bad', warnings: object[], hikeTempC }|null}
 */
export function assess(answer, date, summitElevation) {
  const [base, top] = (Array.isArray(answer) ? answer : [answer]).map(loc => daySummary(loc, date));
  if (!base || !top) return null;

  const warnings = [];
  const warn = (code, level, extra = {}) => warnings.push({ code, level, ...extra });

  const stormFrom = top.stormFrom ?? base.stormFrom;
  if (stormFrom != null) warn('storm', 'bad', { from: stormFrom });
  else if ((top.capeMax ?? 0) >= LIMITS.stormCapeJkg && (top.precipProbDay ?? 0) >= LIMITS.stormProbPct) {
    warn('storm_risk', 'caution');
  }

  const rain = Math.max(base.precipMm ?? 0, top.precipMm ?? 0);
  if (top.kind === 'snow' || base.kind === 'snow') warn('snow', rain >= LIMITS.heavyRainMm ? 'bad' : 'caution');
  else if (rain >= LIMITS.heavyRainMm) warn('rain', 'bad', { mm: rain });
  else if (rain >= LIMITS.rainMm || (top.precipProb ?? 0) >= LIMITS.rainProbPct) warn('rain', 'caution', { mm: rain });

  if ((top.gustKmh ?? 0) >= LIMITS.gustDangerKmh) warn('wind', 'bad', { kmh: top.gustKmh });
  else if ((top.gustKmh ?? 0) >= LIMITS.gustCautionKmh) warn('wind', 'caution', { kmh: top.gustKmh });

  if (top.tMin != null && top.tMin <= 0) warn('frost', 'caution', { c: top.tMin });
  else if (top.freezingLevelMin != null && top.freezingLevelMin < summitElevation) {
    warn('freezing_level', 'caution', { m: top.freezingLevelMin });
  }
  if (top.kind === 'fog') warn('fog', 'caution');
  if ((base.tMax ?? 0) >= LIMITS.heatC) warn('heat', 'caution', { c: base.tMax });

  const level = warnings.some(w => w.level === 'bad') ? 'bad'
              : warnings.some(w => w.level === 'caution') ? 'caution' : 'good';

  // Mean of the daytime temperatures at both ends: what the water estimate uses.
  const ends = [base.tempDay, top.tempDay].filter(x => x != null);
  const hikeTempC = ends.length ? Math.round(ends.reduce((a, b) => a + b, 0) / ends.length) : null;

  return { trailhead: base, summit: top, level, warnings, hikeTempC };
}

/** Daily outlook for the crowd estimate: date -> 'good' | 'caution' | 'bad'. */
export function outlook(answer, summitElevation) {
  const days = (Array.isArray(answer) ? answer[0] : answer)?.daily?.time ?? [];
  return Object.fromEntries(days.map(d => [d, assess(answer, d, summitElevation)?.level ?? null]));
}
