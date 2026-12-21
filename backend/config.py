"""Settings read from environment / .env (see .env.example)."""
import os
from pathlib import Path
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen3.5:4b")
ACTIVEPIECES_WEBHOOK_URL = os.getenv("ACTIVEPIECES_WEBHOOK_URL", "http://localhost:8080/api/v1/webhooks/CHANGE_ME")
DB_PATH = os.getenv("DB_PATH", str(ROOT / "backend" / "network_health.db"))
TICK_SECONDS = float(os.getenv("TICK_SECONDS", "1.0"))
