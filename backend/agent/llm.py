"""Thin Ollama client. The LLM only writes words; it never supplies numbers."""
import time

import httpx

import config


class OllamaClient:
    def __init__(self, url: str | None = None, model: str | None = None):
        self.url = url or config.OLLAMA_URL
        self.model = model or config.OLLAMA_MODEL
        self._ok_until = 0.0
        self._ok = False

    async def available(self) -> bool:
        """Cached for 10 s so a stopped Ollama does not slow every step."""
        if time.monotonic() < self._ok_until:
            return self._ok
        try:
            async with httpx.AsyncClient(timeout=1.5) as c:
                r = await c.get(f"{self.url}/api/tags")
                self._ok = r.status_code == 200
        except Exception:
            self._ok = False
        self._ok_until = time.monotonic() + 10
        return self._ok

    async def chat(self, system: str, user: str, json_mode: bool = False, max_tokens: int = 260) -> str:
        payload = {
            "model": self.model, "stream": False, "think": False,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "options": {"temperature": 0.2, "num_predict": max_tokens},
        }
        if json_mode:
            payload["format"] = "json"
        async with httpx.AsyncClient(timeout=90) as c:
            r = await c.post(f"{self.url}/api/chat", json=payload)
            r.raise_for_status()
            text = r.json()["message"]["content"]
        if "</think>" in text:
            text = text.split("</think>")[-1]
        return text.strip()
