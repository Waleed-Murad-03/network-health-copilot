import pytest
import config
import db
from sim.engine import Simulator
from sim import model as m


@pytest.fixture()
def sim(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", str(tmp_path / "t.db"))
    s = Simulator()
    s.reset()
    return s


def test_baseline_all_ok(sim):
    assert all(s["status"] == "ok" for s in sim.all_states(settled=True))


def test_scenario1_overheating_at_ev_hub(sim):
    sim.add_chargers("DT-08", "L2", 8)
    s = sim.state("DT-08", settled=True)
    assert s["loading_pct"] > m.LOADING_LIMIT_PCT
    assert s["top_oil_c"] > m.TOP_OIL_ALARM_C
    assert s["imbalance_pct"] > 25
    assert s["status"] == "alarm"


def test_scenario1_fix_rephase_and_stagger(sim):
    sim.add_chargers("DT-08", "L2", 8)
    assert sim.rephase_chargers("DT-08", 4) == 4
    after_rephase = sim.state("DT-08", settled=True)
    assert after_rephase["status"] != "alarm" and after_rephase["imbalance_pct"] < 25
    sim.stagger_charging("DT-08")
    assert sim.state("DT-08", settled=True)["loading_pct"] < after_rephase["loading_pct"]


def test_hotter_weather_overheats_without_extra_load(sim):
    sim.add_chargers("DT-08", "L2", 5)
    cool = sim.state("DT-08", settled=True)
    sim.set_outdoor_temp(42)
    hot = sim.state("DT-08", settled=True)
    assert hot["top_oil_c"] > cool["top_oil_c"] + 10


def test_scenario2_low_voltage_and_tap_fix(sim):
    sim.add_houses("DT-04", 20)
    s = sim.state("DT-04", settled=True)
    assert s["min_voltage_v"] < m.VOLTAGE_FLOOR_V and s["status"] == "alarm"
    sim.tap_change("DT-04", 2.5)
    assert sim.state("DT-04", settled=True)["min_voltage_v"] >= m.VOLTAGE_FLOOR_V


def test_thermal_lag_moves_toward_target(sim):
    sim.state("DT-08", settled=True)
    sim.add_chargers("DT-08", "L2", 8)
    before = sim.state("DT-08")["top_oil_c"]
    for _ in range(10):
        sim.tick(1.0)
    mid = sim.state("DT-08")["top_oil_c"]
    sim.tick(200)
    final = sim.state("DT-08")
    assert before < mid < final["top_oil_c"] and final["top_oil_c"] == pytest.approx(final["top_oil_target_c"], abs=0.2)


def test_reset_restores_baseline(sim):
    sim.add_chargers("DT-08", "L2", 8)
    sim.reset()
    assert sim.state("DT-08", settled=True)["status"] == "ok"
