"""Network Health Copilot: FastAPI entry point."""
import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import config
from fastapi import HTTPException
from lineage import store as lineage_store

app = FastAPI(title="Network Health Copilot")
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
