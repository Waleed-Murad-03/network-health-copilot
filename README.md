# Network Health Copilot

A prototype AI copilot for a power utility's distribution network: 12 transformers in Pune, **synthetic data only**.

- A deterministic **Python simulator** produces every number. The AI never makes one up.
- A local **LLM (Ollama)** only reasons and writes the explanations. Every number in its sentences is checked against the tool results; wording that contradicts the measurements is thrown away and a plain template is used.
- A **human approves every action**. Reject really rejects: nothing on the network changes and the agent proposes an alternative, then escalates.
- **Data lineage** on every figure: hover any number to see source table, simulator function, tool call, agent step and screen.
- Every step is written to an on-screen **audit log**.

```
Control panel (causes) -> Simulator -> SQLite -> FastAPI + WebSocket <- LangGraph agent (6 steps) -> tools (read-only)
Detect > Analyse > Diagnose > Recommend > Orchestrate (waits for you) > Restore & learn
Approve -> Activepieces webhook (or the on-screen Crew mailbox when it is not running)
```

## Run it (Windows PowerShell)

You need Python 3.12, Node 20+, and (optional but recommended) [Ollama](https://ollama.com) with the model pulled:

```powershell
ollama pull qwen3.5:4b
```

Backend (terminal 1):
```powershell
python -m venv .venv
.venv\Scripts\pip install -r backend\requirements.txt
copy .env.example .env
cd backend
..\.venv\Scripts\uvicorn main:app --port 8000
```

Frontend (terminal 2):
```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The pills in the header show whether the simulator, Ollama and Activepieces are reachable.
Everything works with Ollama stopped (template wording) and with Activepieces stopped (mailbox). The 3D map needs internet for map tiles; offline it shows a plain dark background.

Tests: `cd backend; ..\.venv\Scripts\python -m pytest -q` (49 tests, no Ollama needed).

Settings are in `.env` (see `.env.example`). Optional Activepieces setup: [docs/ACTIVEPIECES.md](docs/ACTIVEPIECES.md).

## Demo script (about 5 minutes)

**Scenario 1: transformer overheating at the EV hub**

1. Point out the header pills, the KPI strip (all zero) and the map. Hover any number: the lineage diagram appears.
2. Click **Scenario 1: EV hub**. Eight chargers land on one phase of DT-08 (Kharadi EV Charging Hub). Watch the column turn red, rings pulse, the camera fly in, and the 3D transformer glow hot.
3. The agent starts by itself. **Detect, Analyse, Diagnose** appear one by one. Diagnosis: "EV charging bunched on one phase", about 93% confidence. Hover the confidence to see which evidence produced it.
4. **Recommend** shows two action cards with why, expected result (simulated, nothing changed yet), reversibility and confidence.
5. Click **Reject** on "Stagger charging", type a reason. Show that the transformer is unchanged (loading still above 100%).
6. Click **Approve** on the re-phasing work order. The simulator applies it, a work order appears in the **Crew mailbox** (or goes out through Activepieces), and **Restore & learn** shows before/after charts and numbers, a saved lesson, and updated KPIs.
7. Open the **Audit log**: every step, tool call, AI call, rejection (with your reason) and approval is there.

*Bonus: Reset, run Scenario 1 again. The cards now say "restored the transformer 1 of 1 time" (the agent learned). Reject both fixes, then reject the alternatives: the agent escalates to the duty engineer and changes nothing.*

**Scenario 2: low voltage at end-of-feeder homes**

1. Click **Reset**, then **Scenario 2: low voltage**. Twenty homes connect at the far end of DT-04's feeder; voltage falls to 212 V, below the 216 V floor.
2. The agent diagnoses "tap never adjusted" and recommends a +2.5% tap change work order. Approve it. Voltage rises to 218 V and the chart shows the fix.

**Things to say**

- "The numbers never come from the AI: hover one and see the chain back to the database."
- "If the AI writes a number that isn't in the tool results, or says a breached limit is fine, the sentence is rejected and replaced."
- "Nothing happens without a person's approval, and Reject is real."

## Project layout

| Folder | What is in it |
|---|---|
| `backend/sim` | Physics: loading, top-oil and hot-spot temperature, ageing, imbalance, end-of-feeder voltage; what-if runs on a copy |
| `backend/agent` | LangGraph agent, read-only tools, action planner, Ollama client, number and meaning guard |
| `backend/lineage.py` | Records where every figure comes from |
| `backend/integrations` | Activepieces webhook + mailbox |
| `frontend/src` | React, Tailwind, MapLibre + deck.gl map, react-three-fiber transformer card |
| `docker/activepieces` | Optional local Activepieces |

## Known limits

- Synthetic data and a simplified physical model: a demonstration, not an operations tool.
- The small local model is slow (roughly 15 to 45 seconds per sentence) and sometimes writes wording that gets rejected; the template wording is then shown (labelled "Template wording").
- The Activepieces Docker setup is documented but was only tested against a stand-in webhook server.
- Branding follows the brand book; the logo sits on a white badge so it stays readable on the dark page.
