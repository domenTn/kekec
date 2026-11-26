// npm run db  ->  var/kekec.sql (and var/kekec.db where Node has node:sqlite, 22.5+)
//
// Builds the relational database from db/schema.sql: the guide data from data/*.json
// plus the accounts, saved routes, hike log and fitness profiles from the user store (var/db.json, or
// KEKEC_DB). Both files hold password hashes, so they are written with mode 0600 into
// var/, which is git-ignored.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { toRows, toSql } from './lib/sql-export.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VAR = path.join(ROOT, 'var');
const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, ...p), 'utf8'));

const raw = {
  mountains: readJson('data', 'mountains.json'),
  routes: readJson('data', 'routes.json'),
  trailheads: readJson('data', 'trailheads.json'),
  huts: readJson('data', 'huts.json')
};
const dicts = { sl: readJson('i18n', 'sl.json'), en: readJson('i18n', 'en.json') };
const storeFile = process.env.KEKEC_DB ?? path.join(VAR, 'db.json');
const users = fs.existsSync(storeFile) ? JSON.parse(fs.readFileSync(storeFile, 'utf8')) : null;

const { tables, freeApproachLabels } = toRows(raw, dicts, users);
const sql = toSql(fs.readFileSync(path.join(ROOT, 'db', 'schema.sql'), 'utf8'), tables);

fs.mkdirSync(VAR, { recursive: true });
const sqlFile = path.join(VAR, 'kekec.sql');
fs.writeFileSync(sqlFile, sql, { mode: 0o600 });
console.log(`${path.relative(ROOT, sqlFile)}  (${users ? path.relative(ROOT, storeFile) : 'no user store yet'})`);

const sqlite = await import('node:sqlite').catch(() => null);
if (!sqlite) {
  console.log('node:sqlite needs Node 22.5+. Load the file with:  sqlite3 var/kekec.db < var/kekec.sql');
  process.exit(0);
}

const dbFile = path.join(VAR, 'kekec.db');
fs.rmSync(dbFile, { force: true });
const db = new sqlite.DatabaseSync(dbFile);
db.exec(sql);
fs.chmodSync(dbFile, 0o600);

const broken = db.prepare('PRAGMA foreign_key_check').all();
console.log(`${path.relative(ROOT, dbFile)}\n`);
for (const table of Object.keys(tables)) {
  const { n } = db.prepare(`SELECT count(*) AS n FROM ${table}`).get();
  console.log(`  ${table.padEnd(16)} ${String(n).padStart(4)}`);
}
console.log(`\nforeign keys: ${broken.length ? `${broken.length} broken` : 'all valid'}`);
if (freeApproachLabels.length) {
  console.log(`approach_hut_id = NULL (approach ends at a place, not a hut): ${freeApproachLabels.join(', ')}`);
}
db.close();
if (broken.length) process.exit(1);
