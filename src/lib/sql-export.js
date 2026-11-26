// Turns the guide data (data/*.json) and the user store (var/db.json) into SQL rows for
// db/schema.sql. This is the bridge between today's JSON files and a real relational
// database: the output loads into SQLite as is, and every foreign key has to hold.

const q = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
};

const loc = (field, lang) => (field && typeof field === 'object' ? field[lang] ?? null : field ?? null);

/**
 * @param {object} raw    { mountains, routes, trailheads, huts } as read from data/
 * @param {object} dicts  { sl, en } i18n dictionaries (region names live there)
 * @param {object|null} users  the parsed user store, or null to leave the user tables empty
 * @returns {{ tables: Record<string, any[][]>, freeApproachLabels: string[] }}
 */
export function toRows(raw, dicts, users = null) {
  const hutIds = new Set(raw.huts.map(h => h.id));
  const freeApproachLabels = [];

  const tables = {
    region: Object.keys(dicts.sl)
      .filter(k => k.startsWith('region.'))
      .map(k => [k.slice('region.'.length), dicts.sl[k], dicts.en[k] ?? dicts.sl[k]]),

    hut: raw.huts.map(h => [
      h.id, h.name, h.elevation, ...h.coords, h.season?.from ?? null, h.season?.to ?? null,
      loc(h.note, 'sl'), loc(h.note, 'en')
    ]),

    trailhead: raw.trailheads.map(t => [
      t.id, t.name, t.elevation, t.region, ...t.coords, Boolean(t.coordsApprox),
      loc(t.parking, 'sl'), loc(t.parking, 'en'), loc(t.access, 'sl'), loc(t.access, 'en')
    ]),

    mountain: raw.mountains.map(m => [
      m.id, m.name, m.elevation, m.region, ...m.coords, Boolean(m.coordsApprox),
      loc(m.summary, 'sl'), loc(m.summary, 'en'),
      m.commonSection?.name ?? null, m.commonSection?.difficulty ?? null
    ]),

    mountain_hut: raw.mountains.flatMap(m => (m.hutIds ?? []).map(h => [m.id, h])),

    route: raw.routes.map(r => {
      // approachEndsAt is usually a hut id, sometimes a free label such as "vrh".
      let hut = r.approachEndsAt ?? null;
      if (hut && !hutIds.has(hut)) { freeApproachLabels.push(r.id); hut = null; }
      return [
        r.id, r.mountainId, r.trailheadId, hut, r.name, r.difficulty, r.approachDifficulty ?? null,
        Boolean(r.viaFerrata), r.gainM, r.distanceKm, r.timeUpMin, r.timeDownMin, r.shape,
        r.season.from, r.season.to, loc(r.description, 'sl'), loc(r.description, 'en'),
        r.verified.source, r.verified.date, r.verified.secondReader ?? null
      ];
    }),

    // Sessions are not exported: they are short-lived and only mean something to the server.
    user_account: (users?.users ?? []).map(u => [
      u.id, u.email, u.username, u.password_hash, u.preferred_lang, u.created_at
    ]),
    favourite_route: (users?.favourites ?? []).map(f => [f.user_id, f.route_id, f.saved_at]),
    hike_log: (users?.hikes ?? []).map(h => [h.id, h.user_id, h.route_id, h.hiked_on, h.duration_min, h.note]),
    fitness_profile: (users?.fitness ?? []).map(f => [
      f.user_id, f.frequency, f.max_gain_m, f.max_hours, f.experience, f.updated_at
    ])
  };

  return { tables, freeApproachLabels };
}

/** schema.sql followed by one INSERT per row, in one transaction. */
export function toSql(schema, tables) {
  const inserts = Object.entries(tables).flatMap(([table, rows]) =>
    rows.map(row => `INSERT INTO ${table} VALUES (${row.map(q).join(', ')});`));
  return `${schema.trim()}\n\nBEGIN;\n${inserts.join('\n')}\nCOMMIT;\n`;
}
