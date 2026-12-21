import asyncio
import json
import pytest
import config
import db
from langgraph.checkpoint.memory import MemorySaver
from agent.graph import NetworkAgent
from agent.validate import invented_numbers
from lineage import LineageStore
from sim.engine import Simulator


class FakeLLM:
    model = "fake"

    def __init__(self, up=True, text=None, diag=None):
        self.up, self.text, self.diag, self.calls = up, text, diag, 0

    async def available(self):
        return self.up

    async def chat(self, system, user, json_mode=False, max_tokens=260):
        self.calls += 1
        if json_mode:
            return self.diag
        return self.text


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", str(tmp_path / "t.db"))
    monkeypatch.setattr(config, "AGENT_STEP_PAUSE", 0)
    monkeypatch.setattr(config, "BEAT_PAUSE", 0)
    sim = Simulator(); sim.reset()
    return sim, LineageStore()


def run_agent(sim, store, llm, dt):
    events, audits = [], []

    async def emit(ev): events.append(ev)

    async def audit(actor, event, step=None, detail=None):
        audits.append((actor, event, step, detail)); return {}

    with db.connect() as con:
        inc = con.execute("INSERT INTO incidents (dt_id,kind,status,opened_at) VALUES (?,?,?,?)", (dt, "alarm", "Open", "now")).lastrowid
    graph = NetworkAgent(sim, store, llm, emit, audit).build(MemorySaver())   # pauses at the approval step
    out = asyncio.run(graph.ainvoke({"run_id": 1, "dt_id": dt, "steps": [], "facts": {}, "incident_id": inc, "round": 0},
                                    {"configurable": {"thread_id": "t"}}))
    return out, events, audits


# ---------- number validator ----------
def test_validator_accepts_rounded_and_ignores_ids():
    facts = {"loading_pct": 107.1, "top_oil_c": 90.3}
    assert invented_numbers("DT-08 on L2 is at 107% and 90.3 degrees", facts) == []


def test_validator_catches_invented_numbers():
    assert invented_numbers("Loading is 150% and top-oil 90.3", {"loading_pct": 107.1, "top_oil_c": 90.3}) == ["150"]


# ---------- scenario 1 ----------
def test_scenario1_diagnosis_without_llm(env):
    sim, store = env
    sim.add_chargers("DT-08", "L2", 8)
    out, events, _ = run_agent(sim, store, FakeLLM(up=False), "DT-08")
    names = [s["step"] for s in out["steps"]]
    assert names == ["Detect", "Analyse", "Diagnose", "Recommend"]
    d = out["steps"][2]["extra"]
    assert d["cause_id"] == "ev_phase_bunching" and d["confidence"] == 93
    assert all(s["source"] in ("template", "rules") for s in out["steps"])
    # running -> done events for each step
    assert [e["status"] for e in events if e["type"] == "agent_step" and e["index"] == 0] == ["running", "done"]


def test_every_figure_shown_has_lineage_through_tool_agent_screen(env):
    sim, store = env
    sim.add_chargers("DT-08", "L2", 8)
    out, _, _ = run_agent(sim, store, FakeLLM(up=False), "DT-08")
    for step in out["steps"]:
        for f in step["figures"]:
            g = store.get(f["figure_id"])
            assert g is not None, f
            kinds = {n["kind"] for n in g["nodes"]}
            assert "value" in kinds and "agent" in kinds and "screen" in kinds
            if f["key"] != "diagnosis_confidence":
                assert "tool" in kinds, f
            assert any(k in kinds for k in ("table", "function")), f


# ---------- scenario 2 ----------
def test_scenario2_diagnosis(env):
    sim, store = env
    sim.add_houses("DT-04", 20)
    out, _, _ = run_agent(sim, store, FakeLLM(up=False), "DT-04")
    d = out["steps"][2]["extra"]
    assert d["cause_id"] == "tap_not_adjusted" and d["confidence"] == 90
    assert "voltage" in out["steps"][0]["text"].lower()


# ---------- LLM guard rail ----------
def test_llm_with_invented_number_is_rejected_and_falls_back(env):
    sim, store = env
    sim.add_chargers("DT-08", "L2", 8)
    llm = FakeLLM(text="DT-08 is at 150% loading, which is terrible.")
    out, _, audits = run_agent(sim, store, llm, "DT-08")
    assert out["steps"][0]["source"] == "template"
    assert any(a[1] == "llm_rejected" for a in audits)
    assert llm.calls >= 2   # one retry per narrated step


def test_llm_good_text_is_used(env):
    sim, store = env
    sim.add_chargers("DT-08", "L2", 8)
    s = sim.state("DT-08", settled=True)
    good = f"DT-08 is at {s['loading_pct']}% loading, above the 100% limit."
    llm = FakeLLM(text=good, diag=json.dumps({"cause": "ev_phase_bunching", "explanation": "Chargers are bunched on L2."}))
    out, _, audits = run_agent(sim, store, llm, "DT-08")
    assert out["steps"][0]["source"] == "llm" and out["steps"][0]["text"] == good
    assert out["steps"][2]["source"] == "llm"


def test_llm_cannot_pick_unknown_cause(env):
    sim, store = env
    sim.add_chargers("DT-08", "L2", 8)
    llm = FakeLLM(text=None, diag=json.dumps({"cause": "aliens", "explanation": "Aliens."}))
    out, _, _ = run_agent(sim, store, llm, "DT-08")
    assert out["steps"][2]["extra"]["cause_id"] == "ev_phase_bunching"


def test_contradiction_guard_catches_wrong_semantics():
    from agent.validate import contradicts
    bad = "The voltage floor limit of 216 volts is not breached since the minimum voltage remains within acceptable bounds."
    assert contradicts(bad, {"voltage"})
    assert contradicts("The transformer has tripped an alarm.", set())
    assert not contradicts("The lowest voltage is 212.1 V, under the 216 V floor. Loading is only 25.4%, well within limits.", {"voltage"})
