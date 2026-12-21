import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { useLive } from "./lib/useLive";
import { LineageProvider } from "./components/Fig";
import ControlPanel from "./components/ControlPanel";
import Mailbox from "./components/Mailbox";
import TopBar from "./components/cockpit/TopBar";
import BottomStrip from "./components/cockpit/BottomStrip";
import Drawer from "./components/cockpit/Drawer";
import ChartsPanel from "./components/cockpit/ChartsPanel";
import Detail from "./components/Detail";
import AuditLog from "./components/AuditLog";
import LivePanel from "./components/LivePanel";
import ErrorBoundary from "./components/ErrorBoundary";
import StageShell from "./components/hud/StageShell";
import Boot from "./components/hud/Boot";

const IsoCity = lazy(() => import("./components/IsoCity"));   // 3D city loads on demand
const TransformerCard3D = lazy(() => import("./components/TransformerCard3D"));   // three.js loads on demand

function useWide() {
  const q = "(min-width: 1024px)";
  const [w, setW] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const m = window.matchMedia(q); const f = () => setW(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  return w;
}

type Health = { backend: string; ollama: string; activepieces: string };

export default function App() {
  const { tx, audit, connected, run } = useLive();
  const [selected, setSelected] = useState("DT-08");
  const [focus, setFocus] = useState(0);   // bump to make the map fly even when the same transformer is picked again
  const select = (id: string) => { setSelected(id); setFocus((n) => n + 1); };
  const [health, setHealth] = useState<Health | null>(null);
  const [drawer, setDrawer] = useState<null | "details" | "charts" | "audit" | "mailbox">(null);
  const [mailCount, setMailCount] = useState(0);
  const wide = useWide();
  const [tab, setTab] = useState<"map" | "agent" | "causes">("map");

  useEffect(() => {
    const load = () => fetch("/api/mailbox").then((r) => r.json()).then((d) => setMailCount(d.length)).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const load = () => fetch("/api/health").then((r) => r.json()).then(setHealth).catch(() => setHealth(null));
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const alarmIds = tx.filter((t) => t.status === "alarm").map((t) => t.id);
  const alarms = alarmIds.length;

  // Camera follows the action: when a transformer newly goes into alarm, select it (the map flies there).
  const seen = useRef<Set<string>>(new Set());
  useEffect(() => {
    const fresh = alarmIds.filter((id) => !seen.current.has(id));
    seen.current = new Set(alarmIds);
    if (fresh.length) select(fresh[0]);
  }, [alarmIds.join()]);

  const cur = tx.find((t) => t.id === selected);
  const live = run && (run.status === "running" || run.status === "awaiting_approval");
  const lastSpot = live ? [...(run!.beats ?? [])].reverse().find((b) => b.spotlight) : undefined;
  const spotlight = lastSpot ? { ...lastSpot.spotlight!, dt_id: lastSpot.dt_id, actor: lastSpot.actor, step: lastSpot.step } : null;
  const diag = run?.steps.find((x) => x.index === 2 && x.status === "done");
  const conf = diag?.figures?.find((f) => f.key === "diagnosis_confidence");
  const pend = run?.actions.find((a) => a.status === "pending" && a.predicted);
  const preds = pend ? Object.values(pend.predicted) : [];
  const ghost = preds.find((p) => /loading/i.test(p.label))?.after;
  const first = preds[0];
  const ghostText = first ? `${first.label} ${first.before} → ${first.after} ${first.unit}` : undefined;
  const extras = { causeLabel: diag?.extra?.cause as string | undefined, confidence: conf?.value, ghostLoading: ghost, ghostText };
  useEffect(() => { if (run?.status === "awaiting_approval") setTab("agent"); }, [run?.status, run?.run_id]);
  const runAgent = (id?: string) => fetch("/api/agent/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dt_id: id ?? selected }) });

  if (wide) {
    return (
      <LineageProvider>
        <Boot />
        {!connected && (
          <div role="alert" className="fixed left-1/2 top-[76px] z-40 -translate-x-1/2 rounded-full border border-warn/50 bg-[var(--glass-solid)] px-4 py-1.5 text-sm text-warn shadow-lg">
            Lost the connection to the simulator. Showing the last values; reconnecting automatically…
          </div>
        )}
        <StageShell tx={tx} audit={audit} run={run} connected={connected} ollama={health?.ollama === "up"} activepieces={health?.activepieces === "up"}
          selected={selected} focus={focus} select={select} spotlight={spotlight} extras={extras} alarms={alarms} mailCount={mailCount} runAgent={runAgent} />
      </LineageProvider>
    );
  }

  return (
    <LineageProvider>
      <div className="mx-auto flex h-dvh max-w-[1800px] flex-col gap-2 overflow-hidden p-2 lg:gap-3 lg:p-3">
        {!connected && (
          <div role="alert" className="rounded-xl border border-warn/50 bg-warn/10 px-4 py-1.5 text-sm text-warn">
            Lost the connection to the simulator. Showing the last values; reconnecting automatically…
          </div>
        )}
        <TopBar alarms={alarms} connected={connected} ollama={health?.ollama === "up"} activepieces={health?.activepieces === "up"}
          selected={selected} mailCount={mailCount} onOpen={setDrawer} />

        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[240px_minmax(0,1fr)_340px] xl:grid-cols-[280px_minmax(0,1fr)_420px]">
          <div className={`${tab === "causes" ? "block" : "hidden"} min-h-0 lg:order-1 lg:block`}><ControlPanel tx={tx} selected={selected} onSelect={select} /></div>
          <div className={`${tab === "map" ? "flex" : "hidden"} min-h-0 min-w-0 flex-col gap-2 lg:order-2 lg:flex lg:gap-3`}>
            <div className="min-h-[200px] flex-1">
              <ErrorBoundary name="The isometric city" className="h-full">
                <Suspense fallback={<div className="glass h-full" aria-busy="true" />}>
                  <IsoCity tx={tx} selected={selected} focus={focus} onSelect={select} spotlight={spotlight} extras={extras} />
                </Suspense>
              </ErrorBoundary>
            </div>
            <BottomStrip tx={tx} selected={selected} onSelect={select} />
          </div>
          <div className={`${tab === "agent" ? "block" : "hidden"} min-h-0 lg:order-3 lg:block`}><LivePanel run={run} selected={selected} onRun={runAgent} /></div>
        </div>

        <nav aria-label="Sections" className="grid shrink-0 grid-cols-3 gap-1 lg:hidden">
          {([["map", "Map"], ["agent", "Agent"], ["causes", "Causes"]] as const).map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined}
              className={`relative !rounded-xl py-2 text-sm ${tab === id ? "!border-green bg-green !text-deep" : ""}`}>
              {label}
              {id === "agent" && run?.status === "awaiting_approval" && tab !== "agent" && <span className="absolute right-3 top-1.5 h-2.5 w-2.5 animate-ping rounded-full bg-warn" aria-label="Waiting for your approval" />}
            </button>
          ))}
        </nav>
      </div>

      <Drawer open={drawer !== null} tab={drawer ?? "details"} onTab={(t) => setDrawer(t as typeof drawer)} onClose={() => setDrawer(null)}
        tabs={[
          { id: "details", label: `Details · ${selected}`, content: (
            <div className="space-y-3 p-3">
              <ErrorBoundary name="The 3D transformer" className="h-[320px]">
                <Suspense fallback={<div className="glass h-[320px]" aria-busy="true" />}><TransformerCard3D t={cur} /></Suspense>
              </ErrorBoundary>
              <Detail t={cur} />
            </div>) },
          { id: "charts", label: "Charts", content: <ChartsPanel dt={selected} /> },
          { id: "audit", label: "Audit log", content: <div className="h-full p-3"><AuditLog audit={audit} /></div> },
          { id: "mailbox", label: "Crew mailbox", badge: mailCount, content: <div className="h-full p-3"><Mailbox /></div> },
        ]} />
    </LineageProvider>
  );
}
