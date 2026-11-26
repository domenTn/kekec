-- Relacijska shema Kekec (SQLite / PostgreSQL-prijazen SQL).
-- Izpeljana iz ER-diagrama (db/er-diagram.mmd) in obstoječih podatkov v data/*.json.
-- Tabele od region do route so podatki vodnika (pridejo iz JSON datotek),
-- tabele user_account do hike_log so nove, za uporabniške račune.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------- podatki vodnika

CREATE TABLE region (
  id       TEXT PRIMARY KEY,               -- npr. 'julijske-alpe'
  name_sl  TEXT NOT NULL,
  name_en  TEXT NOT NULL
);

CREATE TABLE mountain (
  id            TEXT PRIMARY KEY,          -- slug, npr. 'triglav'
  name          TEXT NOT NULL,
  elevation_m   INTEGER NOT NULL CHECK (elevation_m > 0),
  region_id     TEXT NOT NULL REFERENCES region(id),
  lat           REAL NOT NULL,
  lon           REAL NOT NULL,
  coords_approx INTEGER NOT NULL DEFAULT 0 CHECK (coords_approx IN (0, 1)),
  summary_sl    TEXT NOT NULL,
  summary_en    TEXT,
  -- skupni odsek (commonSection): ima ga ena gora, zato so stolpci v tej tabeli
  common_section_name       TEXT,
  common_section_difficulty TEXT CHECK (common_section_difficulty IN
    ('lahka', 'zahtevna', 'zelo-zahtevna', 'brezpotje'))
);

CREATE TABLE trailhead (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  elevation_m  INTEGER NOT NULL,
  region_id    TEXT NOT NULL REFERENCES region(id),
  lat          REAL NOT NULL,
  lon          REAL NOT NULL,
  coords_approx INTEGER NOT NULL DEFAULT 0 CHECK (coords_approx IN (0, 1)),
  parking_sl   TEXT,
  parking_en   TEXT,
  access_sl    TEXT,
  access_en    TEXT
);

CREATE TABLE hut (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  elevation_m  INTEGER NOT NULL,
  lat          REAL NOT NULL,
  lon          REAL NOT NULL,
  season_from  INTEGER CHECK (season_from BETWEEN 1 AND 12),
  season_to    INTEGER CHECK (season_to BETWEEN 1 AND 12),
  note_sl      TEXT,
  note_en      TEXT
);

-- razmerje M:N: gora ima več koč, koča je lahko pri več gorah
CREATE TABLE mountain_hut (
  mountain_id TEXT NOT NULL REFERENCES mountain(id) ON DELETE CASCADE,
  hut_id      TEXT NOT NULL REFERENCES hut(id)      ON DELETE CASCADE,
  PRIMARY KEY (mountain_id, hut_id)
);

CREATE TABLE route (
  id                  TEXT PRIMARY KEY,
  mountain_id         TEXT NOT NULL REFERENCES mountain(id),
  trailhead_id        TEXT NOT NULL REFERENCES trailhead(id),
  approach_hut_id     TEXT REFERENCES hut(id),   -- koča, kjer se konča pristop (lahko NULL)
  name                TEXT NOT NULL,
  difficulty          TEXT NOT NULL CHECK (difficulty IN
    ('lahka', 'zahtevna', 'zelo-zahtevna', 'brezpotje')),
  approach_difficulty TEXT CHECK (approach_difficulty IN
    ('lahka', 'zahtevna', 'zelo-zahtevna', 'brezpotje')),
  via_ferrata         INTEGER NOT NULL DEFAULT 0 CHECK (via_ferrata IN (0, 1)),
  gain_m              INTEGER NOT NULL CHECK (gain_m >= 0),
  distance_km         REAL    NOT NULL CHECK (distance_km > 0),
  time_up_min         INTEGER NOT NULL CHECK (time_up_min > 0),
  time_down_min       INTEGER NOT NULL CHECK (time_down_min > 0),
  shape               TEXT NOT NULL CHECK (shape IN ('linijska', 'krozna')),
  season_from         INTEGER NOT NULL CHECK (season_from BETWEEN 1 AND 12),
  season_to           INTEGER NOT NULL CHECK (season_to BETWEEN 1 AND 12),
  description_sl      TEXT NOT NULL,
  description_en      TEXT,
  verified_source     TEXT NOT NULL,
  verified_on         TEXT NOT NULL,             -- ISO datum
  second_reader       TEXT                       -- NULL = ocena še ni pregledana
);

-- ---------------------------------------------------------------- uporabniški računi

CREATE TABLE user_account (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  email          TEXT NOT NULL UNIQUE,           -- shranjena z malimi črkami
  username       TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,                  -- scrypt$N$r$p$sol$hash, nikoli geslo
  preferred_lang TEXT NOT NULL DEFAULT 'sl' CHECK (preferred_lang IN ('sl', 'en')),
  created_at     TEXT NOT NULL
);

-- v bazi je samo SHA-256 žetona; sam žeton ima le brskalnik (piškotek)
CREATE TABLE session (
  id          TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);

-- razmerje M:N uporabnik : pot (shranjene poti)
CREATE TABLE favourite_route (
  user_id   INTEGER NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
  route_id  TEXT    NOT NULL REFERENCES route(id),
  saved_at  TEXT    NOT NULL,
  PRIMARY KEY (user_id, route_id)
);

-- dnevnik tur: uporabnik lahko isto pot opravi večkrat
CREATE TABLE hike_log (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
  route_id      TEXT    NOT NULL REFERENCES route(id),
  hiked_on      TEXT    NOT NULL,                -- ISO datum
  duration_min  INTEGER CHECK (duration_min > 0),
  note          TEXT
);

-- kondicijski profil: največ eden na uporabnika (razmerje 1:1), zato je user_id
-- hkrati primarni in tuji ključ. Vrednosti so iste kot v src/lib/fitness.js.
CREATE TABLE fitness_profile (
  user_id     INTEGER PRIMARY KEY REFERENCES user_account(id) ON DELETE CASCADE,
  frequency   TEXT    NOT NULL CHECK (frequency IN ('redko', 'mesecno', 'tedensko')),
  max_gain_m  INTEGER NOT NULL CHECK (max_gain_m IN (500, 1000, 1500, 2000)),
  max_hours   INTEGER NOT NULL CHECK (max_hours IN (3, 5, 8, 10)),
  experience  TEXT    NOT NULL CHECK (experience IN ('lahka', 'zahtevna', 'zelo-zahtevna')),
  updated_at  TEXT    NOT NULL
);

CREATE INDEX idx_route_mountain  ON route(mountain_id);
CREATE INDEX idx_session_user    ON session(user_id);
CREATE INDEX idx_hike_log_user   ON hike_log(user_id, hiked_on);
