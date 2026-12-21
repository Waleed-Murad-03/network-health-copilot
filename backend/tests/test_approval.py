import asyncio
import pytest
import config
import db
from agent.runner import AgentRunner, DecisionError
from sim.engine import Simulator


class FakeLLM:
    model = "fake"
    async def available(self): return False


class FakeRT:
    def __init__(self, sim):
        self.sim, self.audits, self.sent = sim, [], []
    async def audit(self, actor, event, step=None, detail=None):
        self.audits.append((actor, event, step, detail)); return {}
    async def broadcast(self, msg):
        self.sent.append(msg)


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", str(tmp_path / "t.db"))
    monkeypatch.setattr(config, "AGENT_STEP_PAUSE", 0)
    monkeypatch.setattr(config, "BEAT_PAUSE", 0)
    monkeypatch.setattr(config, "RESTORE_SECONDS", 0)
    sim = Simulator(); sim.reset()
    rt = FakeRT(sim)
    runner = AgentRunner(rt)
    runner.llm = FakeLLM()
    return sim, rt, runner


async def wait_for(cond, timeout=8):
    for _ in range(int(timeout / 0.01)):
        if cond():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("timed out")


async def awaiting(runner):
    await wait_for(lambda: runner.latest and runner.latest["status"] in ("awaiting_approval", "finished", "failed"))
    assert runner.latest["status"] != "failed", runner.latest


def pending(runner):
    return [a for a in runner.latest["actions"] if a["status"] == "pending"]


def by_kind(runner, kind):
    return [a for a in runner.latest["actions"] if a["kind"] == kind]


def scenario(sim, which):
    if which == 1:
        sim.add_chargers("DT-08", "L2", 8); return "DT-08"
    sim.add_houses("DT-04", 20); return "DT-04"


def test_nothing_changes_until_a_human_approves(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt))
        await awaiting(runner)
        assert [a["kind"] for a in pending(runner)] == ["stagger_charging", "rephase_chargers"]
        s = sim.state(dt, settled=True)
        assert s["status"] == "alarm" and s["loading_pct"] > 100          # untouched
        assert runner.latest["status"] == "awaiting_approval"
        assert runner.abort()
        await task
        assert runner.latest["status"] == "cancelled" and not pending(runner)
    asyncio.run(go())


def test_approve_all_fixes_it_and_prediction_matches_reality(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt))
        await awaiting(runner)
        plan_pred = sim.what_if(dt, [("stagger_charging", {}), ("rephase_chargers", {"n": by_kind(runner, "rephase_chargers")[0]["args"]["n"]})])
        for a in list(pending(runner)):
            await runner.decide(a["id"], "approve")
        await task
        s = sim.state(dt, settled=True)
        assert s["status"] != "alarm"
        assert s["loading_pct"] == plan_pred["loading_pct"] and s["imbalance_pct"] == plan_pred["imbalance_pct"]
        acts = runner.latest["actions"]
        assert all(a["status"] == "done" for a in acts)
        assert next(a for a in acts if a["kind"] == "rephase_chargers")["work_order"].startswith("WO-")
        assert runner.latest["status"] == "finished"
        assert ("simulator", "action_applied") in [(a[0], a[1]) for a in rt.audits]
    asyncio.run(go())


def test_reject_really_rejects_then_replans_then_escalates(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        before = sim.state(dt, settled=True)
        task = asyncio.create_task(runner.run(dt))
        await awaiting(runner)
        for a in list(pending(runner)):
            await runner.decide(a["id"], "reject", "Not during the evening peak")
        # the agent re-plans: two NEW pending alternatives, and the simulator is still untouched
        await wait_for(lambda: len(pending(runner)) == 2 and all(a["round"] == 1 for a in pending(runner)) and runner.latest["status"] == "awaiting_approval")
        assert {a["kind"] for a in pending(runner)} == {"rephase_chargers", "cap_charger_power"}
        assert sim.state(dt, settled=True)["loading_pct"] == before["loading_pct"]
        for a in list(pending(runner)):
            await runner.decide(a["id"], "reject")
        await task
        after = sim.state(dt, settled=True)
        assert after["loading_pct"] == before["loading_pct"] and after["status"] == "alarm"     # nothing was changed
        statuses = [a["status"] for a in runner.latest["actions"]]
        assert statuses.count("rejected") == 4 and statuses[-1] == "escalated"
        assert not any(a[1] == "action_applied" for a in rt.audits)
        assert any(a[1] == "action_rejected" and "Not during the evening peak" in a[3] for a in rt.audits)
        assert last_step(runner, "Orchestrate")["extra"]["escalated"] is True
        counts = sim.counts(dt)["chargers"]
        assert counts == {"L1": 4, "L2": 12, "L3": 4}                                              # no charger moved
    asyncio.run(go())


def test_partial_approval_no_replan_when_limits_already_clear(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt))
        await awaiting(runner)
        stagger, rephase = by_kind(runner, "stagger_charging")[0], by_kind(runner, "rephase_chargers")[0]
        await runner.decide(stagger["id"], "reject", "Operator contract")
        await runner.decide(rephase["id"], "approve")
        await task
        assert sim.state(dt, settled=True)["status"] != "alarm"
        assert runner.latest["status"] == "finished"
        with db.connect() as con:
            assert con.execute("SELECT COUNT(*) FROM chargers WHERE dt_id=? AND staggered=1", (dt,)).fetchone()[0] == 0   # rejected one did nothing
    asyncio.run(go())


def test_scenario2_approve_tap_change(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 2)
        task = asyncio.create_task(runner.run(dt))
        await awaiting(runner)
        (a,) = pending(runner)
        assert a["kind"] == "tap_change" and a["args"]["delta_pct"] == 2.5 and a["field_work"]
        assert a["predicted"]["min_voltage_v"]["after"] >= 216
        await runner.decide(a["id"], "approve")
        await task
        s = sim.state(dt, settled=True)
        assert s["min_voltage_v"] >= 216 and s["tap_pct"] == 2.5 and s["status"] != "alarm"
    asyncio.run(go())


def test_scenario2_reject_tap_change_escalates_without_change(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 2)
        before = sim.state(dt, settled=True)["min_voltage_v"]
        task = asyncio.create_task(runner.run(dt))
        await awaiting(runner)
        await runner.decide(pending(runner)[0]["id"], "reject", "Wait for the planned outage")
        await wait_for(lambda: [a["kind"] for a in pending(runner)] == ["escalate_to_engineer"] and runner.latest["status"] == "awaiting_approval")
        await runner.decide(pending(runner)[0]["id"], "reject")
        await task
        s = sim.state(dt, settled=True)
        assert s["min_voltage_v"] == before and s["tap_pct"] == 0
    asyncio.run(go())


def test_decision_errors(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt))
        await awaiting(runner)
        a = pending(runner)[0]
        await runner.decide(a["id"], "approve")
        with pytest.raises(DecisionError) as e:
            await runner.decide(a["id"], "reject")
        assert e.value.status == 409
        with pytest.raises(DecisionError) as e:
            await runner.decide(9999, "approve")
        assert e.value.status == 404
        for x in list(pending(runner)):
            await runner.decide(x["id"], "approve")
        await task
    asyncio.run(go())


def test_cannot_decide_before_the_agent_is_waiting(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt))
        await wait_for(lambda: runner.latest and runner.latest.get("actions"))
        runner.latest["status"] = "running"          # actions are visible but the graph has not paused yet
        with pytest.raises(DecisionError) as e:
            await runner.decide(runner.latest["actions"][0]["id"], "approve")
        assert e.value.status == 409
        runner.abort()
        await task
    asyncio.run(go())


def test_what_if_does_not_touch_the_live_data(env):
    sim, rt, runner = env
    scenario(sim, 1)
    before = sim.state("DT-08", settled=True)
    sim.what_if("DT-08", [("stagger_charging", {}), ("rephase_chargers", {"n": 4}), ("tap_change", {"delta_pct": 5})])
    assert sim.state("DT-08", settled=True) == before


# ---------------- Restore & learn ----------------
import kpis
from lineage import store as lineage_store


def last_step(runner, name):
    return next(s for s in runner.latest["steps"] if s["step"] == name)


def test_restore_verifies_with_before_after_and_saves_a_lesson(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt))
        await awaiting(runner)
        for a in list(pending(runner)):
            await runner.decide(a["id"], "approve")
        await task
        r = last_step(runner, "Restore & learn")
        assert r["status"] == "done" and r["extra"]["outcome"] == "restored"
        b, a = r["extra"]["before"], r["extra"]["after"]
        assert b["loading_pct"] > 100 and a["loading_pct"] < 85                  # real numbers from the simulator
        assert a["loading_pct"] == sim.state(dt, settled=True)["loading_pct"]
        keys = {f["key"] for f in r["figures"]}
        assert {"before_loading_pct", "after_loading_pct", "after_top_oil_c"} <= keys
        with db.connect() as con:
            les = con.execute("SELECT * FROM lessons").fetchall()
            inc = con.execute("SELECT * FROM incidents").fetchone()
        assert len(les) == 1 and les[0]["restored"] == 1 and les[0]["cause"] == "ev_phase_bunching"
        assert inc["status"] == "Restored" and inc["closed_at"]
        assert any(x[1] == "lesson_saved" for x in rt.audits)
        # lineage for the "after" figure goes through the settled_state function
        g = lineage_store.get(next(f["figure_id"] for f in r["figures"] if f["key"] == "after_loading_pct"))
        assert any(n["label"] == "settled_state()" for n in g["nodes"])
    asyncio.run(go())


def test_next_incident_cites_the_lesson(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt)); await awaiting(runner)
        for a in list(pending(runner)):
            await runner.decide(a["id"], "approve")
        await task
        sim.reset()
        scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt))
        await wait_for(lambda: runner.latest["run_id"] == 2)
        await awaiting(runner)
        whys = [w for a in pending(runner) for w in a["why"]]
        assert any("restored the transformer 1 of 1 time" in w for w in whys)
        runner.abort(); await task
    asyncio.run(go())


def test_nothing_applied_means_no_lesson_and_incident_escalated(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt)); await awaiting(runner)
        for a in list(pending(runner)):
            await runner.decide(a["id"], "reject")
        await wait_for(lambda: len(pending(runner)) == 2 and runner.latest["status"] == "awaiting_approval")
        for a in list(pending(runner)):
            await runner.decide(a["id"], "reject")
        await task
        r = last_step(runner, "Restore & learn")
        assert r["extra"]["outcome"] == "no_change"
        with db.connect() as con:
            assert con.execute("SELECT COUNT(*) FROM lessons").fetchone()[0] == 0
            assert con.execute("SELECT status FROM incidents").fetchone()[0] == "Escalated"
    asyncio.run(go())


def test_kpis_count_real_records_and_have_lineage(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt)); await awaiting(runner)
        await runner.decide(by_kind(runner, "stagger_charging")[0]["id"], "reject")
        await runner.decide(by_kind(runner, "rephase_chargers")[0]["id"], "approve")
        await task
        k = {x["label"]: x for x in kpis.compute(lineage_store)}
        assert k["Incidents handled"]["value"] == 1 and k["Restored"]["value"] == 1 and k["Lessons learned"]["value"] == 1
        assert k["Actions approved"]["value"] == 50
        g = lineage_store.get(k["Restored"]["figure_id"])
        assert any(n["kind"] == "table" and n["label"] == "incidents" for n in g["nodes"])
    asyncio.run(go())


# ---------------- Activepieces / mailbox ----------------
import json as _json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from integrations import activepieces as AP


def _run_and_approve_rephase(sim, runner):
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt)); await awaiting(runner)
        await runner.decide(by_kind(runner, "stagger_charging")[0]["id"], "reject")
        await runner.decide(by_kind(runner, "rephase_chargers")[0]["id"], "approve")
        await task
    asyncio.run(go())


def test_offline_goes_to_mailbox(env, monkeypatch):
    sim, rt, runner = env
    monkeypatch.setattr(config, "ACTIVEPIECES_WEBHOOK_URL", "http://localhost:1/never")      # nothing listens here
    _run_and_approve_rephase(sim, runner)
    msgs = AP.list_messages()
    assert len(msgs) == 1 and msgs[0]["delivered_via"] == "mailbox" and msgs[0]["work_order_id"].startswith("WO-")
    assert "move 4 chargers" in msgs[0]["subject"] and "DT-08" in msgs[0]["body"]
    assert any(e[1] == "notification_mailbox" for e in rt.audits)
    assert any(m["type"] == "mailbox" for m in rt.sent)


def test_nothing_sent_for_rejected_or_non_field_work(env, monkeypatch):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 1)
        task = asyncio.create_task(runner.run(dt)); await awaiting(runner)
        await runner.decide(by_kind(runner, "stagger_charging")[0]["id"], "approve")      # software only: no crew needed
        await runner.decide(by_kind(runner, "rephase_chargers")[0]["id"], "reject")
        await wait_for(lambda: runner.latest["status"] != "running")
        runner.abort(); await task
    asyncio.run(go())
    assert AP.list_messages() == []


def test_webhook_receives_work_order_when_activepieces_is_up(env, monkeypatch):
    got = []
    class H(BaseHTTPRequestHandler):
        def do_POST(self):
            got.append(_json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            self.send_response(200); self.end_headers(); self.wfile.write(b"{}")
        def log_message(self, *a): pass
    srv = HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    sim, rt, runner = env
    monkeypatch.setattr(config, "ACTIVEPIECES_WEBHOOK_URL", f"http://127.0.0.1:{srv.server_port}/api/v1/webhooks/abc")
    try:
        _run_and_approve_rephase(sim, runner)
    finally:
        srv.shutdown()
    assert len(got) == 1 and got[0]["work_order_id"].startswith("WO-") and got[0]["dt_id"] == "DT-08"
    assert AP.list_messages()[0]["delivered_via"] == "activepieces"
    assert any(e[0] == "activepieces" and e[1] == "notification_sent" for e in rt.audits)


def test_scenario2_restore_talks_about_voltage_only(env):
    sim, rt, runner = env
    async def go():
        dt = scenario(sim, 2)
        task = asyncio.create_task(runner.run(dt)); await awaiting(runner)
        await runner.decide(pending(runner)[0]["id"], "approve")
        await task
        r = last_step(runner, "Restore & learn")
        assert r["extra"]["outcome"] == "restored" and r["extra"]["metrics"] == ["min_voltage_v"]
        assert "V floor" in r["text"] and "Loading" not in r["text"] and "top-oil" not in r["text"].lower()
        assert r["extra"]["before"]["min_voltage_v"] < 216 <= r["extra"]["after"]["min_voltage_v"]
        wo = AP.list_messages()[0]
        assert wo["work_order_id"] == "WO-001-1" and "tap" in wo["subject"].lower()
    asyncio.run(go())
