"""Live runtime: simulator tick loop, WebSocket hub and the audit log.

Messages sent to browsers over /ws:
  {"type": "hello", ...}                       once, on connect
  {"type": "state", "transformers": [...]}     every tick (each number has a figure id for lineage)
  {"type": "audit", "entry": {...}}            every audit line, as it happens
"""
import asyncio
import json
import time
from collections import deque
from datetime import datetime, timezone

from fastapi import WebSocket

import config
import db
from lineage import store as lineage_store, METRICS
from sim.engine import Simulator
from agent.runner import AgentRunner


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Runtime:
    def __init__(self):
        self.sim: Simulator | None = None
        self.clients: set[WebSocket] = set()
        self.prev_status: dict[str, str] = {}
        self._task: asyncio.Task | None = None
        self.agent = AgentRunner(self)
        self.history: dict[str, deque] = {}     # per transformer: recent readings for the before/after charts
        self.markers: dict[str, list] = {}      # per transformer: moments when a fix was applied

    # ---------- lifecycle ----------
    async def start(self):
        db.init_db()
        with db.connect() as con:
            empty = con.execute("SELECT COUNT(*) FROM transformers").fetchone()[0] == 0
        if empty:
            db.seed()
        self.sim = Simulator()
        self.prev_status = {s["id"]: s["status"] for s in self.sim.all_states(settled=True)}
        await self.audit("system", "runtime_started", detail=f"{len(self.prev_status)} transformers")
        self._task = asyncio.create_task(self._loop())

    async def stop(self):
        if self._task:
            self._task.cancel()

    # ---------- audit log ----------
    async def audit(self, actor: str, event: str, step: str | None = None, detail: str | None = None) -> dict:
        ts = _now()
        with db.connect() as con:
            cur = con.execute("INSERT INTO audit_log (ts,actor,step,event,detail) VALUES (?,?,?,?,?)",
                              (ts, actor, step, event, detail))
            entry = {"id": cur.lastrowid, "ts": ts, "actor": actor, "step": step, "event": event, "detail": detail}
        await self.broadcast({"type": "audit", "entry": entry})
        return entry

    def recent_audit(self, limit: int = 100) -> list[dict]:
        with db.connect() as con:
            rows = con.execute("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return [dict(r) for r in reversed(rows)]

    # ---------- state ----------
    def snapshot(self, settled: bool = False) -> dict:
        states = self.sim.all_states(settled)
        for s in states:
            fids = lineage_store.register_state(s)
            s["figures"] = {k: f"{s['id']}:{k}" for k in METRICS if k in s}
        return {"type": "state", "ts": _now(), "transformers": states}

    def mark(self, dt_id: str, label: str) -> None:
        self.markers.setdefault(dt_id, []).append({"t": time.time(), "label": label})

    def history_for(self, dt_id: str) -> dict:
        return {"dt_id": dt_id, "points": list(self.history.get(dt_id, [])), "markers": self.markers.get(dt_id, [])}

    async def push_state(self, settled: bool = False):
        snap = self.snapshot(settled)
        now = time.time()
        for s in snap["transformers"]:
            self.history.setdefault(s["id"], deque(maxlen=240)).append(
                {"t": round(now, 1), "loading_pct": s["loading_pct"], "top_oil_c": s["top_oil_c"], "min_voltage_v": s["min_voltage_v"]})
        await self._detect_changes(snap["transformers"])
        await self.broadcast(snap)

    async def _detect_changes(self, states: list[dict]):
        for s in states:
            old = self.prev_status.get(s["id"])
            if old != s["status"]:
                self.prev_status[s["id"]] = s["status"]
                if s["status"] == "alarm" and config.AGENT_AUTORUN and s["id"] not in self.agent.auto_handled and not self.agent.running:
                    self.agent.auto_handled.add(s["id"])
                    asyncio.create_task(self.agent.run(s["id"], "auto"))
                if s["status"] == "ok":
                    self.agent.auto_handled.discard(s["id"])
                await self.audit("simulator", "status_change", detail=(
                    f"{s['id']} {old} -> {s['status']} (loading {s['loading_pct']}%, top-oil {s['top_oil_c']} C, "
                    f"min voltage {s['min_voltage_v']} V)"))

    async def _loop(self):
        while True:
            try:
                self.sim.tick(config.TICK_SECONDS)
                await self.push_state()
            except Exception as e:   # keep the loop alive; show the problem in the audit log
                await self.audit("system", "tick_error", detail=repr(e))
            await asyncio.sleep(config.TICK_SECONDS)

    # ---------- websocket hub ----------
    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.clients.add(ws)
        await ws.send_text(json.dumps({"type": "hello", "audit": self.recent_audit(50), "agent": self.agent.latest}))
        await ws.send_text(json.dumps(self.snapshot()))

    def disconnect(self, ws: WebSocket):
        self.clients.discard(ws)

    async def broadcast(self, msg: dict):
        text = json.dumps(msg)
        for ws in list(self.clients):
            try:
                await ws.send_text(text)
            except Exception:
                self.clients.discard(ws)


runtime = Runtime()
