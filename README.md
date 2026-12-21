# Network Health Copilot

A prototype AI copilot for a power utility's distribution network (synthetic data, one Indian city). A Python simulator produces every number; a local LLM (Ollama) only reasons and explains; a human approves every action. See [PLAN.md](PLAN.md) for the roadmap.

## Run it (Windows PowerShell)

Backend (terminal 1):
```powershell
python -m venv .venv
.venv\Scripts\pip install -r backend\requirements.txt
copy .env.example .env
cd backend
..\.venv\Scripts\uvicorn main:app --reload --port 8000
```

Frontend (terminal 2):
```powershell
cd frontend
npm install
npm run dev
```
Open http://localhost:5173. The three pills show whether the backend, Ollama and Activepieces are reachable.
