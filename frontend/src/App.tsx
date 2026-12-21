import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { useLive } from "./lib/useLive";
import { LineageProvider } from "./components/Fig";
import ControlPanel from "./components/ControlPanel";
import KpiStrip from "./components/KpiStrip";
import Mailbox from "./components/Mailbox";
import TransformerTiles from "./components/TransformerTiles";
import Detail from "./components/Detail";
import AuditLog from "./components/AuditLog";
import AgentTimeline from "./components/AgentTimeline";
import MapScene from "./components/MapScene";

const TransformerCard3D = lazy(() => import("./components/TransformerCard3D"));   // three.js loads on demand

type Health = { backend: string; ollama: string; activepieces: string };

function Pill({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span className="flex items-center gap-2 rounded-full border border-white/10 px-3 py-1 text-xs">
      <span className={`h-2 w-2 rounded-full ${ok ? "bg-green" : "bg-warn"}`} />{label}
    </span>
  );
}

export default function App() {
  const { tx, audit, connected, run } = useLive();
  const [selected, setSelected] = useState("DT-08");
  const [focus, setFocus] = useState(0);   // bump to make the map fly even when the same transformer is picked again
  const select = (id: string) => { setSelected(id); setFocus((n) => n + 1); };
  const [health, setHealth] = useState<Health | null>(null);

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

  return (
    <LineageProvider>
      <div className="mx-auto flex min-h-full max-w-[1500px] flex-col gap-4 p-4 md:p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            {/* Logo on a white badge = the brand book's "full colour with background" variant; never recoloured, stretched or shadowed */}
            <span className="grid place-items-center rounded-xl bg-white px-4 py-2.5">
              <img src="/esyasoft-logo.png" alt="Esyasoft" width={151} height={31} className="block h-[31px] w-[151px] max-w-none" />
            </span>
            <div className="border-l border-white/15 pl-4">
              <h1 className="text-2xl text-white md:text-3xl">Network Health Copilot</h1>
              <p className="text-sm text-mist/70">Distribution network, Pune · synthetic data · {alarms ? <b className="text-alert">{alarms} in alarm</b> : "all transformers healthy"}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Pill label="Simulator" ok={connected} />
            <Pill label="Ollama" ok={health?.ollama === "up"} />
            <Pill label="Activepieces" ok={health?.activepieces === "up"} />
          </div>
        </header>

        <KpiStrip />

        <div className="grid flex-1 gap-4 lg:grid-cols-[340px_1fr]">
          <ControlPanel tx={tx} selected={selected} onSelect={select} />
          <div className="flex min-w-0 flex-col gap-4">
            <MapScene tx={tx} selected={selected} focus={focus} onSelect={select} />
            <TransformerTiles tx={tx} selected={selected} onSelect={select} />
            <div className="grid gap-4 xl:grid-cols-2">
              <Suspense fallback={<div className="glass h-[380px]" />}>
                <TransformerCard3D t={tx.find((t) => t.id === selected)} />
              </Suspense>
              <Detail t={tx.find((t) => t.id === selected)} />
            </div>
            <AgentTimeline run={run} selected={selected} onRun={() => fetch("/api/agent/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dt_id: selected }) })} />
            <div className="grid h-[300px] gap-4 xl:grid-cols-2"><Mailbox /><AuditLog audit={audit} /></div>
          </div>
        </div>
      </div>
    </LineageProvider>
  );
}
