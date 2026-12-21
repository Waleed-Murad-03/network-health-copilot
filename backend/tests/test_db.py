import sqlite3
import pytest
import config
import db


@pytest.fixture()
def seeded(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", str(tmp_path / "t.db"))
    db.seed()
    return db


def count(table):
    with db.connect() as con:
        return con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]


def test_twelve_transformers(seeded):
    assert count("transformers") == 12


def test_ev_hub_has_12_chargers_balanced(seeded):
    with db.connect() as con:
        rows = con.execute("SELECT phase, COUNT(*) n FROM chargers WHERE dt_id='DT-08' GROUP BY phase").fetchall()
    assert {r["phase"]: r["n"] for r in rows} == {"L1": 4, "L2": 4, "L3": 4}


def test_seed_is_deterministic(tmp_path, monkeypatch):
    out = []
    for n in (1, 2):
        monkeypatch.setattr(config, "DB_PATH", str(tmp_path / f"{n}.db"))
        db.seed()
        with db.connect() as con:
            out.append([tuple(r) for r in con.execute("SELECT peak_kw, feeder_pos FROM homes ORDER BY id")])
    assert out[0] == out[1]


def test_dt04_has_longest_feeder(seeded):
    with db.connect() as con:
        top = con.execute("SELECT id FROM transformers ORDER BY feeder_km DESC LIMIT 1").fetchone()["id"]
    assert top == "DT-04"


def test_baseline_not_overloaded(seeded):
    with db.connect() as con:
        for t in con.execute("SELECT * FROM transformers"):
            kw = con.execute("SELECT COALESCE(SUM(peak_kw),0) FROM homes WHERE dt_id=?", (t["id"],)).fetchone()[0]
            kw += con.execute("SELECT COALESCE(SUM(kw),0) FROM chargers WHERE dt_id=?", (t["id"],)).fetchone()[0]
            assert kw / 0.95 / t["rating_kva"] < 0.9, t["id"]
