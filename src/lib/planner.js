// Time plan for one route on one day: when to leave, when to turn round, when you are
// back, and whether that is before sunset. Browser-safe (copied to dist/assets/lib/).
//
// The rules come from the technical plan (DESIGN.md §4.2):
//   1. storm rule  -- in summer, be off exposed ground by ~14:00
//   2. daylight    -- be back at the trailhead 30 minutes before sunset
//   3. lapse rate  -- -0.65 °C per 100 m between trailhead and summit
// Daylight now uses the real sunset of the chosen day at the trailhead (sun.js) instead
// of a month table, so the same numbers can drive the "back before sunset" reminder.

import { sunTimes } from './sun.js';
import { monthOf } from './calendar.js';

/** Target time to be off the exposed section (§4.2, "off by ~14:00"). */
export const STORM_DEADLINE_MIN = 14 * 60;

/** Break allowance as a fraction of walking time: 7.5 min per hour (§4.2 worked example). */
export const BREAK_FRACTION = 0.125;

/** -0.65 °C per 100 m. */
export const LAPSE_RATE_PER_100M = 0.65;

/** Back at the car this long before sunset: margin for a valley horizon and a slow last hour. */
export const SUNSET_MARGIN_MIN = 30;

/** A plan with less spare daylight than this is "tight". */
export const TIGHT_MIN = 60;

/** Default start when nothing earlier is needed. */
export const DEFAULT_START_MIN = 7 * 60;

/** Starting with a headlamp is normal on long routes, but not more than an hour before sunrise. */
export const HEADLAMP_MIN = 60;

/** Minutes from midnight -> "06:30". */
export function clock(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** "06:30" -> 390; anything else -> null. */
export function parseClock(s) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(s ?? '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Minutes -> "6 h 40" / "45 min". Slovenian and English share this format. */
export function duration(min) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`;
}

export const breaksFor = (walkMin) => Math.round((walkMin * BREAK_FRACTION) / 5) * 5;

/** The storm rule is about summer convection over exposed ground; on a low hill it is noise. */
export function stormRelevant(route, month) {
  const convective = month >= 5 && month <= 9;
  const exposed = route.difficulty !== 'lahka' || (route.elevation ?? 0) >= 1500;
  return convective && exposed;
}

/** Summit minus trailhead temperature difference, by the lapse rate. */
export const lapseDelta = (route) =>
  Math.round(((route.elevation - route.trailhead.elevation) / 100) * LAPSE_RATE_PER_100M * 10) / 10;

/**
 * @param {object} route  { difficulty, elevation, seasonMonths, timeUpMin, timeDownMin,
 *                          trailhead: { coords: [lat, lon], elevation } }
 * @param {object} opts
 * @param {string} opts.date       "YYYY-MM-DD"
 * @param {number} [opts.upMin]    walking time up for this person (default: guidebook)
 * @param {number} [opts.downMin]  walking time down for this person
 * @param {number|null} [opts.startMin]  planned start; null picks one
 */
export function dayPlan(route, { date, upMin = route.timeUpMin, downMin = route.timeDownMin, startMin = null }) {
  const [lat, lon] = route.trailhead.coords;
  const sun = sunTimes(date, lat, lon);
  const month = monthOf(date);

  const breaksUp = breaksFor(upMin);
  const breaksDown = breaksFor(downMin);
  const ascentMin = upMin + breaksUp;
  const descentMin = downMin + breaksDown;
  const roundTripMin = ascentMin + descentMin;

  const backBy = sun.sunset - SUNSET_MARGIN_MIN;
  const storm = stormRelevant(route, month);
  const stormStartBy = STORM_DEADLINE_MIN - ascentMin;
  const daylightStartBy = backBy - roundTripMin;
  const startBy = storm ? Math.min(stormStartBy, daylightStartBy) : daylightStartBy;

  // Suggested start: 07:00, or first light when the sun rises later (no headlamp unless
  // a rule needs it), earlier when the storm or daylight rule asks for it -- rounded to a
  // quarter hour, and never more than an hour before sunrise. When even that is too late
  // the verdict says so: the honest answer is "not in one day", not a 01:30 alarm.
  const earliest = Math.ceil((sun.sunrise - HEADLAMP_MIN) / 15) * 15;
  const comfortable = Math.max(DEFAULT_START_MIN, Math.ceil(sun.sunrise / 15) * 15);
  const suggested = Math.max(earliest, Math.floor(Math.min(comfortable, startBy) / 15) * 15);
  const start = startMin ?? suggested;

  const summitAt = start + ascentMin;
  const returnAt = start + roundTripMin;
  const turnBy = backBy - descentMin;       // latest time to leave the summit
  const spareMin = backBy - returnAt;

  let verdict;
  if (returnAt > sun.sunset) verdict = 'dark';
  else if (spareMin < 0) verdict = 'late';
  else if (spareMin < TIGHT_MIN) verdict = 'tight';
  else verdict = 'ok';

  return {
    date,
    sunrise: sun.sunrise,
    sunset: sun.sunset,
    dusk: sun.dusk,
    backBy,
    breaksUp,
    breaksDown,
    roundTripMin,
    fitsInDay: roundTripMin <= backBy - earliest,
    stormRelevant: storm,
    stormStartBy,
    startBy,
    suggestedStart: suggested,
    start,
    beforeSunrise: start < sun.sunrise,
    summitAt,
    turnBy,
    returnAt,
    spareMin,
    stormLate: storm && start > stormStartBy,
    inSeason: route.seasonMonths.includes(month),
    verdict,
    deltaC: lapseDelta(route)
  };
}

/**
 * What keeps a plan from working out, in step order: a route rated too hard for you,
 * weather not fit for the hike, a return after the daylight margin. Empty when it holds.
 * The planner's last card lists these instead of wishing a good hike. A challenge, a
 * "careful" forecast or a tight day are warnings, not reasons to stay at home.
 *
 * @param {object} p  { rating: rateRoute() or null, weather: assess() or null, plan: dayPlan() }
 * @returns {Array<'tooHard'|'weather'|'late'|'dark'>}
 */
export function planProblems({ rating = null, weather = null, plan }) {
  const out = [];
  if (rating?.verdict === 'prezahtevna') out.push('tooHard');
  if (weather?.level === 'bad') out.push('weather');
  if (plan.verdict === 'late' || plan.verdict === 'dark') out.push(plan.verdict);
  return out;
}

// --- the reminder ----------------------------------------------------------------------
// An iCalendar file with two alarms: one when it is time to turn round, one before the
// planned return. Phones and calendar apps import it without an account or a server.

const icsDate = (iso, min) => `${iso.replace(/-/g, '')}T${clock(min).replace(':', '')}00`;
const icsText = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');

/**
 * @param {object} p  { date, turnBy, backBy, title, description, uid, now: Date }
 *                    turnBy/backBy in local minutes; title and description already worded
 * @returns {string}  text/calendar, CRLF line ends as RFC 5545 asks
 */
export function reminderIcs({ date, turnBy, backBy, title, description, uid, now = new Date() }) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  // Floating local times (no Z, no TZID): the phone shows them in its own zone, which for
  // a hike in Slovenia is the zone the hiker is in.
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kekec//Planinski vodnik//SL',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${icsDate(date, turnBy)}`,
    `DTEND:${icsDate(date, backBy)}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(description)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(title)}`,
    'TRIGGER:-PT15M',
    'END:VALARM',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(title)}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    ''
  ].join('\r\n');
}
