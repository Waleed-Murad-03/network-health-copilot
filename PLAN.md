# Network Health Copilot: Plan

A live, local-only prototype of a "Network health" agent for a power utility. A deterministic Python simulator produces every number; a LangGraph agent (Ollama) only reasons and explains over tool results; a human approves every action; every figure has data lineage. Synthetic data only.

## Defaults
- City: Pune, 12 transformers DT-01..DT-12 (one is the EV Charging Hub)
- LLM: `qwen3.5:4b` via Ollama (configurable in `.env`); template wording if Ollama is down
- Basemap: MapLibre dark style online, plain Deep Blue offline
- Ports: backend 8000, Vite 5173, Activepieces 8080
- Brand: Deep Blue #181C34, Vibrant Green #3BB44A, Muted Olive #59574C, white / #D0CFD3, Barlow; orange/red only for warnings

## Architecture
Control panel (causes) -> Simulator (pure Python) -> SQLite -> FastAPI + WebSocket <- LangGraph agent (6 steps) -> tools that only read the simulator. Every figure carries a lineage chain: source table > simulator function > tool call > agent step > screen. Approve posts to an Activepieces webhook; if it is not running, the message shows in an on-screen mailbox. Reject changes nothing and the agent re-plans. Every step is written to an on-screen audit log.

## Checklist (each step ends with a commit and push)
- [x] 0. Save PLAN.md; create .gitignore (incl. reference/); push
- [x] 1. Skeleton: FastAPI health + Vite/Tailwind/Barlow brand tokens + .env.example + README
- [x] 2. SQLite schema + synthetic Pune data
- [x] 3. Simulator physics, causes, unit tests (both scenarios)
- [x] 4. Lineage engine + /api/lineage + tests
- [x] 5. WebSocket live state + audit log backend
- [x] 6. Frontend shell: layout, control panel, live numbers, lineage hover diagram
- [x] 7. 3D map: markers, rising columns, pulsing rings, fly-to
- [ ] 8. 3D transformer card with heat glow
- [ ] 9. LangGraph agent: tools, Ollama client, number validator, Detect > Analyse > Diagnose
- [ ] 10. Recommend > Orchestrate with approval interrupt; Approve/Reject + tests
- [ ] 11. Restore & learn; before/after charts; KPIs
- [ ] 12. Activepieces Docker + webhook + offline mailbox
- [ ] 13. Scenario 2 (low voltage / tap) end to end
- [ ] 14. Polish: animation, responsive, error states, accessibility, performance
- [ ] 15. Full demo run-through, README + demo script, final push

## Verification
- `pytest backend` passes
- Scenario 1: chargers on one phase + higher temperature turns a transformer red, 6 steps stream, hovering any number shows lineage
- Reject leaves the simulator unchanged; Approve reaches Activepieces or the mailbox
- Scenario 2: tap change restores end-of-feeder voltage to 216 V or more
- App works with Ollama stopped; UI numbers always equal simulator output
- `git ls-files | grep reference` is empty; no customer names in the repo
