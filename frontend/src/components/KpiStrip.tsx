import { useEffect, useState } from "react";
import { Fig } from "./Fig";

interface Kpi { figure_id: string; label: string; unit: string; value: number; has_data: boolean }

export default function KpiStrip({ compact = false, hud = false, bento = false }: { compact?: boolean; hud?: boolean; bento?: boolean }) {
  const [k, setK] = useState<Kpi[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => fetch("/api/kpis").then((r) => r.json()).then((d) => live && setK(d)).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => { live = false; clearInterval(t); };
  }, []);
  if (!k.length) return null;
  if (bento) return (
    <section aria-label="Key figures" className="grid grid-cols-2 gap-2">
      {k.map((x, i) => (
        <div key={x.figure_id} className={`rounded-2xl bg-ink/[.05] px-4 py-3 ${i === 0 ? "col-span-2" : ""}`}>
          <div className="text-xs text-muted">{x.label}</div>
          <div className="text-[28px] font-semibold leading-tight tracking-tight text-ink">
            {x.has_data ? <Fig id={x.figure_id} value={x.value} unit={x.unit} decimals={0} /> : <span className="text-muted" title="No data yet">–</span>}
          </div>
        </div>
      ))}
    </section>
  );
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
