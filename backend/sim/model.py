"""Pure physics for one distribution transformer. No database, no randomness.

Every function is small and named so that data lineage (step 4) can cite it.
Thermal model: simplified IEEE C57.91 (top-oil rise and hot-spot gradient).
"""
import math

from lineage import traced

PHASES = ("L1", "L2", "L3")

# Limits the agent watches
LOADING_LIMIT_PCT = 100.0
TOP_OIL_ALARM_C = 85.0
VOLTAGE_FLOOR_V = 216.0

# Constants
POWER_FACTOR = 0.95
HOME_DIVERSITY = 0.55          # share of a home's peak kW running at the same time
TOP_OIL_RISE_RATED_K = 55.0    # top-oil rise at rated load
LOSS_RATIO_R = 5.0             # load losses / no-load losses
OIL_EXPONENT_N = 0.8
HOT_SPOT_GRADIENT_K = 25.0     # hot-spot over top-oil at rated load
HOT_SPOT_EXPONENT_M = 0.8
NO_LOAD_VOLTAGE_V = 240.0      # secondary voltage at tap 0, no load
TRANSFORMER_REGULATION = 0.025  # voltage drop inside the transformer at full load
STAGGER_FACTOR = 0.5           # staggered chargers: only half run at the same moment


def home_hour_factor(hour: int) -> float:
    if 18 <= hour <= 22:
        return 1.0
    if 6 <= hour <= 17:
        return 0.6
    return 0.4


def ev_hour_factor(hour: int) -> float:
    return 1.0 if 18 <= hour <= 22 else 0.25


@traced()
def home_kw(peak_kw: float, hour: int, temp_c: float) -> float:
    """Simultaneous kW of one home: peak x diversity x time of day x cooling load above 30 C."""
    cooling = 1.0 + 0.02 * max(0.0, temp_c - 30.0)
    return peak_kw * HOME_DIVERSITY * home_hour_factor(hour) * cooling


@traced()
def charger_kw(kw: float, active: bool, staggered: bool, hour: int) -> float:
    if not active:
        return 0.0
    return kw * ev_hour_factor(hour) * (STAGGER_FACTOR if staggered else 1.0)


@traced(reads=("homes", "chargers", "weather"), uses=("home_kw", "charger_kw"))
def phase_loads(homes: list[dict], chargers: list[dict], hour: int, temp_c: float) -> dict[str, float]:
    """kW on each phase. homes: {phase, peak_kw}; chargers: {phase, kw, active, staggered}."""
    loads = {p: 0.0 for p in PHASES}
    for h in homes:
        loads[h["phase"]] += home_kw(h["peak_kw"], hour, temp_c)
    for c in chargers:
        loads[c["phase"]] += charger_kw(c["kw"], bool(c["active"]), bool(c["staggered"]), hour)
    return loads


@traced(reads=("transformers",), uses=("phase_loads",))
def loading_pct(loads: dict[str, float], rating_kva: float) -> float:
    """Thermal loading follows the busiest phase: 3 x worst phase kVA / rating."""
    worst_kva = max(loads.values()) / POWER_FACTOR
    return 3.0 * worst_kva / rating_kva * 100.0


@traced(uses=("phase_loads",))
def imbalance_pct(loads: dict[str, float]) -> float:
    """How far the busiest phase is above the three-phase average."""
    avg = sum(loads.values()) / 3.0
    return 0.0 if avg <= 0 else (max(loads.values()) - avg) / avg * 100.0


@traced(reads=("weather",), uses=("loading_pct",))
def top_oil_steady_c(loading: float, ambient_c: float) -> float:
    """Steady-state top-oil temperature for a given loading (%)."""
    k = loading / 100.0
    rise = TOP_OIL_RISE_RATED_K * ((k * k * LOSS_RATIO_R + 1.0) / (LOSS_RATIO_R + 1.0)) ** OIL_EXPONENT_N
    return ambient_c + rise


@traced(uses=("top_oil_steady_c",))
def step_temperature(current_c: float, target_c: float, dt_s: float, tau_s: float = 20.0) -> float:
    """First-order lag toward the steady value (tau is short so the demo is watchable)."""
    return target_c + (current_c - target_c) * math.exp(-dt_s / tau_s)


@traced(uses=("step_temperature", "loading_pct"))
def hot_spot_c(top_oil_c: float, loading: float) -> float:
    k = loading / 100.0
    return top_oil_c + HOT_SPOT_GRADIENT_K * k ** (2 * HOT_SPOT_EXPONENT_M)


@traced(uses=("hot_spot_c",))
def ageing_factor(hot_spot: float) -> float:
    """Insulation ageing relative to normal (1.0 at a 110 C hot spot), IEEE C57.91."""
    return math.exp(15000.0 / 383.0 - 15000.0 / (hot_spot + 273.0))


@traced(reads=("transformers", "homes", "chargers"), uses=("home_kw", "charger_kw", "loading_pct"))
def end_feeder_voltage(loads_by_pos: dict[str, list[tuple[float, float]]], tap_pct: float,
                       loading: float, feeder_km: float, r_ohm_km: float, nominal_v: float = 230.0) -> dict[str, float]:
    """Voltage at the far end of the feeder, per phase.

    loads_by_pos[phase] = [(kw, position 0..1), ...]. Each load's current flows over the
    stretch of feeder up to its position, so drop = R_total x sum(I x position).
    """
    source = NO_LOAD_VOLTAGE_V * (1.0 + tap_pct / 100.0) \
        - NO_LOAD_VOLTAGE_V * TRANSFORMER_REGULATION * (loading / 100.0)
    r_total = feeder_km * r_ohm_km
    out = {}
    for p in PHASES:
        amp_pos = sum(kw * 1000.0 / (nominal_v * POWER_FACTOR) * pos for kw, pos in loads_by_pos.get(p, []))
        out[p] = source - r_total * amp_pos
    return out


def status(loading: float, top_oil: float, min_voltage: float) -> str:
    if loading > LOADING_LIMIT_PCT or top_oil > TOP_OIL_ALARM_C or min_voltage < VOLTAGE_FLOOR_V:
        return "alarm"
    if loading > 85.0 or top_oil > 75.0 or min_voltage < VOLTAGE_FLOOR_V + 5:
        return "warn"
    return "ok"
