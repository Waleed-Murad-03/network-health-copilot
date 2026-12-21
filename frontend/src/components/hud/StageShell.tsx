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
import { PANEL_LABEL, type PanelId } from "./icons";

const IsoCity = lazy(() => import("../IsoCity"));
const TransformerCard3D = lazy(() => import("../TransformerCard3D"));

export interface StageProps {
  tx: Tx[]; audit: AuditEntry[]; run: AgentRun | null; connected: boolean; ollama: boolean; activepieces: boolean;
  selected: string; focus: number; select: (id: string) => void; spotlight: Spotlight | null; extras: SpotExtras;
  alarms: number; mailCount: number; runAgent: () => void;
}

const useWidth = () => {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  return w;
};

/** Full-screen city with floating glass pieces on top (macOS-style). */
export default function StageShell(p: StageProps) {
  const [panel, setPanel] = useState<PanelId | null>("agent");
  const width = useWidth();
  const dockW = Math.round(Math.min(440, Math.max(340, width * 0.3)));
  const open = panel !== null;
  const close = useCallback(() => setPanel(null), []);
  const pick = (id: PanelId) => setPanel((cur) => (cur === id ? null : id));

  // a decision is needed, or a new run starts: bring the agent into view
  const runId = p.run?.run_id, status = p.run?.status;
  useEffect(() => { if (status === "awaiting_approval") setPanel("agent"); }, [status, runId]);

  const cur = p.tx.find((t) => t.id === p.selected);
  const agentState = status === "awaiting_approval" ? "approval" : status === "running" ? "running" : "idle";
  const subtitle: Partial<Record<PanelId, string>> = {
    agent: p.run ? `${p.run.dt_id} · ${status === "awaiting_approval" ? "waiting for you" : status === "running" ? "working" : "last run finished"}` : "Starts by itself on an alarm",
    causes: "Change what happens on the network", details: cur ? `${cur.id} · ${cur.name}` : undefined, charts: `Live history of ${p.selected}`, audit: "Every step the system took", mailbox: "Work orders sent after you approve",
  };
  const insets = { l: 92, r: open ? dockW + 24 : 12, t: 80, b: 84 };

  return (
    <div className="fixed inset-0 overflow-hidden">
      <ErrorBoundary name="The isometric city" className="h-full">
        <Suspense fallback={<div className="absolute inset-0" aria-busy="true" />}>
          <IsoCity stage insets={insets} tx={p.tx} selected={p.selected} focus={p.focus} onSelect={p.select} spotlight={p.spotlight} extras={p.extras} />
        </Suspense>
      </ErrorBoundary>

      <HudTopBar alarms={p.alarms} connected={p.connected} ollama={p.ollama} activepieces={p.activepieces} />
      <Rail panel={panel} onPick={pick} mailCount={p.mailCount} agentState={agentState} />

      <Dock open={open} title={panel ? PANEL_LABEL[panel] : ""} subtitle={panel ? subtitle[panel] : undefined} onClose={close} width={dockW}
        scrollable={panel === "details" || panel === "charts" || panel === "audit" || panel === "mailbox"}>
        {panel === "agent" && <LivePanel run={p.run} selected={p.selected} onRun={p.runAgent} />}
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

      <div className="pointer-events-none fixed bottom-3 left-[92px] z-20 flex items-center gap-3 transition-[right] duration-500" style={{ right: open ? dockW + 24 : 12 }}>
        <div className="pointer-events-auto hidden xl:block"><Ticker run={p.run} audit={p.audit} /></div>
        <div className="pointer-events-auto min-w-0 flex-1"><BottomStrip tx={p.tx} selected={p.selected} onSelect={p.select} /></div>
      </div>
    </div>
  );
}
