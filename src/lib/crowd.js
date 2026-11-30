// "When is it quieter?" -- an estimate from the calendar, not a measurement. The guide
// has no visitor counts (live occupancy is listed as a future feature), so the score
// uses what reliably fills Slovenian trails: weekends, work-free days, bridge days,
// school holidays and, on the high Alpine summits, July and August.
// Browser-safe (copied to dist/assets/lib/).

import { addDays, weekday, isHoliday, isSchoolHoliday, isBridgeDay, monthOf } from './calendar.js';

export const LEVELS = ['low', 'medium', 'high'];

/** Summits this high are where the summer crowds go. */
export const ALPINE_M = 2000;

/**
 * @param {string} date
 * @param {{ elevation: number }} route
 * @returns {{ level: 'low'|'medium'|'high', score: number, reasons: string[] }}
 */
export function crowdLevel(date, route) {
  const reasons = [];
  let score = 0;
  const wd = weekday(date);

  if (isHoliday(date)) { score += 2; reasons.push('holiday'); }
  else if (wd === 0 || wd === 6) { score += 2; reasons.push('weekend'); }
  else if (isBridgeDay(date)) { score += 1; reasons.push('bridge'); }

  if (isSchoolHoliday(date)) { score += 1; reasons.push('school'); }

  const month = monthOf(date);
  if (route.elevation >= ALPINE_M && (month === 7 || month === 8)) { score += 1; reasons.push('peak_season'); }

  const level = score >= 3 ? 'high' : score >= 2 ? 'medium' : 'low';
  return { level, score, reasons };
}

const WEATHER_ORDER = { good: 0, caution: 1, null: 2 };

/**
 * Quieter days in the next `days` days, inside the route's season and without a bad
 * forecast, quietest first, then better weather, then sooner.
 * @param {string} from   first day to consider (usually today)
 * @param {object} route  { elevation, seasonMonths }
 * @param {object} [opts] { days = 14, outlook: { [date]: 'good'|'caution'|'bad' }, limit = 3 }
 */
export function quieterDays(from, route, { days = 14, outlook = {}, limit = 3 } = {}) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    if (!route.seasonMonths.includes(monthOf(date))) continue;
    const weather = outlook[date] ?? null;
    if (weather === 'bad') continue;
    out.push({ date, weather, ...crowdLevel(date, route) });
  }
  return out
    .sort((a, b) => a.score - b.score ||
      WEATHER_ORDER[a.weather] - WEATHER_ORDER[b.weather] || a.date.localeCompare(b.date))
    .slice(0, limit);
}
