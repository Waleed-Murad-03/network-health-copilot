"""Data lineage: where does every number on screen come from?

A figure's lineage is a small graph:
    source table(s) -> simulator function(s) -> tool call -> agent step -> screen widget

- @traced registers each simulator function with the tables it reads and the functions it uses.
- LineageStore turns a metric (e.g. loading_pct of DT-08) into a graph by walking that registry,
  then adds the tool / agent / screen nodes that consumed the figure.
- The figure id is stable ("DT-08:loading_pct"), so the UI can hover any number and ask the API.
"""
import json
from datetime import datetime, timezone

# ---- registry of simulator functions (filled by @traced at import time) ----
FUNCS: dict[str, dict] = {}


def traced(reads: tuple[str, ...] = (), uses: tuple[str, ...] = ()):
    """Mark a simulator function as part of the lineage graph."""
    def deco(fn):
        doc = (fn.__doc__ or "").strip().split("\n")[0]
        FUNCS[fn.__name__] = {"reads": list(reads), "uses": list(uses), "doc": doc}
        fn.__lineage__ = FUNCS[fn.__name__]
        return fn
    return deco


# metric key (as it appears in Simulator.state) -> (label, unit, producing function, tables it reads directly)
METRICS = {
    "loading_pct":   ("Loading", "%", "loading_pct", ()),
    "imbalance_pct": ("Phase imbalance", "%", "imbalance_pct", ()),
    "top_oil_c":     ("Top-oil temperature", "°C", "step_temperature", ()),
    "hot_spot_c":    ("Hot-spot temperature", "°C", "hot_spot_c", ()),
    "ageing_factor": ("Insulation ageing", "x", "ageing_factor", ()),
    "min_voltage_v": ("End-of-feeder voltage", "V", "end_feeder_voltage", ()),
    "top_oil_target_c": ("Steady-state top-oil", "°C", "top_oil_steady_c", ()),
    "phase_kw_L1":   ("Phase L1 load", "kW", "phase_loads", ()),
    "phase_kw_L2":   ("Phase L2 load", "kW", "phase_loads", ()),
    "phase_kw_L3":   ("Phase L3 load", "kW", "phase_loads", ()),
    "end_voltage_L1": ("Phase L1 end voltage", "V", "end_feeder_voltage", ()),
    "end_voltage_L2": ("Phase L2 end voltage", "V", "end_feeder_voltage", ()),
    "end_voltage_L3": ("Phase L3 end voltage", "V", "end_feeder_voltage", ()),
    "outdoor_temp_c": ("Outdoor temperature", "°C", None, ("weather",)),
    "rating_kva":    ("Transformer rating", "kVA", None, ("transformers",)),
    "tap_pct":       ("Tap position", "%", None, ("transformers",)),
}
PHASE_FIGS = ("L1", "L2", "L3")   # phase_kw.L1 etc. come from phase_loads

KINDS = ("table", "function", "tool", "agent", "screen")


def figure_id(dt_id: str, metric: str) -> str:
    return f"{dt_id}:{metric}"


def _walk(fn_name: str, nodes: dict, edges: set, detail: dict) -> str:
    """Add fn and everything it reads/uses; return the node id of fn."""
    meta = FUNCS[fn_name]
    nid = f"function:{fn_name}"
    if nid not in nodes:
        nodes[nid] = {"id": nid, "kind": "function", "label": fn_name + "()", "detail": detail.get(fn_name, meta["doc"])}
        for t in meta["reads"]:
            tid = f"table:{t}"
            nodes.setdefault(tid, {"id": tid, "kind": "table", "label": t, "detail": "SQLite table"})
            edges.add((tid, nid))
        for u in meta["uses"]:
            edges.add((_walk(u, nodes, edges, detail), nid))
    return nid


class LineageStore:
    def __init__(self):
        self.figures: dict[str, dict] = {}

    # ---- building ----
    def register(self, dt_id: str, metric: str, value, extra_detail: dict | None = None) -> str:
        label, unit, fn, tables = METRICS[metric]
        return self.register_custom(dt_id, metric, label, unit, value, tables=tables, fn=fn, extra_detail=extra_detail)

    def register_custom(self, dt_id: str, key: str, label: str, unit: str, value, tables: tuple = (),
                        fn: str | None = None, extra_detail: dict | None = None) -> str:
        """A figure that comes straight from source table(s) and/or one simulator function."""
        fid = figure_id(dt_id, key)
        old = self.figures.get(fid)
        nodes: dict[str, dict] = {}
        edges: set = set()
        for t in tables:
            nodes[f"table:{t}"] = {"id": f"table:{t}", "kind": "table", "label": t, "detail": "SQLite table"}
        root = _walk(fn, nodes, edges, extra_detail or {}) if fn else f"table:{tables[0]}"
        vid = f"value:{fid}"
        nodes[vid] = {"id": vid, "kind": "value", "label": label, "detail": f"{dt_id}: {value} {unit}"}
        edges.add((root, vid))
        self.figures[fid] = {"figure_id": fid, "dt_id": dt_id, "metric": key, "label": label, "unit": unit,
                             "value": value, "nodes": nodes, "edges": edges, "consumers": old["consumers"] if old else []}
        return fid

    def register_derived(self, dt_id: str, key: str, label: str, unit: str, value, formula: str,
                         inputs: list[str], detail: str = "") -> str:
        """A number computed from other figures (e.g. margin = limit - temperature). Lineage merges the inputs' graphs."""
        fid = figure_id(dt_id, key)
        old = self.figures.get(fid)
        self.figures[fid] = {"figure_id": fid, "dt_id": dt_id, "metric": key, "label": label, "unit": unit, "value": value,
                             "derived": {"formula": formula, "inputs": list(inputs), "detail": detail},
                             "consumers": old["consumers"] if old else []}
        return fid

    def _graph(self, fid: str) -> tuple[dict, set]:
        """Nodes and edges that explain a figure (no tool/agent/screen consumers yet)."""
        fig = self.figures[fid]
        d = fig.get("derived")
        if not d:
            return {k: dict(v) for k, v in fig["nodes"].items()}, set(fig["edges"])
        nodes: dict[str, dict] = {}
        edges: set = set()
        fn_id = f"function:{d['formula']}"
        nodes[fn_id] = {"id": fn_id, "kind": "function", "label": d["formula"] + "()", "detail": d["detail"] or d["formula"]}
        for inp in d["inputs"]:
            n, e = self._graph(inp)
            nodes.update(n); edges |= e
            edges.add((f"value:{inp}", fn_id))
        vid = f"value:{fid}"
        nodes[vid] = {"id": vid, "kind": "value", "label": fig["label"], "detail": f"{fig['dt_id']}: {fig['value']} {fig['unit']}"}
        edges.add((fn_id, vid))
        return nodes, edges

    def register_state(self, state: dict) -> list[str]:
        """Register every figure that one Simulator.state() dict contains."""
        dt = state["id"]
        detail = {"phase_loads": "kW per phase: " + ", ".join(f"{p} {v}" for p, v in state["phase_kw"].items())}
        flat = dict(state)
        for p in PHASE_FIGS:
            flat[f"phase_kw_{p}"] = state["phase_kw"][p]
            flat[f"end_voltage_{p}"] = state["end_voltage_v"][p]
        return [self.register(dt, k, flat[k], detail) for k in METRICS if k in flat]

    def add_consumer(self, fid: str, kind: str, name: str, detail: str = "") -> None:
        """Record that a tool / agent step / screen widget used this figure."""
        assert kind in ("tool", "agent", "screen"), kind
        fig = self.figures.get(fid)
        if fig is None:
            raise KeyError(fid)
        c = {"kind": kind, "name": name, "detail": detail}
        if c not in fig["consumers"]:
            fig["consumers"].append(c)

    # ---- reading ----
    def get(self, fid: str) -> dict | None:
        fig = self.figures.get(fid)
        if fig is None:
            return None
        nodes, edges = self._graph(fid)
        # Consumers extend the chain after the value: value -> tool(s) -> agent(s) -> screen(s).
        # Each layer links to every node of the previous non-empty layer.
        prev = [f"value:{fig['figure_id']}"]
        for kind in ("tool", "agent", "screen"):
            layer = []
            for c in fig["consumers"]:
                if c["kind"] == kind:
                    nid = f"{kind}:{c['name']}"
                    nodes[nid] = {"id": nid, "kind": kind, "label": c["name"], "detail": c["detail"]}
                    layer.append(nid)
            for a_id in prev:
                for b_id in layer:
                    edges.add((a_id, b_id))
            prev = layer or prev
        return {"figure_id": fig["figure_id"], "label": fig["label"], "value": fig["value"], "unit": fig["unit"],
                "nodes": list(nodes.values()), "edges": [list(e) for e in sorted(edges)]}

    def persist(self, fid: str) -> None:
        """Save one figure's lineage to the SQLite lineage table (for the audit trail)."""
        import db
        g = self.get(fid)
        if g is None:
            return
        with db.connect() as con:
            con.execute("INSERT OR REPLACE INTO lineage (figure_id,label,value,unit,chain,created_at) VALUES (?,?,?,?,?,?)",
                        (fid, g["label"], g["value"], g["unit"], json.dumps(g),
                         datetime.now(timezone.utc).isoformat(timespec="seconds")))


store = LineageStore()
