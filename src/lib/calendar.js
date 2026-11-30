// Calendar facts for Slovenia: dates as "YYYY-MM-DD" strings, the CET/CEST offset,
// work-free days and school holidays. Used by the sun times, the crowd estimate and the
// tip of the day. Browser-safe (copied to dist/assets/lib/).
//
// Dates are plain calendar days, never Date objects in local time, so a test run in any
// time zone gives the same answers as a phone in Ljubljana.

const DAY_MS = 86400000;

const toUtc = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (iso, n) => fromUtc(toUtc(iso) + n * DAY_MS);
export const daysBetween = (a, b) => Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
/** 0 = Sunday ... 6 = Saturday, like Date#getUTCDay. */
export const weekday = (iso) => new Date(toUtc(iso)).getUTCDay();
export const monthOf = (iso) => Number(iso.slice(5, 7));
export const dayOfYear = (iso) => daysBetween(`${iso.slice(0, 4)}-01-01`, iso) + 1;

/** Today's calendar date in Slovenia. */
export const todayInSlovenia = (now = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Ljubljana' }).format(now);

/** Last Sunday of a month, as an ISO date. */
function lastSunday(year, month) {
  const last = fromUtc(Date.UTC(year, month, 0));   // day 0 of the next month
  return addDays(last, -weekday(last));
}

/**
 * Minutes to add to UTC for the wall clock in Slovenia on that calendar day: 120 in
 * summer time (last Sunday of March to last Sunday of October, EU rule), else 60. On the
 * two switch days the change happens at 03:00 / 02:00, before any sunrise, so the
 * daytime offset is the new one.
 */
export function utcOffsetMin(iso) {
  const year = Number(iso.slice(0, 4));
  return iso >= lastSunday(year, 3) && iso < lastSunday(year, 10) ? 120 : 60;
}

/** Easter Sunday (Gregorian, anonymous algorithm). */
export function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Work-free public holidays (dela prosti dnevi) in Slovenia. Whit Sunday is always a
 * Sunday and adds nothing to the crowd estimate, so it is left out.
 */
export function holidays(year) {
  const fixed = ['01-01', '01-02', '02-08', '04-27', '05-01', '05-02', '06-25', '08-15',
                 '10-31', '11-01', '12-25', '12-26'].map(md => `${year}-${md}`);
  const e = easter(year);
  return new Set([...fixed, e, addDays(e, 1)]);
}

export const isHoliday = (iso) => holidays(Number(iso.slice(0, 4))).has(iso);

/**
 * School holidays, approximately. The exact weeks are set each year by the ministry and
 * the winter break differs between regions, so these windows are the usual ones, not
 * the official calendar: autumn (around 31 October), Christmas to New Year, the two
 * February weeks, the May Day week and the summer.
 */
const SCHOOL_BREAKS = [
  ['10-27', '11-02'],
  ['12-24', '12-31'],
  ['01-01', '01-02'],
  ['02-16', '02-27'],
  ['04-27', '05-02'],
  ['06-25', '08-31']
];

export function isSchoolHoliday(iso) {
  const md = iso.slice(5);
  return SCHOOL_BREAKS.some(([from, to]) => md >= from && md <= to);
}

/** A working day squeezed between a holiday and a weekend: many people take it off. */
export function isBridgeDay(iso) {
  const wd = weekday(iso);
  if (isHoliday(iso) || wd === 0 || wd === 6) return false;
  return (wd === 5 && isHoliday(addDays(iso, -1))) || (wd === 1 && isHoliday(addDays(iso, 1)));
}

/** Same tip for everyone on the same day, a different one the next day. */
export const tipIndex = (iso, count) => (Math.floor(toUtc(iso) / DAY_MS) % count + count) % count;
