"""Network-level KPIs for the strip at the top of the page. Each one is a figure with lineage (source table -> this query -> screen)."""
from datetime import datetime

import db
from lineage import LineageStore

NET = "NETWORK"


def _secs(a: str, b: str) -> float:
    return (datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds()


def compute(store: LineageStore) -> list[dict]:
    with db.connect() as con:
        inc = [dict(r) for r in con.execute("SELECT status, opened_at, closed_at FROM incidents")]
        acts = [r["status"] for r in con.execute("SELECT status FROM actions")]
        lessons = con.execute("SELECT COUNT(*) FROM lessons").fetchone()[0]
    restored = [i for i in inc if i["status"] == "Restored" and i["closed_at"]]
    mttr = sum(_secs(i["opened_at"], i["closed_at"]) for i in restored) / len(restored) if restored else 0.0
    yes = sum(s in ("approved", "done") for s in acts)
    decided = yes + sum(s == "rejected" for s in acts)
    rate = yes / decided * 100 if decided else 0.0
    rows = [
        ("incidents", "Incidents handled", "", len(inc), ("incidents",), True),
        ("restored", "Restored", "", len(restored), ("incidents",), True),
        ("mttr_s", "Avg. time to restore", "s", round(mttr, 0), ("incidents",), bool(restored)),
        ("approval_rate", "Actions approved", "%", round(rate, 0), ("actions",), bool(decided)),
        ("lessons", "Lessons learned", "", lessons, ("lessons",), True),
    ]
    out = []
    for key, label, unit, value, tables, has in rows:
        fid = store.register_custom(NET, f"kpi_{key}", label, unit, value, tables=tables)
        store.add_consumer(fid, "screen", "KPI strip")
        out.append({"figure_id": fid, "label": label, "unit": unit, "value": value, "has_data": has})
    return out
