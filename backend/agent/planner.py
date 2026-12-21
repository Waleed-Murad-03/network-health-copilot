"""Turns a diagnosis into concrete actions, applies approved ones, and proposes alternatives after a Reject.

Nothing here talks to an LLM: the plan comes from rules + simulator what-if runs.
"""
import json
from datetime import datetime, timezone

import db
from sim import model as m
from sim.engine import Simulator

FIELD_WORK = {"rephase_chargers", "tap_change", "escalate_to_engineer"}


def _busiest(sim: Simulator, dt: str) -> tuple[str, int, int]:
    c = sim.counts(dt)["chargers"]
    b = max(c, key=c.get)
    return b, c[b], sum(c.values())


def plan_actions(cause: str, f: dict, sim: Simulator, dt: str) -> list[dict]:
    """Return action specs (no ids yet) for a diagnosed cause."""
    specs: list[dict] = []
    if cause == "ev_phase_bunching":
        busy, n_busy, n_all = _busiest(sim, dt)
        specs.append({"kind": "stagger_charging", "args": {}, "field_work": False,
                      "title": f"Stagger EV charging sessions at {dt}",
                      "why": [f"{busy} holds {f['busiest_phase_charger_share_pct']}% of the chargers and phase imbalance is {f['imbalance_pct']}%",
                              f"Loading is {f['loading_pct']}% against the {m.LOADING_LIMIT_PCT:g}% limit",
                              "Staggering lowers how many sessions run at the same moment"],
                      "reversible": "Yes. Staggering can be switched off in the charge management system at any time."})
        n = max(1, n_busy // 3)
        for k in range(1, n_busy + 1):
            p = sim.what_if(dt, [("stagger_charging", {}), ("rephase_chargers", {"n": k})])
            if p["imbalance_pct"] < 20 and p["loading_pct"] < 85:
                n = k
                break
        else:
            n = max(1, n_busy // 2)
        specs.append({"kind": "rephase_chargers", "args": {"n": n}, "field_work": True,
                      "title": f"Work order: move {n} chargers from {busy} to the other two phases at {dt}",
                      "why": [f"Staggering fixes the peak, not the phase split ({f['imbalance_pct']}% imbalance)",
                              f"{busy} has {n_busy} of {n_all} chargers",
                              "Changes to the network wiring always need an engineer's approval"],
                      "reversible": "Yes. The chargers can be moved back with a second work order."})
    elif cause == "tap_not_adjusted":
        delta = 5.0
        for d in (2.5, 5.0):
            if sim.what_if(dt, [("tap_change", {"delta_pct": d})])["min_voltage_v"] >= m.VOLTAGE_FLOOR_V + 2:
                delta = d
                break
        specs.append({"kind": "tap_change", "args": {"delta_pct": delta}, "field_work": True,
                      "title": f"Work order: raise the tap by +{delta}% at {dt} and run a low-voltage survey",
                      "why": [f"Lowest end-of-feeder voltage is {f['min_voltage_v']} V, {f['shortfall_v']} V under the {m.VOLTAGE_FLOOR_V:g} V floor",
                              f"{f['new_homes']} new houses were connected while the tap stayed at {f['tap_pct']}%",
                              f"Loading is only {f['loading_pct']}%, so only the tap can fix this"],
                      "reversible": "Yes. The tap can be lowered again with another work order."})
    elif cause == "high_ambient_heat" and sim.counts(dt)["chargers"] and sum(sim.counts(dt)["chargers"].values()):
        specs.append({"kind": "stagger_charging", "args": {}, "field_work": False,
                      "title": f"Stagger EV charging sessions at {dt}",
                      "why": [f"It is {f['outdoor_temp_c']} °C outside and top-oil is {f['top_oil_c']} °C against the {f['alarm_c']:g} °C alarm",
                              "Less charging at once means less heat to shed"],
                      "reversible": "Yes. Staggering can be switched off at any time."})
    else:
        specs.append(_escalation(dt, f"Loading is {f.get('loading_pct')}% and no automatic action is safe", f))
    return specs


def _escalation(dt: str, reason: str, f: dict | None = None) -> dict:
    return {"kind": "escalate_to_engineer", "args": {}, "field_work": True,
            "title": f"Ask the duty engineer for a capacity review at {dt} (no network change)",
            "why": [reason, "No approved action can safely fix this on its own"],
            "reversible": "Nothing on the network is changed."}


def alternatives(rejected: dict, sim: Simulator, dt: str) -> list[dict]:
    """One round of re-planning after a Reject. Returns [] when there is nothing left to try."""
    kind, f = rejected["kind"], {}
    if kind == "stagger_charging":
        busy, n_busy, n_all = _busiest(sim, dt)
        for k in range(1, n_busy + 1):
            p = sim.what_if(dt, [("rephase_chargers", {"n": k})])
            if p["loading_pct"] < m.LOADING_LIMIT_PCT and p["top_oil_c"] < m.TOP_OIL_ALARM_C:
                return [{"kind": "rephase_chargers", "args": {"n": k}, "field_work": True,
                         "title": f"Work order: move {k} chargers from {busy} to the other two phases at {dt} (instead of staggering)",
                         "why": ["You rejected staggering, so the phase split is fixed with wiring changes alone",
                                 f"{busy} has {n_busy} of {n_all} chargers"],
                         "reversible": "Yes. The chargers can be moved back with a second work order."}]
    if kind == "rephase_chargers":
        for factor in (0.8, 0.7, 0.6):
            p = sim.what_if(dt, [("cap_charger_power", {"factor": factor})])
            if p["loading_pct"] < m.LOADING_LIMIT_PCT and p["top_oil_c"] < m.TOP_OIL_ALARM_C:
                pct = round(factor * 100)
                return [{"kind": "cap_charger_power", "args": {"factor": factor}, "field_work": False,
                         "title": f"Limit each charger at {dt} to {pct}% of its power",
                         "why": ["You rejected the re-phasing work order, so this needs no field work",
                                 "A lower power limit brings the peak under the transformer rating"],
                         "reversible": "Yes. The power limit can be restored in the charge management system."}]
    if kind in ("tap_change", "cap_charger_power", "stagger_charging", "rephase_chargers"):
        return [_escalation(dt, "The recommended fix was rejected and no safe alternative is left")]
    return []


# ---------------- storage ----------------
def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def insert_action(con, incident_id: int, dt: str, spec: dict, rnd: int, status: str = "pending") -> int:
    meta = {"args": spec["args"], "title": spec["title"], "field_work": spec["field_work"], "round": rnd,
            "predicted": spec.get("predicted", {}), "confidence_fig": spec.get("confidence_fig")}
    cur = con.execute(
        "INSERT INTO actions (incident_id,dt_id,kind,params,status,why,impact,reversible,confidence) VALUES (?,?,?,?,?,?,?,?,?)",
        (incident_id, dt, spec["kind"], json.dumps(meta), status, json.dumps(spec["why"]), spec.get("impact", ""),
         spec["reversible"], (spec.get("confidence_fig") or {}).get("value")))
    return cur.lastrowid


def view(row) -> dict:
    meta = json.loads(row["params"] or "{}")
    return {"id": row["id"], "incident_id": row["incident_id"], "dt_id": row["dt_id"], "kind": row["kind"], "status": row["status"],
            "title": meta.get("title"), "args": meta.get("args", {}), "field_work": meta.get("field_work", False), "round": meta.get("round", 0),
            "predicted": meta.get("predicted", {}), "confidence": meta.get("confidence_fig"), "work_order": meta.get("work_order"), "notified_via": meta.get("notified_via"), "handled": meta.get("handled", False),
            "why": json.loads(row["why"] or "[]"), "impact": row["impact"], "reversible": row["reversible"],
            "reject_reason": row["reject_reason"], "decided_at": row["decided_at"]}


def list_actions(incident_id: int) -> list[dict]:
    with db.connect() as con:
        return [view(r) for r in con.execute("SELECT * FROM actions WHERE incident_id=? ORDER BY id", (incident_id,))]


def pending_count(incident_id: int) -> int:
    with db.connect() as con:
        return con.execute("SELECT COUNT(*) FROM actions WHERE incident_id=? AND status='pending'", (incident_id,)).fetchone()[0]


def set_status(action_id: int, status: str, reason: str | None = None, extra_meta: dict | None = None) -> None:
    with db.connect() as con:
        row = con.execute("SELECT params FROM actions WHERE id=?", (action_id,)).fetchone()
        meta = json.loads(row["params"])
        meta.update(extra_meta or {})
        con.execute("UPDATE actions SET status=?, reject_reason=COALESCE(?,reject_reason), decided_at=COALESCE(decided_at,?), params=? WHERE id=?",
                    (status, reason, _now(), json.dumps(meta), action_id))


def apply_effect(sim: Simulator, dt: str, kind: str, args: dict) -> None:
    """The ONLY place an action changes the simulator. Called only after a human approved it."""
    if kind == "stagger_charging":
        sim.stagger_charging(dt)
    elif kind == "rephase_chargers":
        sim.rephase_chargers(dt, int(args["n"]))
    elif kind == "tap_change":
        sim.tap_change(dt, float(args["delta_pct"]))
    elif kind == "cap_charger_power":
        sim.cap_charger_power(dt, float(args["factor"]))
    # escalate_to_engineer: no simulator change by design


# ---------- learning: what worked before ----------
def save_lesson(incident_id: int, dt: str, cause: str, kinds: list[str], before: dict, after: dict, restored: bool) -> int:
    from datetime import datetime, timezone
    with db.connect() as con:
        return con.execute("INSERT INTO lessons (incident_id,dt_id,cause,action_kinds,before,after,restored,created_at) VALUES (?,?,?,?,?,?,?,?)",
                           (incident_id, dt, cause, json.dumps(sorted(kinds)), json.dumps(before), json.dumps(after), int(restored),
                            datetime.now(timezone.utc).isoformat(timespec="seconds"))).lastrowid


def lesson_stats(cause: str, kind: str) -> tuple[int, int]:
    """(times it restored the transformer, times it was tried) for this cause and action kind."""
    with db.connect() as con:
        rows = con.execute("SELECT action_kinds, restored FROM lessons WHERE cause=?", (cause,)).fetchall()
    used = [r for r in rows if kind in json.loads(r["action_kinds"])]
    return sum(r["restored"] for r in used), len(used)


def close_incident(incident_id: int, status: str, summary: str) -> None:
    from datetime import datetime, timezone
    closed = datetime.now(timezone.utc).isoformat(timespec="seconds") if status in ("Restored", "Escalated") else None
    with db.connect() as con:
        con.execute("UPDATE incidents SET status=?, closed_at=?, summary=? WHERE id=?", (status, closed, summary, incident_id))
