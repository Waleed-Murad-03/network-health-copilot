import { statusColor } from "../../lib/api";
import type { Tx } from "../../lib/types";
import { Fig } from "../Fig";

/** One slim row with all 12 transformers. Click one to select it (the scene flies there). */
export default function BottomStrip({ tx, selected, onSelect }: { tx: Tx[]; selected: string; onSelect: (id: string) => void }) {
  return (
    <nav aria-label="Transformers" className="flex gap-2 overflow-x-auto pb-1">
      {tx.map((t) => {
        const c = statusColor(t.status);
        return (
          <button key={t.id} onClick={() => onSelect(t.id)} title={`${t.name}: ${t.status}`} aria-pressed={selected === t.id}
            className={`glass relative min-w-[88px] shrink-0 !rounded-xl px-2.5 py-1.5 text-left !font-normal !normal-case !tracking-normal ${selected === t.id ? "ring-1 ring-green" : ""}`}
            style={t.status === "alarm" ? { boxShadow: "0 0 16px rgba(239,68,68,.4)", borderColor: "rgba(239,68,68,.6)" } : undefined}>
            <div className="flex items-center justify-between gap-2 text-[10px] text-mist/60">
              <span>{t.id}</span>
              <span className={`h-2 w-2 rounded-full ${t.status === "alarm" ? "animate-ping" : ""}`} style={{ background: c }} />
            </div>
            <div className="text-base font-bold leading-tight text-white"><Fig id={t.figures.loading_pct} value={t.loading_pct} unit="%" /></div>
            <div className="mt-1 h-1 rounded-full bg-white/10"><div className="h-full rounded-full" style={{ background: c, width: `${Math.min(t.loading_pct, 120) / 1.2}%` }} /></div>
          </button>
        );
      })}
    </nav>
  );
}
