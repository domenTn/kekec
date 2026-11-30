// Password hashing. Passwords are never stored or logged in plain text: only a salted
// scrypt hash is kept, in the self-describing form
//
//   scrypt$N$r$p$<salt, base64>$<hash, base64>
//
// Parameters travel with the hash, so they can be raised later without invalidating
// existing accounts. scrypt is in node:crypto, which keeps the project dependency-free.

import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);

// OWASP Password Storage Cheat Sheet: N=2^15, r=8, p=3 (about 32 MiB, ~100 ms).
const PARAMS = { N: 2 ** 15, r: 8, p: 3 };
const SALT_BYTES = 16;
const KEY_BYTES = 64;

// Node refuses to start scrypt above `maxmem` (default 32 MiB, which N=2^15, r=8 sits on).
const maxmemFor = ({ N, r }) => 256 * N * r;

export async function hashPassword(password, params = PARAMS) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const key = await scrypt(password.normalize('NFKC'), salt, KEY_BYTES,
    { ...params, maxmem: maxmemFor(params) });
  return ['scrypt', params.N, params.r, params.p, salt.toString('base64'), key.toString('base64')].join('$');
}

/** True only for a well-formed stored hash that matches. Never throws on bad input. */
export async function verifyPassword(password, stored) {
  const [scheme, N, r, p, salt, hash] = String(stored).split('$');
  if (scheme !== 'scrypt' || !hash) return false;
  const params = { N: Number(N), r: Number(r), p: Number(p) };
  if (![params.N, params.r, params.p].every(Number.isInteger)) return false;
  try {
    const expected = Buffer.from(hash, 'base64');
    const actual = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'),
      expected.length, { ...params, maxmem: maxmemFor(params) });
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

let dummy;
/**
 * Burns the same time as a real check. Login calls it for an unknown e-mail so that
 * response time does not reveal which addresses have an account.
 */
export async function verifyDummy(password) {
  dummy ??= await hashPassword('x');
  await verifyPassword(password, dummy);
}
