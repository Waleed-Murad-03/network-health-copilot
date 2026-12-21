import { useEffect, useState } from "react";
import { Fig } from "./Fig";

interface Kpi { figure_id: string; label: string; unit: string; value: number; has_data: boolean }

export default function KpiStrip({ compact = false, hud = false }: { compact?: boolean; hud?: boolean }) {
  const [k, setK] = useState<Kpi[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => fetch("/api/kpis").then((r) => r.json()).then((d) => live && setK(d)).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => { live = false; clearInterval(t); };
  }, []);
  if (!k.length) return null;
  return (
    <section aria-label="Key figures" className={compact ? (hud ? "flex flex-nowrap gap-2 overflow-hidden" : "flex gap-2 overflow-x-auto pb-0.5 lg:flex-wrap") : "grid grid-cols-2 gap-3 md:grid-cols-5"}>
      {k.map((x) => (
        <div key={x.figure_id} className={compact ? "glass flex shrink-0 items-baseline gap-2 !rounded-lg px-3 py-1" : "glass px-4 py-3"}>
          <div className={compact ? "text-[10px] uppercase tracking-wider text-muted" : "text-[11px] uppercase tracking-wider text-muted"}>{x.label}</div>
          <div className={compact ? "text-base font-bold text-ink" : "text-2xl font-bold text-ink"}>
            {x.has_data ? <Fig id={x.figure_id} value={x.value} unit={x.unit} decimals={0} /> : <span className="text-muted" title="No data yet">–</span>}
          </div>
        </div>
      ))}
    </section>
  );
}
