import { useEffect, useRef, useState } from "react";
import { useLive } from "./lib/useLive";
import { LineageProvider } from "./components/Fig";
import StageShell from "./components/hud/StageShell";
import Boot from "./components/hud/Boot";

type Health = { backend: string; ollama: string; activepieces: string };

export default function App() {
  const { tx, audit, connected, run } = useLive();
  const [selected, setSelected] = useState("DT-08");
  const [focus, setFocus] = useState(0);   // bump to make the map fly even when the same transformer is picked again
  const select = (id: string) => { setSelected(id); setFocus((n) => n + 1); };
  const [health, setHealth] = useState<Health | null>(null);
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
  const runAgent = (id?: string) => fetch("/api/agent/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dt_id: id ?? selected }) });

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
