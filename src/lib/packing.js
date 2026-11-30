// What to pack for one route on one day: the gear the route itself needs first, then
// what every hike needs. Browser-safe (copied to dist/assets/lib/). Water and food are
// not in here -- they are amounts, and nutrition.js works those out.
//
// The base list follows the beginners guide (data/guide.json, "Kaj vzeti s seboj"):
// shoes, rucksack, wind jacket and a warm layer even in summer, first aid, headlamp,
// charged phone and a map; in summer also a cap and sun cream.

/** Every hike, in the order people pack. */
export const BASE_GEAR = ['pohodni-cevlji', 'nahrbtnik', 'vetrovka', 'topla-plast',
                          'prva-pomoc', 'celna-svetilka', 'telefon', 'zemljevid'];

/** Cap and sun cream from May to September, as the guide says. */
export const SUN_MONTHS = [5, 6, 7, 8, 9];
export const SUN_GEAR = ['pokrivalo', 'soncna-krema'];

/**
 * @param {object} route   { gear: [...gear keys], viaFerrata } -- route.gear is already the
 *                         union of the grade's, the common section's and the route's own
 * @param {object} opts
 * @param {number} opts.month         1-12, the month of the hike
 * @param {object} [opts.plan]        dayPlan() for that day, if known
 * @returns {{ route: {key, why}[], base: {key, why}[] }}
 *          `why` is null, or a code the page explains: 'dark' (start before sunrise or
 *          back close to sunset, so the headlamp is not just in case)
 */
export function packingList(route, { month, plan = null } = {}) {
  const forRoute = [];
  const base = [];
  const has = (key) => forRoute.some(x => x.key === key) || base.some(x => x.key === key);
  const add = (list, key, why = null) => { if (!has(key)) list.push({ key, why }); };

  for (const key of route.gear ?? []) if (!BASE_GEAR.includes(key)) add(forRoute, key);

  // A via ferrata set is worn on a harness, and the cables are hard on bare hands.
  const selfBelay = has('samovarovalni-komplet');
  if (selfBelay) add(forRoute, 'plezalni-pas');
  if (selfBelay || route.viaFerrata) add(forRoute, 'rokavice');

  const dark = Boolean(plan && (plan.beforeSunrise || plan.verdict !== 'ok'));
  for (const key of BASE_GEAR) {
    // "Navigacija (GPS ali zemljevid in kompas)" already covers the map.
    if (key === 'zemljevid' && has('navigacija')) continue;
    add(base, key, key === 'celna-svetilka' && dark ? 'dark' : null);
  }
  if (SUN_MONTHS.includes(month)) for (const key of SUN_GEAR) add(base, key);

  return { route: forRoute, base };
}
