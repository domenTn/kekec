// Water and food for one day on one route. Browser-safe (copied to dist/assets/lib/).
//
// Deliberately simple models with every constant named, so the page can say what the
// number is based on and a reader can check it. They estimate; they do not prescribe.
//
// Energy, kcal = weight x ( 0.5 per km walked              net cost of walking
//                         + 1.0 per 100 m climbed          vertical work at ~22 % efficiency
//                         + 0.2 per 100 m descended        braking downhill
//                         + 1.0 per hour out )             resting metabolism (1 MET)
// Food to carry = half of that: breakfast and the body's own stores cover the rest.
//
// Water, L/h    = 0.4 at 10 °C, + 0.025 for each degree above, x a mild weight factor,
//                 + 0.1 on steep routes (more than 500 m climbed per hour)
// Water to carry is the longest stretch without a refill: an open hut on the route
// splits the day in three legs (to the hut, hut-summit-hut, back down).

import { LAPSE_RATE_PER_100M } from './planner.js';

export const DEFAULT_WEIGHT_KG = 75;
export const MIN_WEIGHT_KG = 30;
export const MAX_WEIGHT_KG = 200;

export const KCAL = { perKmPerKg: 0.5, per100mUpPerKg: 1.0, per100mDownPerKg: 0.2, perHourPerKg: 1.0 };
export const FOOD_SHARE = 0.5;

export const WATER = { baseLPerH: 0.4, baseTempC: 10, perDegreeLPerH: 0.025, steepBonusLPerH: 0.1,
                       steepMPerH: 500, minLPerH: 0.3, maxLPerH: 1.2 };

/** Example foods for turning kcal into something to pack. */
export const FOODS = { sandwich: 400, bar: 200, trailMix: 250 };   // 50 g nuts and dried fruit

/**
 * Mean daily maximum at ~300 m (Ljubljana basin), by month. For days beyond the
 * forecast: a typical value for the month, clearly labelled as such on the page.
 */
const TYPICAL_MAX_C = { 1: 3, 2: 6, 3: 11, 4: 16, 5: 21, 6: 25, 7: 27, 8: 27, 9: 22, 10: 16, 11: 9, 12: 4 };

/** Typical daytime temperature at an elevation in a month. */
export function typicalTemperature(month, elevationM) {
  return Math.round(TYPICAL_MAX_C[month] - ((elevationM - 300) / 100) * LAPSE_RATE_PER_100M);
}

export function parseWeight(s) {
  const n = Number(String(s ?? '').replace(',', '.'));
  return Number.isFinite(n) && n >= MIN_WEIGHT_KG && n <= MAX_WEIGHT_KG ? Math.round(n) : null;
}

const roundUp = (x, step) => Math.ceil(x / step - 1e-9) * step;
const r2 = (x) => Math.round(x * 100) / 100;

/**
 * @param {object} p
 * @param {object} p.route     { gainM, distanceKm, elevation, trailhead: { elevation },
 *                               approachHut?: { elevation, seasonMonths } }
 * @param {number} p.upMin     walking time up (personal)
 * @param {number} p.downMin   walking time down (personal)
 * @param {number} p.breaksMin all breaks of the day
 * @param {number} p.weightKg
 * @param {number} p.tempC     mean temperature on the route during the hike
 * @param {number} p.month     to know whether the hut is open
 */
export function provisions({ route, upMin, downMin, breaksMin, weightKg, tempC, month }) {
  const walkH = (upMin + downMin) / 60;
  const outH = walkH + breaksMin / 60;
  const km = route.distanceKm * 2;        // every route in the guide is there and back

  const kcal = Math.round(weightKg * (
    KCAL.perKmPerKg * km +
    KCAL.per100mUpPerKg * route.gainM / 100 +
    KCAL.per100mDownPerKg * route.gainM / 100 +
    KCAL.perHourPerKg * outH
  ) / 50) * 50;
  const foodKcal = Math.max(150, Math.round(kcal * FOOD_SHARE / 50) * 50);

  const steep = route.gainM / (upMin / 60) > WATER.steepMPerH;
  const rate = Math.min(WATER.maxLPerH, Math.max(WATER.minLPerH,
    (WATER.baseLPerH + WATER.perDegreeLPerH * Math.max(0, tempC - WATER.baseTempC)) *
    (0.6 + 0.4 * weightKg / DEFAULT_WEIGHT_KG) +
    (steep ? WATER.steepBonusLPerH : 0)));
  const waterL = Math.max(0.5, roundUp(rate * walkH, 0.25));

  // Refill at a hut on the route, if it is open in that month. The share of the climb
  // that lies below the hut stands in for the share of the walking time.
  const hut = route.approachHut;
  let carryL = waterL;
  let refill = false;
  if (hut && hut.seasonMonths.includes(month)) {
    const f = Math.min(1, Math.max(0, (hut.elevation - route.trailhead.elevation) /
                                     (route.elevation - route.trailhead.elevation)));
    const legsH = [f * upMin, (1 - f) * (upMin + downMin), f * downMin].map(m => m / 60);
    carryL = Math.max(0.5, roundUp(rate * Math.max(...legsH), 0.25));
    refill = carryL < waterL;
  }

  return {
    kcal,
    foodKcal,
    foods: foodExamples(foodKcal),
    waterL: r2(waterL),
    carryL: r2(carryL),
    refill,
    rateLPerH: r2(rate),
    steep,
    walkH: Math.round(walkH * 10) / 10
  };
}

/** Roughly half sandwiches, a quarter bars, a quarter nuts and dried fruit. */
export function foodExamples(kcal) {
  const sandwich = Math.floor((kcal * 0.5) / FOODS.sandwich);
  const rest = kcal - sandwich * FOODS.sandwich;
  const bar = Math.floor((rest * 0.5) / FOODS.bar);
  const trailMix = Math.max(0, Math.ceil((rest - bar * FOODS.bar) / FOODS.trailMix));
  return { sandwich, bar, trailMix };
}
