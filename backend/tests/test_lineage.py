import pytest
from fastapi.testclient import TestClient
import config
import lineage
import main
from lineage import LineageStore, METRICS
from sim.engine import Simulator


@pytest.fixture()
def setup(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", str(tmp_path / "t.db"))
    s = Simulator(); s.reset()
    st = LineageStore()
    return s, st


def _acyclic(g):
    ids = {n["id"] for n in g["nodes"]}
    out = {i: [] for i in ids}
    for a, b in g["edges"]:
        assert a in ids and b in ids
        out[a].append(b)
    seen, stack = set(), set()
    def visit(n):
        assert n not in stack, "cycle"
        if n in seen: return
        stack.add(n)
        for m in out[n]: visit(m)
        stack.discard(n); seen.add(n)
    for i in ids: visit(i)


def test_every_state_figure_has_a_chain_from_a_table(setup):
    sim, st = setup
    state = sim.state("DT-08", settled=True)
    fids = st.register_state(state)
    expected = [k for k in METRICS if k in state or k.startswith(("phase_kw_", "end_voltage_"))]
    assert len(fids) == len(expected)
    for fid in fids:
        g = st.get(fid)
        kinds = {n["kind"] for n in g["nodes"]}
        assert "table" in kinds and "value" in kinds, fid
        _acyclic(g)


def test_loading_lineage_goes_through_phase_loads_to_tables(setup):
    sim, st = setup
    st.register_state(sim.state("DT-08", settled=True))
    g = st.get("DT-08:loading_pct")
    labels = {n["label"] for n in g["nodes"]}
    assert {"homes", "chargers", "weather", "phase_loads()", "loading_pct()"} <= labels


def test_consumers_extend_chain_tool_agent_screen(setup):
    sim, st = setup
    st.register_state(sim.state("DT-08", settled=True))
    fid = "DT-08:loading_pct"
    st.add_consumer(fid, "tool", "get_transformer_state")
    st.add_consumer(fid, "agent", "Detect")
    st.add_consumer(fid, "screen", "Transformer card")
    g = st.get(fid)
    path = ["value:" + fid, "tool:get_transformer_state", "agent:Detect", "screen:Transformer card"]
    edges = [tuple(e) for e in g["edges"]]
    assert all((a, b) in edges for a, b in zip(path, path[1:]))
    _acyclic(g)


def test_value_updates_but_consumers_kept(setup):
    sim, st = setup
    st.register_state(sim.state("DT-08", settled=True))
    st.add_consumer("DT-08:loading_pct", "agent", "Detect")
    sim.add_chargers("DT-08", "L2", 8)
    st.register_state(sim.state("DT-08", settled=True))
    g = st.get("DT-08:loading_pct")
    assert g["value"] > 100 and any(n["id"] == "agent:Detect" for n in g["nodes"])


def test_persist_writes_lineage_table(setup):
    import db
    sim, st = setup
    st.register_state(sim.state("DT-08", settled=True))
    st.persist("DT-08:top_oil_c")
    with db.connect() as con:
        assert con.execute("SELECT COUNT(*) FROM lineage WHERE figure_id='DT-08:top_oil_c'").fetchone()[0] == 1


def test_api_endpoint(setup):
    sim, _ = setup
    lineage.store.register_state(sim.state("DT-04", settled=True))
    c = TestClient(main.app)
    r = c.get("/api/lineage/DT-04:min_voltage_v")
    assert r.status_code == 200 and r.json()["unit"] == "V"
    assert c.get("/api/lineage/nope").status_code == 404


def test_derived_figure_merges_input_lineage(setup):
    sim, st = setup
    st.register_state(sim.state("DT-08", settled=True))
    fid = st.register_derived("DT-08", "margin_c", "Margin to alarm", "°C", 35.0, "margin_to_alarm", ["DT-08:top_oil_c"], "alarm limit minus top-oil")
    g = st.get(fid)
    labels = {n["label"] for n in g["nodes"]}
    assert {"weather", "margin_to_alarm()", "step_temperature()", "Margin to alarm"} <= labels
    _acyclic(g)
