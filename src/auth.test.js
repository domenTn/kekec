import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

import { hashPassword, verifyPassword } from './auth/passwords.js';
import { openStore } from './auth/store.js';
import { createApi } from './auth/api.js';
import { validateRegistration } from './auth/validate.js';
import { Report } from './lib/report.js';
import { createI18n } from './lib/i18n.js';
import { alternate, urlAccount } from './lib/paths.js';
import { loginPage, registerPage } from './render/pages-account.js';

const PASSWORD = 'dolgo-geslo-za-test';
const good = (over = {}) => ({
  email: 'ana@example.com', username: 'ana', password: PASSWORD, passwordConfirm: PASSWORD, ...over
});

// --------------------------------------------------------------------------
// Passwords: never stored as text.
// --------------------------------------------------------------------------

test('a stored hash does not contain the password and is salted', async () => {
  const a = await hashPassword(PASSWORD);
  const b = await hashPassword(PASSWORD);
  assert.match(a, /^scrypt\$\d+\$\d+\$\d+\$/);
  assert.ok(!a.includes(PASSWORD));
  assert.notEqual(a, b, 'same password, different salt, different hash');
});

test('verifyPassword accepts the right password and rejects everything else', async () => {
  const h = await hashPassword(PASSWORD);
  assert.equal(await verifyPassword(PASSWORD, h), true);
  assert.equal(await verifyPassword(PASSWORD + 'x', h), false);
  assert.equal(await verifyPassword(PASSWORD, 'not-a-hash'), false);
  assert.equal(await verifyPassword(PASSWORD, 'scrypt$x$y$z$AAAA$AAAA'), false);
  assert.equal(await verifyPassword(PASSWORD, ''), false);
});

// --------------------------------------------------------------------------
// Input rules
// --------------------------------------------------------------------------

test('registration input rules', () => {
  assert.equal(validateRegistration(good()), null);
  assert.deepEqual(validateRegistration(good({ email: 'ana@' })), { error: 'invalid_email', field: 'email' });
  assert.deepEqual(validateRegistration(good({ username: 'an' })), { error: 'invalid_username', field: 'username' });
  assert.deepEqual(validateRegistration(good({ username: 'a b c' })), { error: 'invalid_username', field: 'username' });
  assert.deepEqual(validateRegistration(good({ password: 'kratko', passwordConfirm: 'kratko' })), { error: 'weak_password', field: 'password' });
  assert.deepEqual(validateRegistration(good({ passwordConfirm: 'drugo-geslo-123' })), { error: 'password_mismatch', field: 'passwordConfirm' });
  assert.deepEqual(validateRegistration(good({ password: 42 })), { error: 'weak_password', field: 'password' });
});

// --------------------------------------------------------------------------
// The API, over real HTTP on an ephemeral port.
// --------------------------------------------------------------------------

async function withServer(fn, { file = null } = {}) {
  const store = openStore(file);
  const api = createApi({ store });
  const server = http.createServer(async (req, res) => {
    if (!(await api(req, res))) { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method, headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie') };
  };
  try { await fn({ call, store, base }); } finally { server.close(); }
}

const cookieOf = (setCookie) => setCookie.split(';')[0];

test('register creates an account, hashes the password and signs the user in', async () => {
  await withServer(async ({ call, store }) => {
    const res = await call('POST', '/api/register', good());
    assert.equal(res.status, 201);
    const { since, ...user } = res.body.user;
    assert.deepEqual(user, { username: 'ana', email: 'ana@example.com', lang: 'sl' });
    assert.match(since, /^\d{4}-\d{2}-\d{2}$/, 'account creation date, no time of day');
    assert.match(res.cookie, /HttpOnly/);
    assert.match(res.cookie, /SameSite=Lax/);

    const stored = store.findUserByEmail('ana@example.com');
    assert.match(stored.password_hash, /^scrypt\$/);
    assert.ok(!JSON.stringify(stored).includes(PASSWORD), 'no plain text anywhere in the record');
    assert.ok(!('password' in stored));

    const me = await call('GET', '/api/me', undefined, { cookie: cookieOf(res.cookie) });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.username, 'ana');
  });
});

test('the session id in the store is a hash of the cookie token, not the token', async () => {
  await withServer(async ({ call, store }) => {
    const res = await call('POST', '/api/register', good());
    const token = cookieOf(res.cookie).split('=')[1];
    assert.equal(store.findSession(token, new Date()), undefined);
  });
});

test('register rejects bad input, and a duplicate e-mail or username (any case)', async () => {
  await withServer(async ({ call }) => {
    assert.equal((await call('POST', '/api/register', good({ password: 'kratko', passwordConfirm: 'kratko' }))).body.error, 'weak_password');
    assert.equal((await call('POST', '/api/register', good())).status, 201);
    const dupMail = await call('POST', '/api/register', good({ email: 'ANA@example.com', username: 'druga' }));
    assert.equal(dupMail.status, 409);
    assert.equal(dupMail.body.error, 'email_taken');
    const dupName = await call('POST', '/api/register', good({ email: 'b@example.com', username: 'ANA' }));
    assert.equal(dupName.status, 409);
    assert.equal(dupName.body.error, 'username_taken');
  });
});

test('login: right password signs in; unknown e-mail and wrong password look identical', async () => {
  await withServer(async ({ call }) => {
    await call('POST', '/api/register', good());

    const ok = await call('POST', '/api/login', { email: 'Ana@Example.com', password: PASSWORD });
    assert.equal(ok.status, 200);
    assert.ok(ok.cookie);

    const wrong = await call('POST', '/api/login', { email: 'ana@example.com', password: 'napacno-geslo-123' });
    const unknown = await call('POST', '/api/login', { email: 'nihce@example.com', password: 'napacno-geslo-123' });
    assert.equal(wrong.status, 401);
    assert.deepEqual(wrong.body, unknown.body, 'must not reveal which addresses have an account');
    assert.equal(wrong.cookie, null);
  });
});

test('logout ends the session', async () => {
  await withServer(async ({ call }) => {
    const reg = await call('POST', '/api/register', good());
    const cookie = cookieOf(reg.cookie);
    const out = await call('POST', '/api/logout', {}, { cookie });
    assert.equal(out.status, 200);
    assert.match(out.cookie, /Max-Age=0/);
    assert.equal((await call('GET', '/api/me', undefined, { cookie })).status, 401);
  });
});

test('/api/me without a cookie, and with a forged one, is 401', async () => {
  await withServer(async ({ call }) => {
    assert.equal((await call('GET', '/api/me')).status, 401);
    assert.equal((await call('GET', '/api/me', undefined, { cookie: 'kekec_sid=forged' })).status, 401);
  });
});

test('too many failed logins are throttled', async () => {
  await withServer(async ({ call }) => {
    await call('POST', '/api/register', good());
    for (let i = 0; i < 10; i++) {
      assert.equal((await call('POST', '/api/login', { email: 'ana@example.com', password: 'napacno-geslo-123' })).status, 401);
    }
    const blocked = await call('POST', '/api/login', { email: 'ana@example.com', password: PASSWORD });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error, 'too_many_requests');
  });
});

// --------------------------------------------------------------------------
// Changing the password (Moj račun)
// --------------------------------------------------------------------------

const NEW_PASSWORD = 'novo-dolgo-geslo-2026';
const change = (over = {}) => ({
  currentPassword: PASSWORD, newPassword: NEW_PASSWORD, newPasswordConfirm: NEW_PASSWORD, ...over
});

test('password change: needs a session, the right current password and a valid new one', async () => {
  await withServer(async ({ call }) => {
    const cookie = cookieOf((await call('POST', '/api/register', good())).cookie);
    assert.equal((await call('POST', '/api/password', change())).status, 401, 'no session');

    const err = async (over) => {
      const r = await call('POST', '/api/password', change(over), { cookie });
      return [r.status, r.body.error, r.body.field];
    };
    assert.deepEqual(await err({ currentPassword: 'napacno-geslo-123' }), [400, 'wrong_password', 'currentPassword']);
    assert.deepEqual(await err({ newPassword: 'kratko', newPasswordConfirm: 'kratko' }), [400, 'weak_password', 'newPassword']);
    assert.deepEqual(await err({ newPasswordConfirm: 'drugo-dolgo-geslo' }), [400, 'password_mismatch', 'newPasswordConfirm']);
    assert.deepEqual(await err({ newPassword: PASSWORD, newPasswordConfirm: PASSWORD }), [400, 'same_password', 'newPassword']);

    // None of the refused attempts changed anything.
    assert.equal((await call('POST', '/api/login', { email: 'ana@example.com', password: PASSWORD })).status, 200);
  });
});

test('password change: the new password works, the old one not, other devices are signed out', async () => {
  await withServer(async ({ call, store }) => {
    const here = cookieOf((await call('POST', '/api/register', good())).cookie);
    const phone = cookieOf((await call('POST', '/api/login', { email: 'ana@example.com', password: PASSWORD })).cookie);

    const res = await call('POST', '/api/password', change(), { cookie: here });
    assert.equal(res.status, 200);
    assert.ok(!JSON.stringify(store.findUserByEmail('ana@example.com')).includes(NEW_PASSWORD), 'stored as a hash only');

    assert.equal((await call('GET', '/api/me', undefined, { cookie: here })).status, 200, 'this device stays signed in');
    assert.equal((await call('GET', '/api/me', undefined, { cookie: phone })).status, 401, 'the other one is signed out');

    assert.equal((await call('POST', '/api/login', { email: 'ana@example.com', password: PASSWORD })).status, 401);
    assert.equal((await call('POST', '/api/login', { email: 'ana@example.com', password: NEW_PASSWORD })).status, 200);
  });
});

test('password change: guessing the current password is throttled per account', async () => {
  await withServer(async ({ call }) => {
    const cookie = cookieOf((await call('POST', '/api/register', good())).cookie);
    for (let i = 0; i < 10; i++) {
      assert.equal((await call('POST', '/api/password', change({ currentPassword: `ugibam-${i}-geslo` }), { cookie })).status, 400);
    }
    const blocked = await call('POST', '/api/password', change(), { cookie });
    assert.deepEqual([blocked.status, blocked.body.error], [429, 'too_many_requests']);
  });
});

test('transport rules: foreign origin, wrong content type, malformed body, unknown route', async () => {
  await withServer(async ({ call, base }) => {
    const foreign = await call('POST', '/api/login', { email: 'a@b.si', password: 'x' }, { origin: 'https://evil.example' });
    assert.equal(foreign.status, 403);
    const garbage = await call('POST', '/api/login', { email: 'a@b.si', password: 'x' }, { origin: 'ht!tp://' });
    assert.equal(garbage.status, 403);

    const text = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
    assert.equal(text.status, 415);
    const broken = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' });
    assert.equal(broken.status, 400);
    assert.equal((await call('GET', '/api/nothing')).status, 404);
  });
});

test('an HTML form post (urlencoded) is accepted too', async () => {
  await withServer(async ({ base }) => {
    const res = await fetch(base + '/api/register', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...good(), lang: 'en' })
    });
    assert.equal(res.status, 201);
    assert.equal((await res.json()).user.lang, 'en');
  });
});

test('accounts survive a restart; the file is private and has no plain-text password', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kekec-'));
  const file = path.join(dir, 'db.json');
  try {
    await withServer(async ({ call }) => { await call('POST', '/api/register', good()); }, { file });

    const raw = fs.readFileSync(file, 'utf8');
    assert.ok(!raw.includes(PASSWORD));
    assert.match(raw, /scrypt\$/);
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);

    await withServer(async ({ call }) => {
      assert.equal((await call('POST', '/api/login', { email: 'ana@example.com', password: PASSWORD })).status, 200);
    }, { file });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --------------------------------------------------------------------------
// The forms
// --------------------------------------------------------------------------

const DICTS = {
  sl: JSON.parse(fs.readFileSync(new URL('../i18n/sl.json', import.meta.url), 'utf8')),
  en: JSON.parse(fs.readFileSync(new URL('../i18n/en.json', import.meta.url), 'utf8'))
};

for (const lang of ['sl', 'en']) {
  test(`${lang}: the forms post to the API and never put a password in a text field`, () => {
    const i18n = createI18n(lang, DICTS, new Report());
    const login = loginPage({ i18n });
    const register = registerPage({ i18n });
    assert.match(login, /action="\/api\/login"/);
    assert.match(register, /action="\/api\/register"/);
    for (const html of [login, register]) {
      for (const m of html.matchAll(/<input[^>]*name="(password|passwordConfirm)"[^>]*>/g)) {
        assert.match(m[0], /type="password"/);
      }
      assert.ok(!html.includes('[['), 'no missing i18n key placeholders');
    }
    assert.match(register, /autocomplete="new-password"/);
    assert.match(login, /autocomplete="current-password"/);
  });
}

test('the language switcher maps prijava <-> login and registracija <-> register', () => {
  assert.equal(alternate(urlAccount('login', 'sl'), 'sl', 'en'), '/en/login/');
  assert.equal(alternate(urlAccount('register', 'en'), 'en', 'sl'), '/sl/registracija/');
});
