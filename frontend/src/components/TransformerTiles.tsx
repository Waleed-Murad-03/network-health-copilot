import { motion } from "framer-motion";
import { statusColor } from "../lib/api";
import type { Tx } from "../lib/types";
import { Fig } from "./Fig";

export default function TransformerTiles({ tx, selected, onSelect }: { tx: Tx[]; selected: string; onSelect: (id: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
      {tx.map((t) => {
        const c = statusColor(t.status);
        return (
          <motion.button key={t.id} layout onClick={() => onSelect(t.id)} whileHover={{ y: -2 }}
            className={`glass relative overflow-hidden p-3 text-left !font-normal !normal-case !tracking-normal ${selected === t.id ? "ring-1 ring-green" : ""}`}
            style={t.status === "alarm" ? { boxShadow: "0 0 24px rgba(239,68,68,.35)", borderColor: "rgba(239,68,68,.6)" } : undefined}>
            <div className="flex items-center justify-between">
              <span className="text-xs text-mist/60">{t.id}</span>
              <span className="flex items-center gap-1 text-[10px] uppercase" style={{ color: c }}>
                <span className={`h-2 w-2 rounded-full ${t.status === "alarm" ? "animate-ping" : ""}`} style={{ background: c }} />{t.status}
              </span>
            </div>
            <div className="truncate text-sm font-semibold text-white">{t.name}</div>
            <div className="mt-2 text-2xl font-bold text-white"><Fig id={t.figures.loading_pct} value={t.loading_pct} unit="%" /></div>
            <div className="mt-1 h-1.5 rounded-full bg-white/10">
              <motion.div className="h-full rounded-full" style={{ background: c }} animate={{ width: `${Math.min(t.loading_pct, 120) / 1.2}%` }} />
            </div>
            <div className="mt-2 flex justify-between text-xs text-mist/80">
              <span><Fig id={t.figures.top_oil_c} value={t.top_oil_c} unit="°C" /></span>
              <span><Fig id={t.figures.min_voltage_v} value={t.min_voltage_v} unit="V" /></span>
            </div>
          </motion.button>
        );
      })}
    </div>
  );
}
