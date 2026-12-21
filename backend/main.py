"""Network Health Copilot: FastAPI entry point."""
import asyncio
import contextlib
from typing import Literal

import httpx
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from fastapi.middleware.cors import CORSMiddleware

import config
from fastapi import HTTPException
from lineage import store as lineage_store

from runtime import runtime
import kpis
from agent.runner import DecisionError


@contextlib.asynccontextmanager
async def lifespan(app: FastAPI):
    await runtime.start()
    yield
    await runtime.stop()


app = FastAPI(title="Network Health Copilot", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


async def _reachable(url: str) -> bool:
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            await client.get(url)
        return True
    except Exception:
        return False


@app.get("/api/health")
async def health():
    """Status pills shown in the header: backend, Ollama, Activepieces."""
    return {
        "backend": "ok",
        "ollama": "up" if await _reachable(config.OLLAMA_URL) else "down",
        "ollama_model": config.OLLAMA_MODEL,
        "activepieces": "up" if await _reachable("http://localhost:8080") else "down",
    }


@app.get("/api/lineage")
async def lineage_list():
    return sorted(lineage_store.figures)


@app.get("/api/lineage/{figure_id}")
async def lineage_get(figure_id: str):
    g = lineage_store.get(figure_id)
    if g is None:
        raise HTTPException(404, f"No lineage recorded for {figure_id}")
    return g


# ---------- live state, causes, audit ----------
class Cause(BaseModel):
    cause: Literal["add_chargers", "outdoor_temp", "hour", "add_houses"]
    dt_id: str | None = None
    phase: Literal["L1", "L2", "L3"] | None = None
    n: int = 1
    value: float | None = None


@app.get("/api/state")
async def state():
    return runtime.snapshot()


@app.post("/api/causes")
async def set_cause(c: Cause):
    """The control panel changes a cause; the simulator recalculates everything."""
    sim = runtime.sim
    if c.cause == "add_chargers":
        if not (c.dt_id and c.phase and 1 <= c.n <= 30):
            raise HTTPException(422, "add_chargers needs dt_id, phase and n between 1 and 30")
        sim.add_chargers(c.dt_id, c.phase, c.n)
        text = f"Added {c.n} EV chargers (22 kW) on phase {c.phase} at {c.dt_id}"
    elif c.cause == "add_houses":
        if not (c.dt_id and 1 <= c.n <= 100):
            raise HTTPException(422, "add_houses needs dt_id and n between 1 and 100")
        sim.add_houses(c.dt_id, c.n)
        text = f"Connected {c.n} new houses at the far end of the {c.dt_id} feeder"
    elif c.cause == "outdoor_temp":
        if c.value is None or not (-5 <= c.value <= 55):
            raise HTTPException(422, "outdoor_temp needs value between -5 and 55")
        sim.set_outdoor_temp(c.value)
        text = f"Outdoor temperature set to {c.value} C"
    else:
        if c.value is None or not (0 <= c.value <= 23):
            raise HTTPException(422, "hour needs value between 0 and 23")
        sim.set_hour(int(c.value))
        text = f"Time of day set to {int(c.value):02d}:00"
    await runtime.audit("human", "cause_changed", detail=text)
    await runtime.push_state()
    return {"ok": True, "detail": text}


@app.post("/api/reset")
async def reset():
    if runtime.agent.abort():
        await asyncio.sleep(0.05)
    runtime.sim.reset()
    runtime.history.clear()
    runtime.markers.clear()
    await runtime.audit("human", "scenario_reset", detail="Simulator returned to the healthy baseline")
    await runtime.push_state(settled=True)
    return {"ok": True}


class RunRequest(BaseModel):
    dt_id: str


@app.post("/api/agent/run")
async def agent_run(r: RunRequest):
    if runtime.agent.running:
        raise HTTPException(409, "The agent is already running")
    import asyncio
    asyncio.create_task(runtime.agent.run(r.dt_id, "manual"))
    return {"ok": True}


class Reject(BaseModel):
    reason: str | None = None


@app.post("/api/actions/{action_id}/approve")
async def approve(action_id: int):
    try:
        return await runtime.agent.decide(action_id, "approve")
    except DecisionError as e:
        raise HTTPException(e.status, e.msg)


@app.post("/api/actions/{action_id}/reject")
async def reject(action_id: int, body: Reject | None = None):
    try:
        return await runtime.agent.decide(action_id, "reject", (body.reason if body else None) or None)
    except DecisionError as e:
        raise HTTPException(e.status, e.msg)


@app.get("/api/mailbox")
async def mailbox():
    from integrations import activepieces as AP
    return AP.list_messages()


@app.get("/api/history/{dt_id}")
async def history(dt_id: str):
    return runtime.history_for(dt_id)


@app.get("/api/kpis")
async def get_kpis():
    return kpis.compute(lineage_store)


@app.get("/api/agent/latest")
async def agent_latest():
    return runtime.agent.latest


@app.get("/api/audit")
async def audit(limit: int = 100):
    return runtime.recent_audit(min(limit, 500))


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await runtime.connect(ws)
    try:
        while True:
            await ws.receive_text()   # we only push; this keeps the socket open
    except WebSocketDisconnect:
        runtime.disconnect(ws)
