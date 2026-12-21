"""Runs the agent graph, streams every step to the browser, and keeps the latest run for new clients."""
import asyncio
from datetime import datetime, timezone

import config
import db
from agent.graph import NetworkAgent, STEPS
from agent.llm import OllamaClient
from lineage import store as lineage_store


class AgentRunner:
    def __init__(self, rt):
        self.rt = rt
        self.llm = OllamaClient()
        self.running = False
        self.run_id = 0
        self.latest: dict | None = None
        self.auto_handled: set[str] = set()

    async def _emit(self, ev: dict):
        if self.latest is not None and ev["type"] == "agent_step":
            steps = [s for s in self.latest["steps"] if s["index"] != ev["index"]]
            self.latest["steps"] = sorted(steps + [ev], key=lambda s: s["index"])
        await self.rt.broadcast(ev)

    async def run(self, dt_id: str, trigger: str = "manual") -> bool:
        if self.running:
            return False
        self.running = True
        self.run_id += 1
        rid = self.run_id
        self.latest = {"run_id": rid, "dt_id": dt_id, "status": "running", "trigger": trigger, "steps": [], "step_names": STEPS}
        try:
            with db.connect() as con:
                cur = con.execute("INSERT INTO incidents (dt_id,kind,status,opened_at) VALUES (?,?,?,?)",
                                  (dt_id, "alarm", "Open", datetime.now(timezone.utc).isoformat(timespec="seconds")))
                self.latest["incident_id"] = cur.lastrowid
            await self.rt.audit("agent", "run_started", detail=f"{dt_id} ({trigger}), incident {self.latest['incident_id']}")
            await self.rt.broadcast({"type": "agent_run", **{k: v for k, v in self.latest.items() if k != "steps"}})
            graph = NetworkAgent(self.rt.sim, lineage_store, self.llm, self._emit, self.rt.audit).build()
            await graph.ainvoke({"run_id": rid, "dt_id": dt_id, "steps": [], "facts": {}})
            self.latest["status"] = "finished"
        except Exception as e:
            self.latest["status"] = "failed"
            await self.rt.audit("agent", "run_failed", detail=repr(e))
        finally:
            self.running = False
            await self.rt.broadcast({"type": "agent_run", **{k: v for k, v in self.latest.items() if k != "steps"}})
        return True
