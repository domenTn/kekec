// Kondicijski profil and the route rating that depends on it.
//
// The profile is four answers, all enum values, so the same object is valid in the
// browser (localStorage), on the server (fitness_profile table) and in the tests:
//
//   frequency   how often the person hikes            redko | mesecno | tedensko
//   maxGainM    climb they manage in a day, metres    500 | 1000 | 1500 | 2000
//   maxHours    walking hours in a day (up + down)    3 | 5 | 8 | 10
//   experience  hardest PZS grade they are used to    lahka | zahtevna | zelo-zahtevna
//
// rateRoute() answers "is this route for me?" with one of three verdicts and the
// reasons behind it as codes; the page words them in SI or EN. The rating never makes
// a route easier than its PZS grade says -- it can only add caution for this person.
//
// Browser-safe on purpose (no node: imports): the build copies this file to
// dist/assets/lib/, and the planner page imports the very same code the tests run.

import { rank } from './enums.js';

export const FREQUENCIES = ['redko', 'mesecno', 'tedensko'];
export const MAX_GAIN_OPTIONS = [500, 1000, 1500, 2000];
export const MAX_HOURS_OPTIONS = [3, 5, 8, 10];
export const EXPERIENCE = ['lahka', 'zahtevna', 'zelo-zahtevna'];

/**
 * Guidebook times are for an average, reasonably fit hiker. Someone who hikes a few
 * times a year is slower, someone who hikes every week a little faster.
 */
export const PACE = { redko: 1.2, mesecno: 1.0, tedensko: 0.9 };

/** Up to this share over the person's capacity is a challenge; beyond it, too much. */
export const CHALLENGE_MARGIN = 1.25;

/**
 * Checks a profile as sent by a form or read back from storage. Numbers may arrive as
 * strings ("1000") from form fields. Returns { profile } or { error, field }.
 */
export function parseFitness(body) {
  if (body === null || typeof body !== 'object') return { error: 'bad_request', field: null };
  const frequency = String(body.frequency ?? '');
  if (!FREQUENCIES.includes(frequency)) return { error: 'invalid_fitness', field: 'frequency' };
  const maxGainM = Number(body.maxGainM);
  if (!MAX_GAIN_OPTIONS.includes(maxGainM)) return { error: 'invalid_fitness', field: 'maxGainM' };
  const maxHours = Number(body.maxHours);
  if (!MAX_HOURS_OPTIONS.includes(maxHours)) return { error: 'invalid_fitness', field: 'maxHours' };
  const experience = String(body.experience ?? '');
  if (!EXPERIENCE.includes(experience)) return { error: 'invalid_fitness', field: 'experience' };
  return { profile: { frequency, maxGainM, maxHours, experience } };
}

/** Walking time for this person, rounded to 5 minutes. */
export function personalMinutes(min, profile) {
  return Math.round((min * (PACE[profile.frequency] ?? 1)) / 5) * 5;
}

const VERDICTS = ['primerna', 'izziv', 'prezahtevna'];
const worse = (a, b) => (VERDICTS.indexOf(a) >= VERDICTS.indexOf(b) ? a : b);

/**
 * @param {object} route   needs difficulty, approachDifficulty?, viaFerrata, gainM, timeUpMin, timeDownMin
 * @param {object} profile a parsed profile
 * @returns {{ verdict: 'primerna'|'izziv'|'prezahtevna', reasons: object[], upMin: number,
 *             downMin: number, totalMin: number, approachOk: boolean }}
 */
export function rateRoute(route, profile) {
  const reasons = [];
  let verdict = 'primerna';

  // --- physical load ------------------------------------------------------------------
  const upMin = personalMinutes(route.timeUpMin, profile);
  const downMin = personalMinutes(route.timeDownMin, profile);
  const totalMin = upMin + downMin;

  const gainRatio = route.gainM / profile.maxGainM;
  const timeRatio = totalMin / (profile.maxHours * 60);

  const load = (ratio) => (ratio <= 1 ? 'primerna' : ratio <= CHALLENGE_MARGIN ? 'izziv' : 'prezahtevna');

  if (gainRatio > 1) {
    reasons.push({ code: 'gain', level: load(gainRatio), routeValue: route.gainM, yourValue: profile.maxGainM });
    verdict = worse(verdict, load(gainRatio));
  }
  if (timeRatio > 1) {
    reasons.push({ code: 'time', level: load(timeRatio), routeValue: totalMin, yourValue: profile.maxHours * 60 });
    verdict = worse(verdict, load(timeRatio));
  }

  // --- technical grade ---------------------------------------------------------------
  // brezpotje sits on its own axis (unmarked ground, see enums.js); it needs someone used
  // to the hardest marked routes AND navigation, so it is treated as one step above them.
  const routeRank = rank(route.difficulty);
  const yourRank = rank(profile.experience);
  const gap = routeRank - yourRank;
  if (gap >= 1) {
    const level = gap === 1 && route.difficulty !== 'brezpotje' ? 'izziv' : 'prezahtevna';
    reasons.push({ code: 'grade', level, routeValue: route.difficulty, yourValue: profile.experience });
    verdict = worse(verdict, level);
  }
  if (route.viaFerrata && yourRank < rank('zelo-zahtevna')) {
    reasons.push({ code: 'ferrata', level: 'izziv' });
  }

  // On routes like Triglav čez Krmo the walk to the hut is lahka and only the final
  // section is hard. Say so: turning round at the hut is a real plan, not a failure.
  const approachOk = verdict !== 'primerna' && Boolean(route.approachDifficulty) &&
    rank(route.approachDifficulty) <= yourRank && route.approachDifficulty !== route.difficulty;
  if (approachOk) reasons.push({ code: 'approach_ok', level: 'primerna', routeValue: route.approachDifficulty });

  if (verdict === 'primerna' && gainRatio > 0.8) reasons.push({ code: 'near_limit', level: 'primerna' });

  return { verdict, reasons, upMin, downMin, totalMin, approachOk };
}

/**
 * Routes rated suitable for the profile, the ones that use most of the person's capacity
 * first (a real day out rather than a stroll). With `month`, only routes in season then.
 */
export function suggestRoutes(routes, profile, { limit = 5, month = null } = {}) {
  return routes
    .filter(route => month == null || route.seasonMonths.includes(month))
    .map(route => ({ route, rating: rateRoute(route, profile) }))
    .filter(x => x.rating.verdict === 'primerna')
    .sort((a, b) => b.route.gainM - a.route.gainM || a.route.id.localeCompare(b.route.id))
    .slice(0, limit);
}
