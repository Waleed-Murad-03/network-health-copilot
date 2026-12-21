"""Simulator engine: reads the tables, applies causes/actions, returns state.

The database is the single source of truth. Nothing here calls an LLM.
"""
import random

import db
from sim import model as m


class Simulator:
    def __init__(self):
        db.init_db()
        self.oil: dict[str, float] = {}   # lagged top-oil temperature per transformer

    # ---------- causes (what the user changes in the control panel) ----------
    def add_chargers(self, dt_id: str, phase: str, n: int, kw: float = 22.0) -> None:
        with db.connect() as con:
            con.executemany("INSERT INTO chargers (dt_id,phase,kw) VALUES (?,?,?)", [(dt_id, phase, kw)] * n)

    def set_outdoor_temp(self, temp_c: float) -> None:
        with db.connect() as con:
            con.execute("UPDATE weather SET outdoor_temp_c=? WHERE id=1", (temp_c,))

    def set_hour(self, hour: int) -> None:
        with db.connect() as con:
            con.execute("UPDATE weather SET hour_of_day=? WHERE id=1", (hour,))

    def add_houses(self, dt_id: str, n: int) -> None:
        """New houses connect toward the far end of the feeder (position 0.6 to 1.0)."""
        rng = random.Random(1000 + n)
        with db.connect() as con:
            start = con.execute("SELECT COUNT(*) FROM homes WHERE dt_id=? AND phase='L1'", (dt_id,)).fetchone()[0]
            for i in range(n):
                con.execute("INSERT INTO homes (dt_id,phase,peak_kw,feeder_pos,is_new) VALUES (?,?,?,?,1)",
                            (dt_id, m.PHASES[(start + i) % 3], round(rng.uniform(1.8, 2.8), 2), round(rng.uniform(0.6, 1.0), 3)))

    # ---------- actions (only run after a human approves) ----------
    def stagger_charging(self, dt_id: str) -> None:
        with db.connect() as con:
            con.execute("UPDATE chargers SET staggered=1 WHERE dt_id=?", (dt_id,))

    def rephase_chargers(self, dt_id: str, n: int) -> int:
        """Move n chargers off the busiest phase onto the other two (alternating). Returns how many moved."""
        with db.connect() as con:
            rows = con.execute("SELECT phase, COUNT(*) c FROM chargers WHERE dt_id=? GROUP BY phase ORDER BY c DESC", (dt_id,)).fetchall()
            if not rows:
                return 0
            busy = rows[0]["phase"]
            targets = [p for p in m.PHASES if p != busy]
            ids = [r["id"] for r in con.execute("SELECT id FROM chargers WHERE dt_id=? AND phase=? LIMIT ?", (dt_id, busy, n))]
            for i, cid in enumerate(ids):
                con.execute("UPDATE chargers SET phase=? WHERE id=?", (targets[i % 2], cid))
            return len(ids)

    def tap_change(self, dt_id: str, delta_pct: float) -> float:
        with db.connect() as con:
            con.execute("UPDATE transformers SET base_tap_pct = base_tap_pct + ? WHERE id=?", (delta_pct, dt_id))
            return con.execute("SELECT base_tap_pct FROM transformers WHERE id=?", (dt_id,)).fetchone()[0]

    def reset(self) -> None:
        db.seed(keep_logs=True)
        self.oil.clear()

    # ---------- reading state ----------
    def _inputs(self, con, dt_id):
        t = con.execute("SELECT * FROM transformers WHERE id=?", (dt_id,)).fetchone()
        homes = [dict(r) for r in con.execute("SELECT * FROM homes WHERE dt_id=?", (dt_id,))]
        chargers = [dict(r) for r in con.execute("SELECT * FROM chargers WHERE dt_id=?", (dt_id,))]
        w = con.execute("SELECT * FROM weather WHERE id=1").fetchone()
        return t, homes, chargers, w

    def state(self, dt_id: str, settled: bool = False) -> dict:
        """Full calculated state of one transformer. settled=True skips the thermal lag."""
        with db.connect() as con:
            t, homes, chargers, w = self._inputs(con, dt_id)
        return self._compute(dt_id, dict(t), homes, chargers, dict(w), settled)

    def _compute(self, dt_id, t, homes, chargers, w, settled: bool = False, predict: bool = False) -> dict:
        hour, temp = w["hour_of_day"], w["outdoor_temp_c"]
        loads = m.phase_loads(homes, chargers, hour, temp)
        loading = m.loading_pct(loads, t["rating_kva"])
        steady = m.top_oil_steady_c(loading, temp)
        if predict:
            oil = steady                      # what-if: always the settled value, never touches the live lag
        else:
            if settled or dt_id not in self.oil:
                self.oil[dt_id] = steady
            oil = self.oil[dt_id]
        hot = m.hot_spot_c(oil, loading)
        pos_loads = {p: [] for p in m.PHASES}
        for h in homes:
            pos_loads[h["phase"]].append((m.home_kw(h["peak_kw"], hour, temp), h["feeder_pos"]))
        for c in chargers:
            pos_loads[c["phase"]].append((m.charger_kw(c["kw"], bool(c["active"]), bool(c["staggered"]), hour), 0.1))
        volts = m.end_feeder_voltage(pos_loads, t["base_tap_pct"], loading, t["feeder_km"], t["feeder_r_ohm_km"], t["nominal_v"])
        vmin = min(volts.values())
        return {
            "id": dt_id, "name": t["name"], "area": t["area"], "lat": t["lat"], "lng": t["lng"],
            "rating_kva": t["rating_kva"], "tap_pct": t["base_tap_pct"],
            "phase_kw": {p: round(v, 1) for p, v in loads.items()},
            "loading_pct": round(loading, 1), "imbalance_pct": round(m.imbalance_pct(loads), 1),
            "top_oil_c": round(oil, 1), "top_oil_target_c": round(steady, 1),
            "hot_spot_c": round(hot, 1), "ageing_factor": round(m.ageing_factor(hot), 2),
            "end_voltage_v": {p: round(v, 1) for p, v in volts.items()}, "min_voltage_v": round(vmin, 1),
            "outdoor_temp_c": temp, "hour": hour,
            "n_homes": len(homes), "n_chargers": len(chargers),
            "status": m.status(loading, oil, vmin),
        }

    # ---------- what-if: apply actions to a COPY of the data and recompute (nothing is saved) ----------
    def what_if(self, dt_id: str, actions: list[tuple[str, dict]]) -> dict:
        with db.connect() as con:
            t, homes, chargers, w = self._inputs(con, dt_id)
        t, w = dict(t), dict(w)
        for kind, params in actions:
            if kind == "stagger_charging":
                for c in chargers:
                    c["staggered"] = 1
            elif kind == "rephase_chargers":
                counts = {p: sum(1 for c in chargers if c["phase"] == p) for p in m.PHASES}
                busy = max(counts, key=counts.get)
                targets = [p for p in m.PHASES if p != busy]
                moved = [c for c in chargers if c["phase"] == busy][: int(params["n"])]
                for i, c in enumerate(moved):
                    c["phase"] = targets[i % 2]
            elif kind == "tap_change":
                t["base_tap_pct"] += float(params["delta_pct"])
            elif kind == "cap_charger_power":
                for c in chargers:
                    c["kw"] = c["kw"] * float(params["factor"])
        return self._compute(dt_id, t, homes, chargers, w, predict=True)

    def cap_charger_power(self, dt_id: str, factor: float) -> None:
        """Lower every charger's power limit at this transformer (within charging-policy limits)."""
        with db.connect() as con:
            con.execute("UPDATE chargers SET kw = kw * ? WHERE dt_id=?", (factor, dt_id))

    def counts(self, dt_id: str) -> dict:
        """Plain counts from the tables: chargers per phase, new homes, feeder length."""
        with db.connect() as con:
            ch = {p: con.execute("SELECT COUNT(*) FROM chargers WHERE dt_id=? AND phase=?", (dt_id, p)).fetchone()[0] for p in m.PHASES}
            new_homes = con.execute("SELECT COUNT(*) FROM homes WHERE dt_id=? AND is_new=1", (dt_id,)).fetchone()[0]
            km = con.execute("SELECT feeder_km FROM transformers WHERE id=?", (dt_id,)).fetchone()[0]
        return {"chargers": ch, "new_homes": new_homes, "feeder_km": km}

    def all_states(self, settled: bool = False) -> list[dict]:
        with db.connect() as con:
            ids = [r["id"] for r in con.execute("SELECT id FROM transformers ORDER BY id")]
        return [self.state(i, settled) for i in ids]

    def tick(self, dt_s: float = 1.0) -> None:
        """Advance the thermal lag by dt_s seconds."""
        for s in self.all_states():
            self.oil[s["id"]] = m.step_temperature(self.oil[s["id"]], s["top_oil_target_c"], dt_s)
