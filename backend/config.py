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
AGENT_AUTORUN = os.getenv("AGENT_AUTORUN", "1") == "1"       # run the agent automatically when a transformer goes into alarm
AGENT_STEP_PAUSE = float(os.getenv("AGENT_STEP_PAUSE", "0.7"))  # seconds between steps so the UI reveals them one by one

RESTORE_SECONDS = float(os.getenv("RESTORE_SECONDS", "10"))  # how long Restore watches the transformer settle after a fix
BEAT_PAUSE = float(os.getenv("BEAT_PAUSE", "0.4"))  # seconds between live narration lines so a person can read them
