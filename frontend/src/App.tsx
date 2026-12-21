import { useEffect, useState } from "react";

type Health = { backend: string; ollama: string; ollama_model: string; activepieces: string };

function Pill({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span className="flex items-center gap-2 rounded-full border border-white/10 px-3 py-1 text-xs">
      <span className={`h-2 w-2 rounded-full ${ok ? "bg-green" : "bg-warn"}`} />
      {label}
    </span>
  );
}

export default function App() {
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    const load = () =>
      fetch("/api/health").then((r) => r.json()).then(setHealth).catch(() => setHealth(null));
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="flex h-full flex-col p-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl text-white">Network Health Copilot</h1>
          <p className="text-sm text-mist/70">Distribution network, Pune. Synthetic data.</p>
        </div>
        <div className="flex gap-2">
          <Pill label="Backend" ok={health?.backend === "ok"} />
          <Pill label="Ollama" ok={health?.ollama === "up"} />
          <Pill label="Activepieces" ok={health?.activepieces === "up"} />
        </div>
      </header>
      <main className="mt-6 grid flex-1 place-items-center">
        <div className="glass max-w-md p-8 text-center">
          <h2 className="text-xl text-green">Skeleton ready</h2>
          <p className="mt-2">The map, simulator and agent arrive in the next steps.</p>
        </div>
      </main>
    </div>
  );
}
