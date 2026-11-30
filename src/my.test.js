// Saved routes, the hike log and the SQL database built from the ER schema.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

import { openStore } from './auth/store.js';
import { createApi } from './auth/api.js';
import { parseHike, parseDuration, todayInSlovenia } from './auth/validate.js';
import { toRows, toSql } from './lib/sql-export.js';
import { jsonScript } from './render/html.js';
import { Report } from './lib/report.js';
import { createI18n } from './lib/i18n.js';
import { derive } from './lib/derive.js';
import { alternate, urlAccount } from './lib/paths.js';
import { myRouteSection, profilePage } from './render/pages-account.js';

const ROOT = new URL('..', import.meta.url);
const readJson = (p) => JSON.parse(fs.readFileSync(new URL(p, ROOT), 'utf8'));
const RAW = {
  mountains: readJson('data/mountains.json'),
  routes: readJson('data/routes.json'),
  trailheads: readJson('data/trailheads.json'),
  huts: readJson('data/huts.json')
};
const DICTS = { sl: readJson('i18n/sl.json'), en: readJson('i18n/en.json') };
const ROUTE_IDS = new Set(RAW.routes.map(r => r.id));
const ROUTE = 'triglav-cez-krmo';
const OTHER_ROUTE = RAW.routes.find(r => r.id !== ROUTE).id;
const PASSWORD = 'dolgo-geslo-za-test';

// --------------------------------------------------------------------------
// Input rules for the hike log
// --------------------------------------------------------------------------

test('hike input: valid entries are normalised, bad ones name the field', () => {
  const ctx = { routeIds: ROUTE_IDS, today: '2026-07-20' };
  const ok = (over) => parseHike({ routeId: ROUTE, hikedOn: '2026-07-14', duration: '6:15', note: '  Lepo.  ', ...over }, ctx);

  assert.deepEqual(ok({}), { hike: { routeId: ROUTE, hikedOn: '2026-07-14', durationMin: 375, note: 'Lepo.' } });
  assert.equal(ok({ duration: '', note: '' }).hike.durationMin, null, 'duration is optional');
  assert.equal(ok({ note: '   ' }).hike.note, null, 'an empty note is stored as NULL');
  assert.equal(ok({ hikedOn: '2026-07-20' }).hike.hikedOn, '2026-07-20', 'today is allowed');

  const err = (over) => { const r = ok(over); return [r.error, r.field]; };
  assert.deepEqual(err({ routeId: 'ni-take-poti' }), ['unknown_route', 'routeId']);
  assert.deepEqual(err({ routeId: undefined }), ['unknown_route', 'routeId']);
  assert.deepEqual(err({ hikedOn: '14. 7. 2026' }), ['invalid_date', 'hikedOn']);
  assert.deepEqual(err({ hikedOn: '2026-02-30' }), ['invalid_date', 'hikedOn'], 'not a calendar day');
  assert.deepEqual(err({ hikedOn: '1949-12-31' }), ['invalid_date', 'hikedOn']);
  assert.deepEqual(err({ hikedOn: '2026-07-21' }), ['date_in_future', 'hikedOn']);
  assert.deepEqual(err({ duration: '5:75' }), ['invalid_duration', 'duration']);
  assert.deepEqual(err({ duration: 'pet ur' }), ['invalid_duration', 'duration']);
  assert.deepEqual(err({ note: 'x'.repeat(501) }), ['note_too_long', 'note']);
});

test('duration: h:mm or whole hours, more than 0 and at most 48 h', () => {
  assert.equal(parseDuration('5:30'), 330);
  assert.equal(parseDuration('5'), 300);
  assert.equal(parseDuration('0:45'), 45);
  assert.equal(parseDuration('48'), 2880);
  assert.equal(parseDuration(''), null);
  for (const bad of ['0', '0:00', '49', '5:7', '5:60', '-1', '1.5', '100']) {
    assert.equal(parseDuration(bad), undefined, bad);
  }
});

test('"today" is the date in Slovenia, not in UTC', () => {
  // 22:30 UTC on 20 July is 00:30 on 21 July in Ljubljana (summer time).
  assert.equal(todayInSlovenia(new Date('2026-07-20T22:30:00Z')), '2026-07-21');
  assert.equal(todayInSlovenia(new Date('2026-01-20T22:30:00Z')), '2026-01-20');
});

// --------------------------------------------------------------------------
// The API, over real HTTP
// --------------------------------------------------------------------------

async function withServer(fn, { file = null, now } = {}) {
  const store = openStore(file);
  const api = createApi({ store, routeIds: ROUTE_IDS, ...(now && { now: () => now }) });
  const server = http.createServer(async (req, res) => {
    if (!(await api(req, res))) res.writeHead(404).end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, cookie) => {
    const headers = { ...(cookie && { cookie }), ...(body !== undefined && { 'content-type': 'application/json' }) };
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json(), setCookie: res.headers.get('set-cookie') };
  };
  const signUp = async (name) => {
    const res = await call('POST', '/api/register', {
      email: `${name}@example.com`, username: name, password: PASSWORD, passwordConfirm: PASSWORD
    });
    assert.equal(res.status, 201);
    return res.setCookie.split(';')[0];
  };
  try { await fn({ call, signUp, store, base }); } finally { server.close(); }
}

test('saved routes need a session', async () => {
  await withServer(async ({ call }) => {
    assert.equal((await call('GET', '/api/favourites')).status, 401);
    assert.equal((await call('POST', '/api/favourites', { routeId: ROUTE })).body.error, 'not_logged_in');
    assert.equal((await call('DELETE', `/api/favourites/${ROUTE}`)).status, 401);
    assert.equal((await call('GET', '/api/hikes')).status, 401);
    assert.equal((await call('POST', '/api/hikes', { routeId: ROUTE, hikedOn: '2026-01-01' })).status, 401);
  });
});

test('save, list and remove a route; saving twice keeps one row', async () => {
  await withServer(async ({ call, signUp }) => {
    const ana = await signUp('ana');
    assert.equal((await call('POST', '/api/favourites', { routeId: ROUTE }, ana)).status, 201);
    assert.equal((await call('POST', '/api/favourites', { routeId: ROUTE }, ana)).status, 200, 'already saved');
    assert.equal((await call('POST', '/api/favourites', { routeId: OTHER_ROUTE }, ana)).status, 201);

    const list = await call('GET', '/api/favourites', undefined, ana);
    assert.deepEqual(list.body.favourites.map(f => f.routeId).sort(), [ROUTE, OTHER_ROUTE].sort());

    assert.equal((await call('DELETE', `/api/favourites/${ROUTE}`, undefined, ana)).status, 200);
    const after = await call('GET', '/api/favourites', undefined, ana);
    assert.deepEqual(after.body.favourites.map(f => f.routeId), [OTHER_ROUTE]);
  });
});

test('only routes from the guide can be saved', async () => {
  await withServer(async ({ call, signUp }) => {
    const ana = await signUp('ana');
    const res = await call('POST', '/api/favourites', { routeId: 'ni-take-poti' }, ana);
    assert.equal(res.status, 400);
    assert.deepEqual([res.body.error, res.body.field], ['unknown_route', 'routeId']);
    assert.equal((await call('POST', '/api/favourites', {}, ana)).status, 400);
  });
});

test('log hikes: newest first, input checked on the server, one user never sees another', async () => {
  await withServer(async ({ call, signUp }) => {
    const ana = await signUp('ana');
    const bor = await signUp('bor');

    const first = await call('POST', '/api/hikes', { routeId: ROUTE, hikedOn: '2026-07-14', duration: '6:15', note: 'Megla do Kredarice.' }, ana);
    assert.equal(first.status, 201);
    assert.deepEqual(first.body.hike, { id: first.body.hike.id, routeId: ROUTE, hikedOn: '2026-07-14', durationMin: 375, note: 'Megla do Kredarice.' });
    await call('POST', '/api/hikes', { routeId: OTHER_ROUTE, hikedOn: '2026-08-02', duration: '' }, ana);

    const list = await call('GET', '/api/hikes', undefined, ana);
    assert.deepEqual(list.body.hikes.map(h => h.hikedOn), ['2026-08-02', '2026-07-14']);
    assert.equal(list.body.hikes[0].durationMin, null);

    assert.deepEqual((await call('GET', '/api/hikes', undefined, bor)).body.hikes, [], 'bor sees none of ana\'s hikes');

    const bad = await call('POST', '/api/hikes', { routeId: ROUTE, hikedOn: '2026-07-14', duration: '99:00' }, ana);
    assert.deepEqual([bad.status, bad.body.error, bad.body.field], [400, 'invalid_duration', 'duration']);
  }, { now: new Date('2026-08-10T10:00:00Z') });
});

test('a hike dated tomorrow is refused', async () => {
  await withServer(async ({ call, signUp }) => {
    const ana = await signUp('ana');
    const res = await call('POST', '/api/hikes', { routeId: ROUTE, hikedOn: '2026-08-11' }, ana);
    assert.deepEqual([res.status, res.body.error], [400, 'date_in_future']);
  }, { now: new Date('2026-08-10T10:00:00Z') });
});

test('a hike can be deleted by its owner only', async () => {
  await withServer(async ({ call, signUp }) => {
    const ana = await signUp('ana');
    const bor = await signUp('bor');
    const { id } = (await call('POST', '/api/hikes', { routeId: ROUTE, hikedOn: '2026-07-14' }, ana)).body.hike;

    // Someone else's id looks exactly like a missing one.
    assert.equal((await call('DELETE', `/api/hikes/${id}`, undefined, bor)).status, 404);
    assert.equal((await call('GET', '/api/hikes', undefined, ana)).body.hikes.length, 1);

    assert.equal((await call('DELETE', `/api/hikes/${id}`, undefined, ana)).status, 200);
    assert.equal((await call('DELETE', `/api/hikes/${id}`, undefined, ana)).status, 404);
    assert.equal((await call('DELETE', '/api/hikes/abc', undefined, ana)).status, 404, 'id must be a number');
  });
});

test('a hike can be edited by its owner; the route stays and the input is checked again', async () => {
  await withServer(async ({ call, signUp }) => {
    const ana = await signUp('ana');
    const bor = await signUp('bor');
    const { id } = (await call('POST', '/api/hikes', { routeId: ROUTE, hikedOn: '2026-07-14', duration: '6:15' }, ana)).body.hike;

    const edit = (body, who = ana) => call('PUT', `/api/hikes/${id}`, body, who);
    const res = await edit({ hikedOn: '2026-07-15', duration: '7', note: 'Pravzaprav dan pozneje.', routeId: OTHER_ROUTE });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.hike, { id, routeId: ROUTE, hikedOn: '2026-07-15', durationMin: 420, note: 'Pravzaprav dan pozneje.' },
      'date, duration and note change; the route does not');

    const bad = await edit({ hikedOn: '2026-08-11' });
    assert.deepEqual([bad.status, bad.body.error, bad.body.field], [400, 'date_in_future', 'hikedOn']);
    assert.equal((await edit({ hikedOn: '2026-07-15' }, bor)).status, 404, 'someone else\'s hike looks missing');
    assert.equal((await call('PUT', '/api/hikes/999', { hikedOn: '2026-07-15' }, ana)).status, 404);
    assert.equal((await call('PUT', `/api/hikes/${id}`, { hikedOn: '2026-07-15' })).status, 401);

    const [stored] = (await call('GET', '/api/hikes', undefined, ana)).body.hikes;
    assert.deepEqual(stored, res.body.hike, 'refused edits changed nothing');
  }, { now: new Date('2026-08-10T10:00:00Z') });
});

test('deletes from another site are refused like posts', async () => {
  await withServer(async ({ base, signUp }) => {
    const ana = await signUp('ana');
    const res = await fetch(`${base}/api/favourites/${ROUTE}`, {
      method: 'DELETE', headers: { cookie: ana, origin: 'https://evil.example' }
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'bad_origin');
  });
});

test('saved routes and hikes survive a restart; an older store file still loads', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kekec-'));
  const file = path.join(dir, 'db.json');
  try {
    let ana;
    await withServer(async ({ call, signUp }) => {
      ana = await signUp('ana');
      await call('POST', '/api/favourites', { routeId: ROUTE }, ana);
      await call('POST', '/api/hikes', { routeId: ROUTE, hikedOn: '2026-07-14', duration: '6:15' }, ana);
    }, { file });

    await withServer(async ({ call }) => {
      assert.equal((await call('GET', '/api/favourites', undefined, ana)).body.favourites.length, 1);
      assert.equal((await call('GET', '/api/hikes', undefined, ana)).body.hikes[0].durationMin, 375);
    }, { file });

    // A file from before this week has only users and sessions.
    const old = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ nextUserId: old.nextUserId, users: old.users, sessions: old.sessions }));
    const store = openStore(file);
    assert.deepEqual(store.listFavourites(1), []);
    assert.equal(store.addHike({ userId: 1, routeId: ROUTE, hikedOn: '2026-07-15', durationMin: null, note: null }).id, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --------------------------------------------------------------------------
// The relational database (db/schema.sql), filled from the JSON data
// --------------------------------------------------------------------------

test('every guide record becomes exactly one row', () => {
  const { tables, freeApproachLabels } = toRows(RAW, DICTS);
  assert.equal(tables.mountain.length, RAW.mountains.length);
  assert.equal(tables.route.length, RAW.routes.length);
  assert.equal(tables.trailhead.length, RAW.trailheads.length);
  assert.equal(tables.hut.length, RAW.huts.length);
  assert.deepEqual(freeApproachLabels, ['triglav-plemenice'], 'approach ends at a place, not a hut');
  assert.deepEqual([tables.user_account, tables.favourite_route, tables.hike_log, tables.fitness_profile], [[], [], [], []]);
});

const sqlite = await import('node:sqlite').catch(() => null);

test('the SQL loads into SQLite and every foreign key holds', { skip: !sqlite && 'node:sqlite needs Node 22.5+' }, () => {
  const users = {
    users: [{ id: 1, email: "o'brien@example.com", username: 'obrien', password_hash: 'scrypt$1$2$3$c2Fs$aGFzaA', preferred_lang: 'en', created_at: '2026-11-19T10:00:00.000Z' }],
    favourites: [{ user_id: 1, route_id: ROUTE, saved_at: '2026-11-19T10:01:00.000Z' }],
    hikes: [{ id: 1, user_id: 1, route_id: ROUTE, hiked_on: '2026-07-14', duration_min: 375, note: "It's 'quoted'" }]
  };
  const { tables } = toRows(RAW, DICTS, users);
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec(toSql(fs.readFileSync(new URL('db/schema.sql', ROOT), 'utf8'), tables));

  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.prepare('SELECT count(*) AS n FROM route').get().n, RAW.routes.length);
  const row = db.prepare(`SELECT u.email, r.name, h.note FROM hike_log h
    JOIN user_account u ON u.id = h.user_id JOIN route r ON r.id = h.route_id`).get();
  assert.deepEqual({ ...row }, { email: "o'brien@example.com", name: 'Čez Krmo', note: "It's 'quoted'" });

  // The schema itself refuses a hike for a route that does not exist.
  assert.throws(() => db.exec("INSERT INTO hike_log (user_id, route_id, hiked_on) VALUES (1, 'ni-take-poti', '2026-01-01')"), /FOREIGN KEY/);
  db.close();
});

// --------------------------------------------------------------------------
// Pages
// --------------------------------------------------------------------------

test('inline JSON cannot close its <script> element', () => {
  const out = jsonScript({ note: '</script><script>alert(1)</script>' });
  assert.ok(!out.includes('<'), out);
  assert.equal(JSON.parse(out).note, '</script><script>alert(1)</script>');
});

const SITE = derive(RAW);

for (const lang of ['sl', 'en']) {
  test(`${lang}: route page box and "my account" page render, hidden until the API answers`, () => {
    const i18n = createI18n(lang, DICTS, new Report());
    const route = SITE.routes.find(r => r.id === ROUTE);
    const box = myRouteSection({ i18n, route });
    assert.match(box, new RegExp(`data-my-route="${ROUTE}" hidden`));
    assert.match(box, new RegExp(`name="routeId" value="${ROUTE}"`));
    assert.match(box, /name="hikedOn" type="date"/);
    assert.match(box, /maxlength="500"/);
    assert.match(box, /\?next=%2F/, 'login link comes back to this route');

    const profile = profilePage({ i18n, site: SITE });
    assert.match(profile, /data-hike-list/);
    assert.match(profile, /<form[^>]*data-hike-edit[^>]*hidden>/, 'edit form waits for a click');
    assert.match(profile, /id="f-edit-hikedOn" name="hikedOn"/, 'own ids, same field names as on the route page');
    assert.match(profile, /data-password-form/);
    assert.match(profile, /name="currentPassword" type="password" autocomplete="current-password"/);
    assert.match(profile, /name="newPassword" type="password" autocomplete="new-password"/);
    assert.equal(new Set(profile.match(/id="[^"]+"/g)).size, profile.match(/id="[^"]+"/g).length, 'ids are unique');
    for (const html of [box, profile]) assert.ok(!html.includes('[['), 'no missing i18n keys');
    const data = JSON.parse(profile.match(/<script type="application\/json" id="my-data">(.*?)<\/script>/s)[1]);
    assert.equal(Object.keys(data.routes).length, RAW.routes.length);
    for (const k of ['edit', 'wrong_password', 'same_password']) assert.ok(data.labels[k], k);
    assert.equal(data.routes[ROUTE].url, `/${lang}/${lang === 'sl' ? 'poti' : 'routes'}/${ROUTE}/`);
  });
}

test('the language switcher maps moj-racun <-> my-account', () => {
  assert.equal(urlAccount('profile', 'sl'), '/sl/moj-racun/');
  assert.equal(alternate('/sl/moj-racun/', 'sl', 'en'), '/en/my-account/');
});
