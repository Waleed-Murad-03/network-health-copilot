"""Deterministic tools. They only READ the simulator / database; they never guess.

Every number a tool returns is registered in the lineage store, and the tool call,
agent step and screen widget are recorded as consumers, so hovering the number on
screen can draw: source table -> simulator function -> this tool -> agent step -> screen.
"""
from dataclasses import dataclass, field

from lineage import LineageStore
from sim import model as m
from sim.engine import Simulator


@dataclass
class Ctx:
    sim: Simulator
    store: LineageStore
    step: str                       # agent step currently running (for lineage)
    calls: list = field(default_factory=list)   # tool calls made in this step
    beats: list = field(default_factory=list)   # live narration lines, shown on screen as the step runs

    def say(self, actor: str, text: str, spotlight: dict | None = None) -> None:
        """One plain-English line for the Live panel. actor: rules | simulator | tool | ai | guard | human | system."""
        self.beats.append({"actor": actor, "text": text, "spotlight": spotlight})


def _fig(ctx: Ctx, tool: str, fid: str, decimals: int = 1) -> dict:
    """Mark a figure as used by this tool + agent step + the timeline screen, and describe it."""
    ctx.store.add_consumer(fid, "tool", tool)
    ctx.store.add_consumer(fid, "agent", ctx.step)
    ctx.store.add_consumer(fid, "screen", "Agent timeline")
    f = ctx.store.figures[fid]
    return {"key": f["metric"], "label": f["label"], "value": f["value"], "unit": f["unit"], "figure_id": fid, "decimals": decimals}


def _done(ctx: Ctx, tool: str, args: dict, data: dict, figs: list[dict]) -> dict:
    ctx.calls.append({"name": tool, "args": args})
    return {"tool": tool, "args": args, "data": data, "figures": figs}


def get_transformer_state(ctx: Ctx, dt_id: str) -> dict:
    s = ctx.sim.state(dt_id)
    ctx.store.register_state(s)
    t = "get_transformer_state"
    figs = [_fig(ctx, t, f"{dt_id}:{k}") for k in ("loading_pct", "top_oil_c", "hot_spot_c", "min_voltage_v", "imbalance_pct")]
    data = {"name": s["name"], "rating_kva": s["rating_kva"], "loading_pct": s["loading_pct"], "top_oil_c": s["top_oil_c"],
            "hot_spot_c": s["hot_spot_c"], "min_voltage_v": s["min_voltage_v"], "imbalance_pct": s["imbalance_pct"],
            "tap_pct": s["tap_pct"], "status": s["status"],
            "limits": {"loading_pct": m.LOADING_LIMIT_PCT, "top_oil_c": m.TOP_OIL_ALARM_C, "voltage_floor_v": m.VOLTAGE_FLOOR_V}}
    return _done(ctx, t, {"dt_id": dt_id}, data, figs)


def get_weather(ctx: Ctx, dt_id: str) -> dict:
    s = ctx.sim.state(dt_id)
    ctx.store.register_state(s)
    t = "get_weather"
    return _done(ctx, t, {}, {"outdoor_temp_c": s["outdoor_temp_c"], "hour": s["hour"]}, [_fig(ctx, t, f"{dt_id}:outdoor_temp_c")])


def get_phase_breakdown(ctx: Ctx, dt_id: str) -> dict:
    s = ctx.sim.state(dt_id)
    ctx.store.register_state(s)
    c = ctx.sim.counts(dt_id)
    t = "get_phase_breakdown"
    figs, kw, chg = [], s["phase_kw"], c["chargers"]
    for p in m.PHASES:
        figs.append(_fig(ctx, t, f"{dt_id}:phase_kw_{p}"))
        cf = ctx.store.register_custom(dt_id, f"chargers_{p}", f"EV chargers on {p}", "", chg[p], tables=("chargers",))
        figs.append(_fig(ctx, t, cf, 0))
    busiest = max(kw, key=kw.get)
    share = kw[busiest] / sum(kw.values()) * 100 if sum(kw.values()) else 0.0
    sf = ctx.store.register_derived(dt_id, "busiest_phase_share_pct", f"Share of load on {busiest}", "%", round(share, 1),
                                    "busiest_phase_share", [f"{dt_id}:phase_kw_{p}" for p in m.PHASES], "busiest phase kW / total kW x 100")
    figs.append(_fig(ctx, t, sf))
    figs.append(_fig(ctx, t, f"{dt_id}:imbalance_pct"))
    total_ch = sum(chg.values())
    bshare = chg[busiest] / total_ch * 100 if total_ch else 0.0
    bf = ctx.store.register_derived(dt_id, "busiest_phase_charger_share_pct", f"Chargers on {busiest}", "%", round(bshare, 1),
                                    "charger_share_on_busiest", [f"{dt_id}:chargers_{p}" for p in m.PHASES], "chargers on busiest phase / all chargers x 100")
    figs.append(_fig(ctx, t, bf))
    data = {"phase_kw": kw, "chargers_per_phase": chg, "busiest_phase": busiest, "busiest_phase_share_pct": round(share, 1),
            "busiest_phase_charger_share_pct": round(bshare, 1), "imbalance_pct": s["imbalance_pct"]}
    return _done(ctx, t, {"dt_id": dt_id}, data, figs)


def get_thermal_state(ctx: Ctx, dt_id: str) -> dict:
    s = ctx.sim.state(dt_id)
    ctx.store.register_state(s)
    t = "get_thermal_state"
    margin = round(m.TOP_OIL_ALARM_C - s["top_oil_c"], 1)
    mf = ctx.store.register_derived(dt_id, "oil_headroom_c", "Headroom before the 85 °C alarm", "°C", margin, "margin_to_alarm",
                                    [f"{dt_id}:top_oil_c"], "alarm limit minus top-oil temperature")
    figs = [_fig(ctx, t, f"{dt_id}:{k}", d) for k, d in (("top_oil_c", 1), ("top_oil_target_c", 1), ("hot_spot_c", 1), ("ageing_factor", 2))] + [_fig(ctx, t, mf)]
    data = {"top_oil_c": s["top_oil_c"], "steady_state_top_oil_c": s["top_oil_target_c"], "hot_spot_c": s["hot_spot_c"],
            "ageing_factor": s["ageing_factor"], "headroom_before_alarm_c": margin, "alarm_c": m.TOP_OIL_ALARM_C}
    return _done(ctx, t, {"dt_id": dt_id}, data, figs)


def get_voltage_profile(ctx: Ctx, dt_id: str) -> dict:
    s = ctx.sim.state(dt_id)
    ctx.store.register_state(s)
    c = ctx.sim.counts(dt_id)
    t = "get_voltage_profile"
    short = round(max(0.0, m.VOLTAGE_FLOOR_V - s["min_voltage_v"]), 1)
    sf = ctx.store.register_derived(dt_id, "voltage_shortfall_v", "Shortfall below the 216 V floor", "V", short, "voltage_shortfall",
                                    [f"{dt_id}:min_voltage_v"], "voltage floor minus lowest end-of-feeder voltage (0 if above)")
    nh = ctx.store.register_custom(dt_id, "new_homes", "New houses connected", "", c["new_homes"], tables=("homes",))
    km = ctx.store.register_custom(dt_id, "feeder_km", "Feeder length", "km", c["feeder_km"], tables=("transformers",))
    figs = [_fig(ctx, t, f"{dt_id}:end_voltage_{p}") for p in m.PHASES] + [_fig(ctx, t, f"{dt_id}:min_voltage_v"), _fig(ctx, t, sf),
            _fig(ctx, t, f"{dt_id}:tap_pct"), _fig(ctx, t, f"{dt_id}:loading_pct"), _fig(ctx, t, nh, 0), _fig(ctx, t, km, 2)]
    data = {"end_voltage_v": s["end_voltage_v"], "min_voltage_v": s["min_voltage_v"], "floor_v": m.VOLTAGE_FLOOR_V, "shortfall_v": short,
            "tap_pct": s["tap_pct"], "loading_pct": s["loading_pct"], "new_homes": c["new_homes"], "feeder_km": c["feeder_km"]}
    return _done(ctx, t, {"dt_id": dt_id}, data, figs)


_PRED = (("loading_pct", "loading_pct", "Loading", "%"), ("top_oil_c", "top_oil_target_c", "Top-oil (settled)", "°C"),
         ("imbalance_pct", "imbalance_pct", "Phase imbalance", "%"), ("min_voltage_v", "min_voltage_v", "End-of-feeder voltage", "V"))


def simulate_action(ctx: Ctx, dt_id: str, key: str, actions: list[tuple[str, dict]]) -> dict:
    """What would the simulator show if these actions were applied? Runs on a COPY; nothing is changed."""
    before = ctx.sim.state(dt_id)
    ctx.store.register_state(before)
    after = ctx.sim.what_if(dt_id, actions)
    t = "simulate_action"
    figs, data_before, data_after = [], {}, {}
    for metric, src, label, unit in _PRED:
        b = before["top_oil_target_c"] if metric == "top_oil_c" else before[metric]
        a = after["top_oil_target_c"] if metric == "top_oil_c" else after[metric]
        fid = ctx.store.register_derived(dt_id, f"pred_{key}_{metric}", f"{label} after", unit, a, "simulate_action",
                                         [f"{dt_id}:{src}"], "simulator re-run on a copy of the data with the action applied")
        figs.append(_fig(ctx, t, fid))
        data_before[metric], data_after[metric] = b, a
    return _done(ctx, t, {"dt_id": dt_id, "actions": [{"kind": k, **p} for k, p in actions]}, {"before": data_before, "after": data_after}, figs)


def verify_outcome(ctx: Ctx, dt_id: str, before: dict) -> dict:
    """After the approved actions were applied: read the settled state and compare it with the state recorded at Detect."""
    live = ctx.sim.state(dt_id)
    ctx.store.register_state(live)                       # makes sure the live input figures exist for the lineage graph
    after = ctx.sim.state(dt_id, settled=True)
    t = "verify_outcome"
    figs, b_out, a_out = [], {}, {}
    for metric, src, label, unit in _PRED:
        b = before[metric]
        a = after["top_oil_target_c"] if metric == "top_oil_c" else after[metric]
        bf = ctx.store.register_custom(dt_id, f"before_{metric}", f"{label} before the fix", unit, b, tables=("homes", "chargers", "transformers"),
                                       extra_detail={})
        af = ctx.store.register_derived(dt_id, f"after_{metric}", f"{label} after the fix", unit, a, "settled_state",
                                        [f"{dt_id}:{src}"], "simulator state once the temperature has settled, read after the actions were applied")
        figs += [_fig(ctx, t, bf), _fig(ctx, t, af)]
        b_out[metric], a_out[metric] = b, a
    data = {"before": b_out, "after": a_out, "status_after": after["status"]}
    return _done(ctx, t, {"dt_id": dt_id}, data, figs)
