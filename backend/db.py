"""SQLite schema + deterministic synthetic data for 12 Pune distribution transformers.

All data here is invented. The simulator (step 3) reads these tables; the agent
never reads numbers from anywhere else. Re-running seed() always gives the same data.
"""
import random
import sqlite3
from contextlib import contextmanager

import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS transformers (
  id TEXT PRIMARY KEY,            -- DT-01 .. DT-12
  name TEXT NOT NULL,
  area TEXT NOT NULL,
  kind TEXT NOT NULL,             -- residential | mixed | ev_hub | villas
  lat REAL NOT NULL, lng REAL NOT NULL,
  rating_kva REAL NOT NULL,
  feeder_id TEXT NOT NULL,
  feeder_km REAL NOT NULL,        -- length of the LV feeder
  feeder_r_ohm_km REAL NOT NULL,  -- resistance per km
  nominal_v REAL NOT NULL DEFAULT 230,
  base_tap_pct REAL NOT NULL DEFAULT 0   -- tap position, % of nominal
);
CREATE TABLE IF NOT EXISTS homes (
  id INTEGER PRIMARY KEY,
  dt_id TEXT NOT NULL REFERENCES transformers(id),
  phase TEXT NOT NULL CHECK (phase IN ('L1','L2','L3')),
  peak_kw REAL NOT NULL,
  feeder_pos REAL NOT NULL,       -- 0 = at transformer, 1 = end of feeder
  is_new INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS chargers (
  id INTEGER PRIMARY KEY,
  dt_id TEXT NOT NULL REFERENCES transformers(id),
  phase TEXT NOT NULL CHECK (phase IN ('L1','L2','L3')),
  kw REAL NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  staggered INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS weather (
  id INTEGER PRIMARY KEY CHECK (id = 1),   -- single live row
  outdoor_temp_c REAL NOT NULL,
  hour_of_day INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS readings (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL,
  dt_id TEXT NOT NULL,
  loading_pct REAL, top_oil_c REAL, hot_spot_c REAL, imbalance_pct REAL,
  end_voltage_v REAL, ambient_c REAL
);
CREATE TABLE IF NOT EXISTS incidents (
  id INTEGER PRIMARY KEY, dt_id TEXT NOT NULL, kind TEXT NOT NULL,
  status TEXT NOT NULL, opened_at TEXT NOT NULL, closed_at TEXT, summary TEXT
);
CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY, incident_id INTEGER, dt_id TEXT NOT NULL,
  kind TEXT NOT NULL, params TEXT, status TEXT NOT NULL,   -- pending|approved|rejected|done
  why TEXT, impact TEXT, reversible TEXT, confidence REAL,
  decided_at TEXT, reject_reason TEXT
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, actor TEXT NOT NULL,   -- system|agent|llm|human|simulator|activepieces
  step TEXT, event TEXT NOT NULL, detail TEXT
);
CREATE TABLE IF NOT EXISTS lineage (
  figure_id TEXT PRIMARY KEY, label TEXT, value REAL, unit TEXT,
  chain TEXT NOT NULL, created_at TEXT NOT NULL            -- chain = JSON list of nodes
);
CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY, incident_id INTEGER, dt_id TEXT NOT NULL, cause TEXT NOT NULL,
  action_kinds TEXT NOT NULL, before TEXT, after TEXT, restored INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mailbox (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, to_crew TEXT, subject TEXT,
  body TEXT, work_order_id TEXT, delivered_via TEXT         -- activepieces | mailbox
);
"""

# (id, name, area, kind, lat, lng, kVA, feeder_km, R ohm/km, baseline homes, charger count)
TRANSFORMERS = [
    ("DT-01", "Koregaon Park Lane 3",  "Koregaon Park", "residential", 18.5362, 73.8940, 500, 0.35, 0.30, 90, 1),
    ("DT-02", "Kothrud Depot Road",    "Kothrud",       "residential", 18.5074, 73.8077, 400, 0.40, 0.32, 80, 0),
    ("DT-03", "Baner High Street",     "Baner",         "mixed",       18.5590, 73.7868, 630, 0.38, 0.28, 110, 2),
    ("DT-04", "Wakad Villas North",    "Wakad",         "villas",      18.5985, 73.7600, 400, 0.85, 0.34, 70, 0),
    ("DT-05", "Viman Nagar Sector 2",  "Viman Nagar",   "residential", 18.5679, 73.9143, 500, 0.40, 0.30, 95, 1),
    ("DT-06", "Hadapsar Industrial",   "Hadapsar",      "mixed",       18.5089, 73.9260, 630, 0.45, 0.28, 100, 0),
    ("DT-07", "Aundh Market",          "Aundh",         "mixed",       18.5580, 73.8075, 500, 0.35, 0.30, 90, 1),
    ("DT-08", "Kharadi EV Charging Hub", "Kharadi",     "ev_hub",      18.5515, 73.9400, 800, 0.20, 0.26, 20, 12),
    ("DT-09", "Shivajinagar Clinic Block", "Shivajinagar", "mixed",    18.5308, 73.8475, 400, 0.30, 0.30, 70, 0),
    ("DT-10", "Magarpatta Block C",    "Magarpatta",    "residential", 18.5143, 73.9291, 630, 0.40, 0.28, 110, 2),
    ("DT-11", "Camp Main Street",      "Camp",          "mixed",       18.5160, 73.8780, 400, 0.30, 0.32, 75, 0),
    ("DT-12", "Hinjewadi Phase 1",     "Hinjewadi",     "residential", 18.5913, 73.7389, 500, 0.45, 0.30, 90, 1),
]

PHASES = ("L1", "L2", "L3")
SEED = 42


@contextmanager
def connect():
    con = sqlite3.connect(config.DB_PATH)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    try:
        yield con
        con.commit()
    finally:
        con.close()


def init_db() -> None:
    with connect() as con:
        con.executescript(SCHEMA)


def seed(reset: bool = True, keep_logs: bool = False) -> None:
    """Fill the tables with deterministic synthetic data. reset=True wipes the data tables first.

    keep_logs=True keeps audit_log / lineage / mailbox / incidents / actions (used by Reset in the UI)."""
    init_db()
    rng = random.Random(SEED)
    with connect() as con:
        if reset:
            tables = ["homes", "chargers", "transformers", "weather", "readings"]
            if not keep_logs:
                tables += ["incidents", "actions", "audit_log", "lineage", "mailbox", "lessons"]
            for t in tables:
                con.execute(f"DELETE FROM {t}")
        for (i, name, area, kind, lat, lng, kva, km, r, n_homes, n_chg) in TRANSFORMERS:
            con.execute(
                "INSERT INTO transformers (id,name,area,kind,lat,lng,rating_kva,feeder_id,feeder_km,feeder_r_ohm_km) "
                "VALUES (?,?,?,?,?,?,?,?,?,?)",
                (i, name, area, kind, lat, lng, kva, f"F-{i[3:]}", km, r))
            for h in range(n_homes):
                con.execute(
                    "INSERT INTO homes (dt_id,phase,peak_kw,feeder_pos) VALUES (?,?,?,?)",
                    (i, PHASES[h % 3], round(rng.uniform(1.2, 2.4), 2), round(rng.random(), 3)))
            for c in range(n_chg):
                # Baseline is balanced: chargers spread evenly across the three phases.
                con.execute(
                    "INSERT INTO chargers (dt_id,phase,kw) VALUES (?,?,?)",
                    (i, PHASES[c % 3], 22.0 if kind == "ev_hub" else 7.4))
        con.execute("INSERT INTO weather (id,outdoor_temp_c,hour_of_day) VALUES (1, 30, 19)")
        if not keep_logs:
            con.execute("INSERT INTO audit_log (ts,actor,event,detail) VALUES (datetime('now'),'system','seed','synthetic data loaded')")


if __name__ == "__main__":
    seed()
    with connect() as con:
        for t in ("transformers", "homes", "chargers"):
            print(t, con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0])
