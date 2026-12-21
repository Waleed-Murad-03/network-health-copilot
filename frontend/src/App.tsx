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
import AgentTimeline from "./components/AgentTimeline";
import ErrorBoundary from "./components/ErrorBoundary";

const MapScene = lazy(() => import("./components/MapScene"));   // map + deck.gl load on demand
const TransformerCard3D = lazy(() => import("./components/TransformerCard3D"));   // three.js loads on demand

type Health = { backend: string; ollama: string; activepieces: string };

export default function App() {
  const { tx, audit, connected, run } = useLive();
  const [selected, setSelected] = useState("DT-08");
  const [focus, setFocus] = useState(0);   // bump to make the map fly even when the same transformer is picked again
  const select = (id: string) => { setSelected(id); setFocus((n) => n + 1); };
  const [health, setHealth] = useState<Health | null>(null);
  const [drawer, setDrawer] = useState<null | "details" | "charts" | "audit" | "mailbox">(null);
  const [mailCount, setMailCount] = useState(0);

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
  const runAgent = () => fetch("/api/agent/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dt_id: selected }) });

  return (
    <LineageProvider>
      <div className="mx-auto flex min-h-full max-w-[1800px] flex-col gap-3 p-3 lg:h-dvh lg:overflow-hidden">
        {!connected && (
          <div role="alert" className="rounded-xl border border-warn/50 bg-warn/10 px-4 py-1.5 text-sm text-warn">
            Lost the connection to the simulator. Showing the last values; reconnecting automatically…
          </div>
        )}
        <TopBar alarms={alarms} connected={connected} ollama={health?.ollama === "up"} activepieces={health?.activepieces === "up"}
          selected={selected} mailCount={mailCount} onOpen={setDrawer} />

        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[240px_minmax(0,1fr)_340px] xl:grid-cols-[280px_minmax(0,1fr)_420px]">
          <div className="min-h-0 lg:order-1"><ControlPanel tx={tx} selected={selected} onSelect={select} /></div>
          <div className="flex min-h-0 min-w-0 flex-col gap-3 lg:order-2">
            <div className="min-h-[300px] flex-1">
              <ErrorBoundary name="The 3D map" className="h-full">
                <Suspense fallback={<div className="glass h-full" aria-busy="true" />}>
                  <MapScene tx={tx} selected={selected} focus={focus} onSelect={select} />
                </Suspense>
              </ErrorBoundary>
            </div>
            <BottomStrip tx={tx} selected={selected} onSelect={select} />
          </div>
          <div className="min-h-[420px] lg:order-3 lg:min-h-0"><AgentTimeline run={run} selected={selected} onRun={runAgent} /></div>
        </div>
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
