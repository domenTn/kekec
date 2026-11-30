// Storage for everything a user creates: one JSON file, kept in memory and written
// through on every change. The record shapes follow db/schema.sql (user_account,
// session, favourite_route, hike_log, fitness_profile), so moving to SQLite/PostgreSQL
// later changes this file only -- src/export-sql.js already writes these records as SQL rows.
//
// Not meant for concurrent writers or large user counts -- that is what the SQL schema
// is for. The file holds password hashes, so it is written with mode 0600 and lives in
// var/, which is git-ignored.

import fs from 'node:fs';
import path from 'node:path';

export class StoreError extends Error {
  constructor(code) { super(code); this.code = code; }
}

/** @param {string|null} file  JSON file, or null for a store that lives in memory only. */
export function openStore(file = null) {
  // Files written before favourites, hikes or fitness profiles existed lack those keys;
  // the defaults fill them.
  let db = { nextUserId: 1, users: [], sessions: [], favourites: [], nextHikeId: 1, hikes: [], fitness: [] };
  if (file && fs.existsSync(file)) db = { ...db, ...JSON.parse(fs.readFileSync(file, 'utf8')) };

  function save() {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);   // atomic: a crash never leaves a half-written file
  }

  const lower = (s) => s.toLowerCase();

  return {
    findUserByEmail: (email) => db.users.find(u => u.email === lower(email)),
    findUserById: (id) => db.users.find(u => u.id === id),

    /** Enforces the two UNIQUE constraints from the schema (case-insensitive). */
    createUser({ email, username, passwordHash, lang = 'sl', now }) {
      if (db.users.some(u => u.email === lower(email))) throw new StoreError('email_taken');
      if (db.users.some(u => lower(u.username) === lower(username))) throw new StoreError('username_taken');
      const user = {
        id: db.nextUserId++, email: lower(email), username, password_hash: passwordHash,
        preferred_lang: lang, created_at: now.toISOString()
      };
      db.users.push(user);
      save();
      return user;
    },

    setPasswordHash(userId, passwordHash) {
      const user = db.users.find(u => u.id === userId);
      user.password_hash = passwordHash;
      save();
    },

    createSession({ id, userId, now, expiresAt }) {
      db.sessions.push({ id, user_id: userId, created_at: now.toISOString(), expires_at: expiresAt.toISOString() });
      save();
    },
    findSession(id, now) {
      const s = db.sessions.find(x => x.id === id);
      return s && new Date(s.expires_at) > now ? s : undefined;
    },
    deleteSession(id) {
      db.sessions = db.sessions.filter(s => s.id !== id);
      save();
    },
    /** After a password change: every other device of this user is signed out. */
    deleteOtherSessions(userId, keepId) {
      db.sessions = db.sessions.filter(s => s.user_id !== userId || s.id === keepId);
      save();
    },
    purgeExpired(now) {
      db.sessions = db.sessions.filter(s => new Date(s.expires_at) > now);
      save();
    },

    // --- favourite_route: primary key (user_id, route_id), so saving twice is a no-op.
    listFavourites: (userId) => db.favourites
      .filter(f => f.user_id === userId)
      .sort((a, b) => b.saved_at.localeCompare(a.saved_at)),
    addFavourite({ userId, routeId, now }) {
      if (db.favourites.some(f => f.user_id === userId && f.route_id === routeId)) return false;
      db.favourites.push({ user_id: userId, route_id: routeId, saved_at: now.toISOString() });
      save();
      return true;
    },
    removeFavourite(userId, routeId) {
      const before = db.favourites.length;
      db.favourites = db.favourites.filter(f => !(f.user_id === userId && f.route_id === routeId));
      if (db.favourites.length !== before) save();
      return db.favourites.length !== before;
    },

    // --- hike_log: the same route can be hiked many times, so rows have their own id.
    listHikes: (userId) => db.hikes
      .filter(h => h.user_id === userId)
      .sort((a, b) => b.hiked_on.localeCompare(a.hiked_on) || b.id - a.id),
    countHikes: (userId) => db.hikes.filter(h => h.user_id === userId).length,
    addHike({ userId, routeId, hikedOn, durationMin, note }) {
      const hike = {
        id: db.nextHikeId++, user_id: userId, route_id: routeId,
        hiked_on: hikedOn, duration_min: durationMin, note
      };
      db.hikes.push(hike);
      save();
      return hike;
    },
    findHike: (userId, id) => db.hikes.find(h => h.id === id && h.user_id === userId),
    /** The route stays; date, duration and note can change. */
    updateHike(userId, id, { hikedOn, durationMin, note }) {
      const hike = db.hikes.find(h => h.id === id && h.user_id === userId);
      if (!hike) return undefined;
      Object.assign(hike, { hiked_on: hikedOn, duration_min: durationMin, note });
      save();
      return hike;
    },
    /** Only the owner can delete; someone else's id behaves exactly like a missing one. */
    deleteHike(userId, id) {
      const before = db.hikes.length;
      db.hikes = db.hikes.filter(h => !(h.id === id && h.user_id === userId));
      if (db.hikes.length !== before) save();
      return db.hikes.length !== before;
    },

    // --- fitness_profile: at most one row per user (user_id is the primary key).
    getFitness: (userId) => db.fitness.find(f => f.user_id === userId),
    setFitness(userId, { frequency, maxGainM, maxHours, experience }, now) {
      const row = {
        user_id: userId, frequency, max_gain_m: maxGainM, max_hours: maxHours,
        experience, updated_at: now.toISOString()
      };
      db.fitness = [...db.fitness.filter(f => f.user_id !== userId), row];
      save();
      return row;
    }
  };
}
