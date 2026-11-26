// Sunrise, sunset and the end of civil twilight for one day and place, in Slovenian
// wall-clock minutes from midnight. NOAA's "general solar position" formulas: good to
// a minute or two at these latitudes, which is plenty for "be down before dark".
//
// The horizon is the flat sea-level one. In a deep valley the sun is gone earlier and
// on a summit a few minutes later; the planner keeps a 30-minute margin for that.
//
// Replaces the static month table the technical plan started with: the reminder needs
// the real date, and the table was off by up to 20 minutes at the start and end of a month.

import { dayOfYear, utcOffsetMin } from './calendar.js';

const RAD = Math.PI / 180;

/** Sun below the horizon at these zenith angles: sunrise/sunset and civil twilight. */
const ZENITH = { horizon: 90.833, civil: 96 };

/**
 * @param {string} iso  "YYYY-MM-DD"
 * @param {number} lat  degrees north
 * @param {number} lon  degrees east
 * @returns {{ sunrise: number, sunset: number, dusk: number, daylight: number }}  minutes, local time
 */
export function sunTimes(iso, lat, lon) {
  const year = Number(iso.slice(0, 4));
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const g = (2 * Math.PI / (leap ? 366 : 365)) * (dayOfYear(iso) - 1);   // fractional year, at noon

  // Equation of time (minutes) and solar declination (radians).
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g)
    - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);

  const offset = utcOffsetMin(iso);
  const at = (zenith, sign) => {
    const cosH = Math.cos(zenith * RAD) / (Math.cos(lat * RAD) * Math.cos(decl)) - Math.tan(lat * RAD) * Math.tan(decl);
    // Slovenia never has polar day or night; clamp rather than return NaN anyway.
    const ha = Math.acos(Math.min(1, Math.max(-1, cosH))) / RAD;
    return Math.round(720 - 4 * (lon + sign * ha) - eqTime + offset);
  };

  const sunrise = at(ZENITH.horizon, 1);
  const sunset = at(ZENITH.horizon, -1);
  return { sunrise, sunset, dusk: at(ZENITH.civil, -1), daylight: sunset - sunrise };
}
