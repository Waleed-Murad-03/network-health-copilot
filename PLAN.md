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
- [x] 8. 3D transformer card with heat glow
- [x] 9. LangGraph agent: tools, Ollama client, number validator, Detect > Analyse > Diagnose
- [x] 10. Recommend > Orchestrate with approval interrupt; Approve/Reject + tests
- [x] 11. Restore & learn; before/after charts; KPIs
- [x] 12. Activepieces Docker + webhook + offline mailbox
- [x] 13. Scenario 2 (low voltage / tap) end to end
- [x] 14. Polish: animation, responsive, error states, accessibility, performance
- [x] 15. Full demo run-through, README + demo script, final push

## Verification
- `pytest backend` passes
- Scenario 1: chargers on one phase + higher temperature turns a transformer red, 6 steps stream, hovering any number shows lineage
- Reject leaves the simulator unchanged; Approve reaches Activepieces or the mailbox
- Scenario 2: tap change restores end-of-feeder voltage to 216 V or more
- App works with Ollama stopped; UI numbers always equal simulator output
- `git ls-files | grep reference` is empty; no customer names in the repo

## Phase 2: manager feedback redesign (steps 16 to 22)
The manager's feedback: (1) make the map **isometric**, inspired by AMI 2.0; (2) **no long scrolling**: reorganise into a one-screen cockpit; (3) always show **what is happening right now** at every agent step, in plain words, and who is acting.

Decisions: drawn isometric city (own stylised scene, works offline, brand colours; not the real street map); one-screen cockpit with drawers; live panel with plain-English headline + actor badge (RULES / SIMULATOR / AI / YOU) and a ticking checklist. Out of scope: spoken narration. Physics, approvals, lineage and Activepieces logic do not change.

Design in short:
- **Backend beats:** new `agent_beat` WebSocket events (actor, text, spotlight) emitted during each step (reading data, rules noticed a limit, AI writing, numbers checked, human decision), plus a plain headline per step; stored so a page refresh replays them.
- **Cockpit:** `100dvh` grid: top bar + KPI chips, Causes rail (left), isometric city (centre), Live panel (right), transformer strip (bottom). Details, Charts, Audit log, Mailbox open as drawers.
- **Isometric city:** react-three-fiber orthographic camera; towers (height = loading, colour = status), roads, feeder lines, flow dots, alarm rings, hover and click; MapLibre and deck.gl removed.
- **Live panel:** six-step rail, big current-step headline, actor badge, ticking checklist, finished steps collapse, approval cards inline, "Right now" line.
- **Map spotlight:** each step highlights what it is looking at.

Checklist (each step ends with tests where relevant, a browser check, a tick here, a commit and a push):
- [x] 16. Backend live narration: `agent_beat` events, step headlines, spotlight metadata, replay on refresh, tests
- [x] 17. One-screen cockpit shell: compact top bar and KPI chips, Causes rail, drawers for Details/Charts/Audit/Mailbox, bottom transformer strip, no page scroll at 1366x768, 1536x864 and 1920x1080
- [x] 18. Isometric city scene: ground, roads, towers, rings, feeders, flow dots, hover, click, camera ease; remove MapLibre and deck.gl
- [x] 19. Live panel: step rail, headline + actor badge, ticking checklist, collapsed finished steps, inline approval cards, "Right now" line
- [ ] 20. Map spotlight for each step (Detect to Restore) plus cause and confidence labels
- [ ] 21. Phone and tablet layout, accessibility (live narration for screen readers, reduced motion), performance pass
- [ ] 22. Update README and demo script for the new layout; full run-through of both scenarios and a custom one; final push
