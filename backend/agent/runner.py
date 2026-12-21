"""Runs the agent graph, streams every step to the browser, and handles the human's Approve / Reject."""
import asyncio
from datetime import datetime, timezone

from langgraph.checkpoint.memory import MemorySaver
from langgraph.types import Command

import db
from agent import planner as P
from agent.graph import NetworkAgent, STEPS
from agent.llm import OllamaClient
from integrations import activepieces as AP
from lineage import store as lineage_store


class DecisionError(Exception):
    def __init__(self, status: int, msg: str):
        super().__init__(msg)
        self.status, self.msg = status, msg


class AgentRunner:
    def __init__(self, rt):
        self.rt = rt
        self.llm = OllamaClient()
        self.running = False
        self.run_id = 0
        self.latest: dict | None = None
        self.auto_handled: set[str] = set()
        self.task: asyncio.Task | None = None
        self._decided = asyncio.Event()

    # ---------- streaming helpers ----------
    async def _emit(self, ev: dict):
        if self.latest is not None and ev["type"] == "agent_beat":
            self.latest["beats"] = (self.latest.get("beats", []) + [ev])[-300:]
        if self.latest is not None and ev["type"] == "agent_step":
            steps = [s for s in self.latest["steps"] if s["index"] != ev["index"]]
            self.latest["steps"] = sorted(steps + [ev], key=lambda s: s["index"])
        await self.rt.broadcast(ev)

    async def _push_actions(self):
        if self.latest is None or "incident_id" not in self.latest:
            return
        self.latest["actions"] = P.list_actions(self.latest["incident_id"])
        await self.rt.broadcast({"type": "agent_actions", "run_id": self.latest["run_id"], "actions": self.latest["actions"]})

    async def _set_status(self, status: str):
        self.latest["status"] = status
        await self.rt.broadcast({"type": "agent_run", **{k: v for k, v in self.latest.items() if k not in ("steps", "actions", "beats")}})

    # ---------- a run ----------
    async def run(self, dt_id: str, trigger: str = "manual") -> bool:
        if self.running:
            return False
        self.running = True
        self.task = asyncio.current_task()
        self.run_id += 1
        rid = self.run_id
        self._decided.clear()
        self.latest = {"run_id": rid, "dt_id": dt_id, "status": "running", "trigger": trigger, "steps": [], "beats": [], "actions": [], "step_names": STEPS}
        try:
            with db.connect() as con:
                cur = con.execute("INSERT INTO incidents (dt_id,kind,status,opened_at) VALUES (?,?,?,?)",
                                  (dt_id, "alarm", "Open", datetime.now(timezone.utc).isoformat(timespec="seconds")))
                inc = cur.lastrowid
            self.latest["incident_id"] = inc
            await self.rt.audit("agent", "run_started", detail=f"{dt_id} ({trigger}), incident {inc}")
            await self._set_status("running")
            why = "the system noticed a new alarm and started by itself" if trigger == "auto" else "you pressed Run"
            await self._emit({"type": "agent_beat", "run_id": rid, "dt_id": dt_id, "index": 0, "step": STEPS[0], "actor": "system",
                              "text": f"Case {inc} opened for {dt_id}: {why}.", "spotlight": {"dt_id": dt_id, "kind": "tower"}})
            graph = NetworkAgent(self.rt.sim, lineage_store, self.llm, self._emit, self.rt.audit, self._push_actions, getattr(self.rt, "mark", None), self._notify).build(MemorySaver())
            cfg = {"configurable": {"thread_id": str(rid)}}
            await graph.ainvoke({"run_id": rid, "dt_id": dt_id, "steps": [], "facts": {}, "incident_id": inc, "round": 0}, cfg)
            while (await graph.aget_state(cfg)).next:          # graph is paused waiting for the human
                await self._set_status("awaiting_approval")
                while P.pending_count(inc) > 0:
                    self._decided.clear()
                    await self._decided.wait()
                await self._set_status("running")
                await graph.ainvoke(Command(resume=True), cfg)
            await self._set_status("finished")
            await self.rt.broadcast({"type": "kpis_changed"})
        except asyncio.CancelledError:
            with db.connect() as con:
                con.execute("UPDATE actions SET status='cancelled' WHERE incident_id=? AND status='pending'", (self.latest["incident_id"],))
            await self._push_actions()
            await self._set_status("cancelled")
            await self.rt.audit("agent", "run_cancelled", detail="Run cancelled; pending actions were not applied")
        except Exception as e:
            await self.rt.audit("agent", "run_failed", detail=repr(e))
            await self._set_status("failed")
        finally:
            self.running = False
            self.task = None
        return True

    async def _notify(self, action: dict, work_order: str) -> str:
        """Send the crew the work order: Activepieces if it is up, otherwise the on-screen mailbox."""
        msg = AP.build_message(action, work_order)
        via = await AP.send(msg)
        row = AP.store(msg, via)
        if via == "activepieces":
            await self.rt.audit("activepieces", "notification_sent", "Orchestrate", f"{work_order} posted to the Activepieces webhook")
        else:
            reason = "not configured" if not AP.configured() else "not reachable"
            await self.rt.audit("system", "notification_mailbox", "Orchestrate", f"{work_order}: Activepieces {reason}, message shown in the on-screen mailbox")
        await self.rt.broadcast({"type": "mailbox", "message": row})
        return via

    def abort(self) -> bool:
        if self.task and not self.task.done():
            self.task.cancel()
            return True
        return False

    # ---------- the human's decision ----------
    async def decide(self, action_id: int, decision: str, reason: str | None = None) -> dict:
        assert decision in ("approve", "reject")
        with db.connect() as con:
            row = con.execute("SELECT * FROM actions WHERE id=?", (action_id,)).fetchone()
        if row is None:
            raise DecisionError(404, "No such action")
        if row["status"] != "pending":
            raise DecisionError(409, f"Action is already {row['status']}")
        if not self.running or not self.latest or self.latest.get("incident_id") != row["incident_id"]:
            raise DecisionError(409, "That action belongs to a run that is no longer active")
        if self.latest["status"] != "awaiting_approval":
            raise DecisionError(409, "The agent is not ready for decisions yet")
        P.set_status(action_id, "approved" if decision == "approve" else "rejected", reason if decision == "reject" else None)
        title = P.view(row)["title"]
        await self.rt.audit("human", "action_approved" if decision == "approve" else "action_rejected",
                            "Orchestrate", f"#{action_id} {title}" + (f" (reason: {reason})" if reason else ""))
        await self._push_actions()
        what = "approved" if decision == "approve" else "rejected"
        await self._emit({"type": "agent_beat", "run_id": self.latest["run_id"], "dt_id": row["dt_id"], "index": 4, "step": STEPS[4], "actor": "human",
                          "text": f"You {what}: {title}" + (f" (reason: {reason})" if reason else "") + ".",
                          "spotlight": {"dt_id": row["dt_id"], "kind": "tower"}})
        self._decided.set()
        return next(a for a in self.latest["actions"] if a["id"] == action_id)
