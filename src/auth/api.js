// JSON API for accounts, mounted under /api/ by src/serve.js.
//
//   POST   /api/register          { email, username, password, passwordConfirm, lang }
//   POST   /api/login             { email, password }
//   POST   /api/logout
//   GET    /api/me
//   POST   /api/password          { currentPassword, newPassword, newPasswordConfirm }
//
//   GET    /api/favourites                      saved routes (favourite_route)
//   POST   /api/favourites        { routeId }
//   DELETE /api/favourites/<routeId>
//   GET    /api/hikes                           the hike log (hike_log)
//   POST   /api/hikes             { routeId, hikedOn, duration, note }
//   PUT    /api/hikes/<id>        { hikedOn, duration, note }   (the route stays)
//   DELETE /api/hikes/<id>
//
//   GET    /api/fitness                         the fitness profile (fitness_profile), or null
//   PUT    /api/fitness           { frequency, maxGainM, maxHours, experience }
//
// /api/password and everything below /api/favourites, /api/hikes and /api/fitness needs a
// session and only ever sees the signed-in user's own rows.
//
// Session = a random 256-bit token in an HttpOnly cookie. The store keeps only its
// SHA-256, so a leaked database file cannot be replayed as logins.

import crypto from 'node:crypto';

import { hashPassword, verifyPassword, verifyDummy } from './passwords.js';
import { StoreError } from './store.js';
import { parseFitness } from '../lib/fitness.js';
import {
  validateRegistration, validateEmail, validatePassword, normalizeEmail, normalizeUsername,
  parseHike, todayInSlovenia, MAX_HIKES_PER_USER
} from './validate.js';

const COOKIE = 'kekec_sid';
const SESSION_DAYS = 14;
const MAX_BODY = 16 * 1024;
const ATTEMPTS = { max: 10, windowMs: 15 * 60 * 1000 };

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Counts events per key inside a sliding window. */
function createLimiter({ max, windowMs }, now) {
  const hits = new Map();
  const recent = (key) => {
    const list = (hits.get(key) ?? []).filter(t => now().getTime() - t < windowMs);
    hits.set(key, list);
    return list;
  };
  return {
    blocked: (key) => recent(key).length >= max,
    hit: (key) => recent(key).push(now().getTime()),
    reset: (key) => hits.delete(key)
  };
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map(c => c.trim().split(/=(.*)/s).slice(0, 2)).filter(([k]) => k));
}

async function readBody(req) {
  const type = (req.headers['content-type'] ?? '').split(';')[0].trim();
  if (type !== 'application/json' && type !== 'application/x-www-form-urlencoded') {
    throw Object.assign(new Error('unsupported'), { status: 415, code: 'bad_request' });
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413, code: 'bad_request' });
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    const body = type === 'application/json' ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text));
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
    return body;
  } catch {
    throw Object.assign(new Error('malformed'), { status: 400, code: 'bad_request' });
  }
}

/**
 * @param {object} opts
 * @param {ReturnType<import('./store.js').openStore>} opts.store
 * @param {Set<string>} opts.routeIds  ids from data/routes.json; nothing else can be saved or logged
 * @param {() => Date} [opts.now]
 * @param {boolean} [opts.secureCookies]
 * @returns {(req, res) => Promise<boolean>}  true when the request was an /api/ request and has been answered
 */
export function createApi({ store, routeIds = new Set(), now = () => new Date(), secureCookies = false }) {
  const loginFailures = createLimiter(ATTEMPTS, now);
  const registrations = createLimiter(ATTEMPTS, now);
  // Keyed by account, not address: a stolen session cookie must not become a way to
  // guess the current password at full speed.
  const passwordFailures = createLimiter(ATTEMPTS, now);

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers
    });
    res.end(JSON.stringify(body));
  };
  const fail = (res, status, error, field) => send(res, status, { ok: false, error, ...(field && { field }) });

  const publicUser = (u) => ({
    username: u.username, email: u.email, lang: u.preferred_lang, since: u.created_at.slice(0, 10)
  });

  function cookieHeader(req, token, maxAgeSec) {
    const secure = secureCookies || req.headers['x-forwarded-proto'] === 'https';
    return `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
  }

  function startSession(req, res, user, status, extra = {}) {
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(now().getTime() + SESSION_DAYS * 24 * 3600 * 1000);
    store.createSession({ id: sha256(token), userId: user.id, now: now(), expiresAt });
    send(res, status, { ok: true, user: publicUser(user), ...extra },
      { 'set-cookie': cookieHeader(req, token, SESSION_DAYS * 24 * 3600) });
  }

  function currentSession(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    return token ? store.findSession(sha256(token), now()) : undefined;
  }

  async function register(req, res) {
    const ip = req.socket.remoteAddress;
    if (registrations.blocked(ip)) return fail(res, 429, 'too_many_requests');
    registrations.hit(ip);

    const body = await readBody(req);
    const input = {
      email: normalizeEmail(body.email),
      username: normalizeUsername(body.username),
      password: body.password,
      passwordConfirm: body.passwordConfirm
    };
    const invalid = validateRegistration(input);
    if (invalid) return fail(res, 400, invalid.error, invalid.field);

    let user;
    try {
      user = store.createUser({
        email: input.email, username: input.username,
        passwordHash: await hashPassword(input.password),
        lang: body.lang === 'en' ? 'en' : 'sl', now: now()
      });
    } catch (e) {
      if (e instanceof StoreError) return fail(res, 409, e.code, e.code === 'email_taken' ? 'email' : 'username');
      throw e;
    }
    startSession(req, res, user, 201);
  }

  async function login(req, res) {
    const ip = req.socket.remoteAddress;
    if (loginFailures.blocked(ip)) return fail(res, 429, 'too_many_requests');

    const body = await readBody(req);
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    const user = validateEmail(email) ? undefined : store.findUserByEmail(email);

    // One answer for "no such account" and "wrong password", and equal work for both.
    let ok = false;
    if (user && password.length <= 128) ok = await verifyPassword(password, user.password_hash);
    else await verifyDummy(password.slice(0, 128));

    if (!ok) {
      loginFailures.hit(ip);
      return fail(res, 401, 'invalid_credentials');
    }
    loginFailures.reset(ip);
    startSession(req, res, user, 200);
  }

  function logout(req, res) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token) store.deleteSession(sha256(token));
    send(res, 200, { ok: true }, { 'set-cookie': cookieHeader(req, '', 0) });
  }

  function me(req, res) {
    const session = currentSession(req);
    const user = session && store.findUserById(session.user_id);
    if (!user) return fail(res, 401, 'not_logged_in');
    send(res, 200, { ok: true, user: publicUser(user) });
  }

  /** The signed-in user, or undefined after a 401 has been sent. */
  function requireUser(req, res) {
    const session = currentSession(req);
    const user = session && store.findUserById(session.user_id);
    if (!user) fail(res, 401, 'not_logged_in');
    return user;
  }

  // --- password change ------------------------------------------------------------
  async function changePassword(req, res) {
    const session = currentSession(req);
    const user = session && store.findUserById(session.user_id);
    if (!user) return fail(res, 401, 'not_logged_in');
    if (passwordFailures.blocked(user.id)) return fail(res, 429, 'too_many_requests');

    const body = await readBody(req);
    const current = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const invalid = validatePassword(body.newPassword, body.newPasswordConfirm,
      { field: 'newPassword', confirmField: 'newPasswordConfirm' });
    if (invalid) return fail(res, 400, invalid.error, invalid.field);

    const ok = current.length <= 128 && await verifyPassword(current, user.password_hash);
    if (!ok) {
      passwordFailures.hit(user.id);
      return fail(res, 400, 'wrong_password', 'currentPassword');
    }
    if (body.newPassword === current) return fail(res, 400, 'same_password', 'newPassword');

    passwordFailures.reset(user.id);
    store.setPasswordHash(user.id, await hashPassword(body.newPassword));
    store.deleteOtherSessions(user.id, session.id);   // this device stays signed in
    send(res, 200, { ok: true });
  }

  // --- saved routes -------------------------------------------------------------
  const favouriteRow = (f) => ({ routeId: f.route_id, savedAt: f.saved_at });

  function listFavourites(req, res) {
    const user = requireUser(req, res);
    if (user) send(res, 200, { ok: true, favourites: store.listFavourites(user.id).map(favouriteRow) });
  }

  async function addFavourite(req, res) {
    const user = requireUser(req, res);
    if (!user) return;
    const routeId = String((await readBody(req)).routeId ?? '');
    if (!routeIds.has(routeId)) return fail(res, 400, 'unknown_route', 'routeId');
    const created = store.addFavourite({ userId: user.id, routeId, now: now() });
    send(res, created ? 201 : 200, { ok: true, routeId });
  }

  function removeFavourite(req, res, routeId) {
    const user = requireUser(req, res);
    if (!user) return;
    store.removeFavourite(user.id, routeId);   // removing what is not there is still "not saved"
    send(res, 200, { ok: true, routeId });
  }

  // --- hike log -----------------------------------------------------------------
  const hikeRow = (h) => ({
    id: h.id, routeId: h.route_id, hikedOn: h.hiked_on, durationMin: h.duration_min, note: h.note
  });

  function listHikes(req, res) {
    const user = requireUser(req, res);
    if (user) send(res, 200, { ok: true, hikes: store.listHikes(user.id).map(hikeRow) });
  }

  async function addHike(req, res) {
    const user = requireUser(req, res);
    if (!user) return;
    const parsed = parseHike(await readBody(req), { routeIds, today: todayInSlovenia(now()) });
    if (parsed.error) return fail(res, 400, parsed.error, parsed.field);
    if (store.countHikes(user.id) >= MAX_HIKES_PER_USER) return fail(res, 409, 'too_many_entries');
    const hike = store.addHike({ userId: user.id, ...parsed.hike });
    send(res, 201, { ok: true, hike: hikeRow(hike) });
  }

  async function updateHike(req, res, id) {
    const user = requireUser(req, res);
    if (!user) return;
    const hike = store.findHike(user.id, Number(id));
    if (!hike) return fail(res, 404, 'not_found');
    const body = await readBody(req);
    const parsed = parseHike({ ...body, routeId: hike.route_id }, { routeIds, today: todayInSlovenia(now()) });
    if (parsed.error) return fail(res, 400, parsed.error, parsed.field);
    send(res, 200, { ok: true, hike: hikeRow(store.updateHike(user.id, hike.id, parsed.hike)) });
  }

  function deleteHike(req, res, id) {
    const user = requireUser(req, res);
    if (!user) return;
    if (!store.deleteHike(user.id, Number(id))) return fail(res, 404, 'not_found');
    send(res, 200, { ok: true });
  }

  // --- fitness profile ------------------------------------------------------------
  // The same parseFitness() runs in the browser before the request is sent.
  const fitnessRow = (f) => f ? {
    frequency: f.frequency, maxGainM: f.max_gain_m, maxHours: f.max_hours,
    experience: f.experience, updatedAt: f.updated_at
  } : null;

  function getFitness(req, res) {
    const user = requireUser(req, res);
    if (user) send(res, 200, { ok: true, fitness: fitnessRow(store.getFitness(user.id)) });
  }

  async function putFitness(req, res) {
    const user = requireUser(req, res);
    if (!user) return;
    const parsed = parseFitness(await readBody(req));
    if (parsed.error) return fail(res, 400, parsed.error, parsed.field);
    send(res, 200, { ok: true, fitness: fitnessRow(store.setFitness(user.id, parsed.profile, now())) });
  }

  // [method, path pattern, handler]; capture groups are passed to the handler.
  const routes = [
    ['POST', /^\/api\/register$/, register],
    ['POST', /^\/api\/login$/, login],
    ['POST', /^\/api\/logout$/, logout],
    ['GET', /^\/api\/me$/, me],
    ['POST', /^\/api\/password$/, changePassword],
    ['GET', /^\/api\/favourites$/, listFavourites],
    ['POST', /^\/api\/favourites$/, addFavourite],
    ['DELETE', /^\/api\/favourites\/([a-z0-9-]{1,80})$/, removeFavourite],
    ['GET', /^\/api\/hikes$/, listHikes],
    ['POST', /^\/api\/hikes$/, addHike],
    ['PUT', /^\/api\/hikes\/(\d{1,9})$/, updateHike],
    ['DELETE', /^\/api\/hikes\/(\d{1,9})$/, deleteHike],
    ['GET', /^\/api\/fitness$/, getFitness],
    ['PUT', /^\/api\/fitness$/, putFitness]
  ];

  return async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (!pathname.startsWith('/api/')) return false;

    let match;
    const route = routes.find(([method, re]) => method === req.method && (match = re.exec(pathname)));
    if (!route) { fail(res, 404, 'not_found'); return true; }

    try {
      // Cross-site writes are refused even before the SameSite cookie rule applies.
      const origin = req.headers.origin;
      if (req.method !== 'GET' && origin && new URL(origin).host !== req.headers.host) {
        fail(res, 403, 'bad_origin');
        return true;
      }
      await route[2](req, res, ...match.slice(1));
    } catch (e) {
      if (e instanceof TypeError && e.code === 'ERR_INVALID_URL') fail(res, 403, 'bad_origin');
      else if (e.status) fail(res, e.status, e.code);
      else { console.error(e); fail(res, 500, 'server_error'); }
    }
    return true;
  };
}
