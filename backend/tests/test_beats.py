"""Live narration: every step explains itself in plain lines, with who is acting, and never invents a number."""
import asyncio
import json
import pytest
import config
from agent.runner import AgentRunner
from agent.validate import invented_numbers
from sim.engine import Simulator

from tests.test_approval import FakeLLM, FakeRT, awaiting, pending, wait_for, scenario, by_kind


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", str(tmp_path / "t.db"))
    monkeypatch.setattr(config, "AGENT_STEP_PAUSE", 0)
    monkeypatch.setattr(config, "BEAT_PAUSE", 0)
    monkeypatch.setattr(config, "RESTORE_SECONDS", 0)
    sim = Simulator(); sim.reset()
    rt = FakeRT(sim)
    runner = AgentRunner(rt); runner.llm = FakeLLM()
    return sim, rt, runner


def beats(rt, idx=None):
    return [m for m in rt.sent if m["type"] == "agent_beat" and (idx is None or m["index"] == idx)]


def test_every_step_narrates_in_order_with_actors(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt)); await awaiting(runner)
        b = beats(rt)
        assert [x["index"] for x in b] == sorted(x["index"] for x in b)                    # steps narrate in order
        assert {0, 1, 2, 3, 4} <= {x["index"] for x in b}
        d = beats(rt, 0)
        assert d[0]["actor"] == "system" and "opened" in d[0]["text"]
        assert any(x["actor"] == "simulator" and "loading 107.1%" in x["text"] for x in d)
        assert any(x["actor"] == "rules" and "noticed" in x["text"] and "100%" in x["text"] for x in d)
        assert any(x["actor"] == "system" and "not running" in x["text"] for x in beats(rt, 0))   # AI off: it says so
        assert any(x["actor"] == "rules" and "Top candidate" in x["text"] and x["spotlight"]["kind"] == "cause" for x in beats(rt, 2))
        assert any(x["actor"] == "tool" and x["spotlight"]["kind"] == "ghost" for x in beats(rt, 3))
        assert beats(rt, 4)[-1]["actor"] == "human" and "Waiting for you" in beats(rt, 4)[-1]["text"]
        # the decision itself is narrated as "human"
        await runner.decide(by_kind(runner, "rephase_chargers")[0]["id"], "approve")
        await runner.decide(by_kind(runner, "stagger_charging")[0]["id"], "reject", "no thanks")
        await task
        hb = [x for x in beats(rt, 4) if x["actor"] == "human"]
        assert any("approved" in x["text"] for x in hb) and any("rejected" in x["text"] and "no thanks" in x["text"] for x in hb)
        assert any(x["actor"] == "simulator" and x["text"].startswith("Applied") for x in beats(rt, 4))
        assert any(x["actor"] == "rules" and "back inside its limits" in x["text"] for x in beats(rt, 5))
        assert any("Crew mailbox" in x["text"] for x in beats(rt, 4))
    asyncio.run(go())


def test_beats_never_invent_numbers(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt)); await awaiting(runner)
        for a in list(pending(runner)):
            await runner.decide(a["id"], "approve")
        await task
        allowed = [runner.latest["steps"], runner.latest["actions"], [85, 100, 216, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0], runner.latest["incident_id"]]
        for b in beats(rt):
            assert not invented_numbers(b["text"], allowed), (b["text"], invented_numbers(b["text"], allowed))
    asyncio.run(go())


def test_beats_are_kept_for_a_page_refresh(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 2)
        task = asyncio.create_task(runner.run(dt)); await awaiting(runner)
        saved = runner.latest["beats"]                      # this is what a reconnecting page receives in "hello"
        assert len(saved) == len(beats(rt)) and saved[0]["actor"] == "system"
        assert any("new houses" in x["text"] and x["spotlight"]["kind"] == "homes" for x in saved)
        json.dumps(runner.latest)                           # must be sendable over the socket
        runner.abort(); await task
    asyncio.run(go())


def test_ai_on_is_narrated_and_checked(env):
    sim, rt, runner = env
    class GoodLLM:
        model = "fake-model"
        async def available(self): return True
        async def chat(self, system, user, json_mode=False, max_tokens=300):
            if json_mode:
                return json.dumps({"cause": "ev_phase_bunching", "explanation": "Most chargers sit on one phase."})
            return "Loading is 107.1 percent."
    runner.llm = GoodLLM()
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt)); await awaiting(runner)
        d = beats(rt, 0)
        assert any(x["actor"] == "ai" and "fake-model" in x["text"] for x in d)
        assert any(x["actor"] == "guard" and "every number" in x["text"] for x in d)
        runner.abort(); await task
    asyncio.run(go())
