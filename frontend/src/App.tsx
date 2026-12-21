import { useEffect, useState } from "react";
import { useLive } from "./lib/useLive";
import { LineageProvider } from "./components/Fig";
import ControlPanel from "./components/ControlPanel";
import TransformerTiles from "./components/TransformerTiles";
import Detail from "./components/Detail";
import AuditLog from "./components/AuditLog";

type Health = { backend: string; ollama: string; activepieces: string };

function Pill({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span className="flex items-center gap-2 rounded-full border border-white/10 px-3 py-1 text-xs">
      <span className={`h-2 w-2 rounded-full ${ok ? "bg-green" : "bg-warn"}`} />{label}
    </span>
  );
}

export default function App() {
  const { tx, audit, connected } = useLive();
  const [selected, setSelected] = useState("DT-08");
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    const load = () => fetch("/api/health").then((r) => r.json()).then(setHealth).catch(() => setHealth(null));
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const alarms = tx.filter((t) => t.status === "alarm").length;

  return (
    <LineageProvider>
      <div className="mx-auto flex min-h-full max-w-[1500px] flex-col gap-4 p-4 md:p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl text-white md:text-3xl">Network Health Copilot</h1>
            <p className="text-sm text-mist/70">Distribution network, Pune · synthetic data · {alarms ? <b className="text-alert">{alarms} in alarm</b> : "all transformers healthy"}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Pill label="Simulator" ok={connected} />
            <Pill label="Ollama" ok={health?.ollama === "up"} />
            <Pill label="Activepieces" ok={health?.activepieces === "up"} />
          </div>
        </header>

        <div className="grid flex-1 gap-4 lg:grid-cols-[340px_1fr]">
          <ControlPanel tx={tx} selected={selected} onSelect={setSelected} />
          <div className="flex min-w-0 flex-col gap-4">
            <TransformerTiles tx={tx} selected={selected} onSelect={setSelected} />
            <div className="grid gap-4 xl:grid-cols-2">
              <Detail t={tx.find((t) => t.id === selected)} />
              <div className="h-[300px] xl:h-auto"><AuditLog audit={audit} /></div>
            </div>
          </div>
        </div>
      </div>
    </LineageProvider>
  );
}
