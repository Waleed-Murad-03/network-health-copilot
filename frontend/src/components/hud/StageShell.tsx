import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import type { AgentRun, AuditEntry, Tx } from "../../lib/types";
import type { SpotExtras, Spotlight } from "../IsoCity";
import ControlPanel from "../ControlPanel";
import Mailbox from "../Mailbox";
import Detail from "../Detail";
import AuditLog from "../AuditLog";
import LivePanel from "../LivePanel";
import ErrorBoundary from "../ErrorBoundary";
import ChartsPanel from "../cockpit/ChartsPanel";
import BottomStrip from "../cockpit/BottomStrip";
import HudTopBar from "./HudTopBar";
import Rail from "./Rail";
import Dock from "./Dock";
import Ticker from "./Ticker";
import MissionIsland from "./MissionIsland";
import Toasts from "./Toasts";
import CommandPalette, { type Command } from "./CommandPalette";
import ContextMenu from "./ContextMenu";
import { toggleTheme } from "../../lib/theme";
import { postCause, resetScenario } from "../../lib/api";
import { agentAt } from "../../lib/agents";
import { PANEL_LABEL, type PanelId } from "./icons";

const IsoCity = lazy(() => import("../IsoCity"));
const TransformerCard3D = lazy(() => import("../TransformerCard3D"));

export interface StageProps {
  tx: Tx[]; audit: AuditEntry[]; run: AgentRun | null; connected: boolean; ollama: boolean; activepieces: boolean;
  selected: string; focus: number; select: (id: string) => void; spotlight: Spotlight | null; extras: SpotExtras;
  alarms: number; mailCount: number; runAgent: (id?: string) => void;
}

const innerHeightNow = () => window.innerHeight;
const useWidth = () => {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  return w;
};

/** Full-screen city with floating glass pieces on top (macOS-style). */
export default function StageShell(p: StageProps) {
  const [panel, setPanel] = useState<PanelId | null>("agent");
  const width = useWidth();
  const phone = width < 640, tablet = width >= 640 && width < 1024;
  const dockW = phone ? width - 16 : Math.round(Math.min(440, Math.max(tablet ? 320 : 340, width * (tablet ? 0.42 : 0.3))));
  const open = panel !== null;
  const close = useCallback(() => setPanel(null), []);
  const pick = (id: PanelId) => setPanel((cur) => (cur === id ? null : id));

  // a decision is needed, or a new run starts: bring the agent into view
  const runId = p.run?.run_id, status = p.run?.status;
  useEffect(() => { if (status === "awaiting_approval") setPanel("agent"); }, [status, runId]);

  const [manual, setManual] = useState(false);
  const [pal, setPal] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPal((v) => !v); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);
  // auto camera: fly to the transformer the agent is working on, each time the step changes, unless the user panned away
  const stepKey = p.run?.beats?.length ? p.run.beats[p.run.beats.length - 1].step : "";
  const live = status === "running" || status === "awaiting_approval";
  const { select: sel } = p;
  useEffect(() => { if (live && !manual && p.run) sel(p.run.dt_id); }, [stepKey, runId]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!live) setManual(false); }, [live]);
  const resume = () => { setManual(false); if (p.run) sel(p.run.dt_id); };

  const commands: Command[] = [
    ...(["agent", "causes", "details", "charts", "audit", "mailbox"] as PanelId[]).map((id) => ({ id: "open-" + id, label: `Open ${PANEL_LABEL[id]}`, hint: "Panel", run: () => setPanel(id) })),
    ...p.tx.map((t) => ({ id: "tx-" + t.id, label: `Go to ${t.id} · ${t.name}`, hint: t.status, run: () => p.select(t.id) })),
    { id: "s1", label: "Run Scenario 1: EV hub", hint: "Causes", run: () => { p.select("DT-08"); postCause({ cause: "add_chargers", dt_id: "DT-08", phase: "L2", n: 8 }).catch(() => {}); } },
    { id: "s2", label: "Run Scenario 2: low voltage", hint: "Causes", run: () => { p.select("DT-04"); postCause({ cause: "add_houses", dt_id: "DT-04", n: 20 }).catch(() => {}); } },
    { id: "reset", label: "Reset to the healthy baseline", hint: "Causes", run: () => { resetScenario(); } },
    { id: "theme", label: "Switch light / dark theme", hint: "Look", run: toggleTheme },
  ];
  const menuItems = menu ? [
    { label: "Select", run: () => p.select(menu.id) },
    { label: "Run agent here", run: () => { p.select(menu.id); p.runAgent(menu.id); setPanel("agent"); } },
    { label: "Details", run: () => { p.select(menu.id); setPanel("details"); } },
    { label: "Charts", run: () => { p.select(menu.id); setPanel("charts"); } },
  ] : [];

  const cur = p.tx.find((t) => t.id === p.selected);
  const agentState = status === "awaiting_approval" ? "approval" : status === "running" ? "running" : "idle";
  const stepIdx = p.run?.steps.length ? Math.max(...p.run.steps.map((x) => x.index)) : -1;
  const who = live ? agentAt(stepIdx) : undefined;
  const subtitle: Partial<Record<PanelId, string>> = {
    agent: who ? `Agent ${stepIdx + 1} of 6 · ${who.step} · ${p.run!.dt_id}` : p.run ? `${p.run.dt_id} · ${status === "awaiting_approval" ? "waiting for you" : status === "running" ? "working" : "last run finished"}` : "Starts by itself on an alarm",
    causes: "Change what happens on the network", details: cur ? `${cur.id} · ${cur.name}` : undefined, charts: `Live history of ${p.selected}`, audit: "Every step the system took", mailbox: "Work orders sent after you approve",
  };
  const insets = phone ? { l: 8, r: 8, t: 68, b: open ? Math.round(innerHeightNow() * 0.56) + 96 : 96 } : { l: 92, r: open ? dockW + 24 : 12, t: 80, b: 84 };

  return (
    <div className="fixed inset-0 overflow-hidden">
      <ErrorBoundary name="The isometric city" className="h-full">
        <Suspense fallback={<div className="absolute inset-0" aria-busy="true" />}>
          <IsoCity stage insets={insets} tx={p.tx} selected={p.selected} focus={p.focus} onSelect={p.select} onMenu={(id, x, y) => setMenu({ id, x, y })} onManual={() => setManual(true)} spotlight={p.spotlight} extras={p.extras} />
        </Suspense>
      </ErrorBoundary>

      <HudTopBar phone={phone} alarms={p.alarms} connected={p.connected} ollama={p.ollama} activepieces={p.activepieces} />
      <MissionIsland cx={(insets.l + width - insets.r) / 2} maxW={Math.min(560, width - insets.l - insets.r - 24)} run={p.run} onOpen={() => setPanel("agent")} manual={manual} onResume={resume} />
      <Toasts cx={(insets.l + width - insets.r) / 2} audit={p.audit} />
      <CommandPalette open={pal} onClose={() => setPal(false)} commands={commands} />
      <ContextMenu at={menu} title={menu?.id ?? ""} items={menuItems} onClose={() => setMenu(null)} />
      <Rail bar={phone} panel={panel} onPick={pick} mailCount={p.mailCount} agentState={agentState} />

      <Dock sheet={phone} open={open} title={panel === "agent" ? (who ? `${who.name} agent` : "Agent team") : panel ? PANEL_LABEL[panel] : ""} subtitle={panel ? subtitle[panel] : undefined} onClose={close} width={dockW}
        scrollable={panel === "details" || panel === "charts" || panel === "audit" || panel === "mailbox"}>
        {panel === "agent" && <LivePanel run={p.run} selected={p.selected} onRun={() => p.runAgent()} />}
        {panel === "causes" && <ControlPanel tx={p.tx} selected={p.selected} onSelect={p.select} />}
        {panel === "details" && (
          <div className="space-y-3 p-3">
            <ErrorBoundary name="The 3D transformer" className="h-[300px]">
              <Suspense fallback={<div className="glass h-[300px]" aria-busy="true" />}><TransformerCard3D t={cur} /></Suspense>
            </ErrorBoundary>
            <Detail t={cur} />
          </div>
        )}
        {panel === "charts" && <ChartsPanel dt={p.selected} />}
        {panel === "audit" && <div className="h-full p-3"><AuditLog audit={p.audit} /></div>}
        {panel === "mailbox" && <div className="h-full p-3"><Mailbox /></div>}
      </Dock>

      <div className={phone ? "hidden" : "pointer-events-none fixed bottom-3 left-[92px] z-20 flex items-center gap-3 transition-[right] duration-500"} style={{ right: open ? dockW + 24 : 12 }}>
        <div className="pointer-events-auto hidden xl:block"><Ticker run={p.run} audit={p.audit} /></div>
        <div className="pointer-events-auto min-w-0 flex-1"><BottomStrip tx={p.tx} selected={p.selected} onSelect={p.select} /></div>
      </div>
    </div>
  );
}
