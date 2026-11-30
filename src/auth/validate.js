// Input rules for registration, login, password change and the hike log. Returns null when valid, otherwise
// { error, field } where `error` is a stable code; the page maps codes to SI/EN text
// (account.error.<code> in i18n/*.json), so the server never sends prose.

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;
export const PASSWORD_MIN = 10;     // length, not composition rules (NIST SP 800-63B)
export const PASSWORD_MAX = 128;    // bounds the work a single request can ask of scrypt

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_RE = /^[\p{L}\p{N}_.-]+$/u;

export const normalizeEmail = (s) => String(s ?? '').trim().toLowerCase();
export const normalizeUsername = (s) => String(s ?? '').trim();

export function validateEmail(email) {
  return email.length <= 254 && EMAIL_RE.test(email) ? null : { error: 'invalid_email', field: 'email' };
}

export function validateRegistration({ email, username, password, passwordConfirm }) {
  const bad = validateEmail(email);
  if (bad) return bad;
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX || !USERNAME_RE.test(username)) {
    return { error: 'invalid_username', field: 'username' };
  }
  return validatePassword(password, passwordConfirm);
}

/** Length rules and the repeat box. Field names differ between registration and "change password". */
export function validatePassword(password, confirm, { field = 'password', confirmField = 'passwordConfirm' } = {}) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
    return { error: 'weak_password', field };
  }
  if (confirm !== undefined && confirm !== password) return { error: 'password_mismatch', field: confirmField };
  return null;
}

// --------------------------------------------------------------------------
// Hike log (hike_log). The form sends strings; this turns them into a row or an error.
// --------------------------------------------------------------------------

export const NOTE_MAX = 500;
export const DURATION_MAX_MIN = 48 * 60;
export const EARLIEST_HIKE = '1950-01-01';
export const MAX_HIKES_PER_USER = 1000;

/** "2026-07-14" and a real calendar day (no 2026-02-30). */
export function isIsoDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Today's date in Slovenia, so a hike logged just after midnight is not "in the future". */
export { todayInSlovenia } from '../lib/calendar.js';

/** "5:30" or "5" (hours) -> minutes; "" -> null; anything else -> undefined (invalid). */
export function parseDuration(s) {
  const text = String(s ?? '').trim();
  if (text === '') return null;
  const m = /^(\d{1,2})(?::([0-5]\d))?$/.exec(text);
  if (!m) return undefined;
  const min = Number(m[1]) * 60 + Number(m[2] ?? 0);
  return min > 0 && min <= DURATION_MAX_MIN ? min : undefined;
}

/**
 * @param {object} body  { routeId, hikedOn, duration, note } as sent by the form
 * @param {{ routeIds: Set<string>, today: string }} ctx
 * @returns {{ hike: { routeId, hikedOn, durationMin, note } } | { error: string, field: string }}
 */
export function parseHike(body, { routeIds, today }) {
  const routeId = String(body.routeId ?? '');
  if (!routeIds.has(routeId)) return { error: 'unknown_route', field: 'routeId' };

  const hikedOn = String(body.hikedOn ?? '').trim();
  if (!isIsoDate(hikedOn) || hikedOn < EARLIEST_HIKE) return { error: 'invalid_date', field: 'hikedOn' };
  if (hikedOn > today) return { error: 'date_in_future', field: 'hikedOn' };

  const durationMin = parseDuration(body.duration);
  if (durationMin === undefined) return { error: 'invalid_duration', field: 'duration' };

  const note = String(body.note ?? '').trim();
  if (note.length > NOTE_MAX) return { error: 'note_too_long', field: 'note' };

  return { hike: { routeId, hikedOn, durationMin, note: note || null } };
}
