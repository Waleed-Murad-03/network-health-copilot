import { statusColor } from "../lib/api";
import type { Tx } from "../lib/types";
import { Fig } from "./Fig";

function Stat({ label, id, value, unit, d = 1, warn }: { label: string; id?: string; value: number; unit: string; d?: number; warn?: boolean }) {
  return (
    <div className="rounded-xl border border-white/10 bg-deep/40 p-3">
      <div className="text-[11px] uppercase tracking-wider text-mist/60">{label}</div>
      <div className={`text-xl font-bold ${warn ? "text-alert" : "text-white"}`}><Fig id={id} value={value} unit={unit} decimals={d} /></div>
    </div>
  );
}

export default function Detail({ t }: { t: Tx | undefined }) {
  if (!t) return null;
  const f = t.figures;
  return (
    <section className="glass p-5">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <h2 className="text-base text-white">{t.id} · {t.name}</h2>
          <p className="text-xs text-mist/60">{t.area} · {t.rating_kva} kVA · tap {t.tap_pct > 0 ? "+" : ""}{t.tap_pct}% · {t.n_homes} homes · {t.n_chargers} chargers</p>
        </div>
        <span className="rounded-full px-3 py-1 text-xs font-bold uppercase" style={{ color: statusColor(t.status), border: `1px solid ${statusColor(t.status)}` }}>{t.status}</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat label="Loading" id={f.loading_pct} value={t.loading_pct} unit="%" warn={t.loading_pct > 100} />
        <Stat label="Top-oil" id={f.top_oil_c} value={t.top_oil_c} unit="°C" warn={t.top_oil_c > 85} />
        <Stat label="Hot-spot" id={f.hot_spot_c} value={t.hot_spot_c} unit="°C" />
        <Stat label="Insulation ageing" id={f.ageing_factor} value={t.ageing_factor} unit="×" d={2} warn={t.ageing_factor > 1.5} />
        <Stat label="Phase imbalance" id={f.imbalance_pct} value={t.imbalance_pct} unit="%" warn={t.imbalance_pct > 25} />
        <Stat label="End-of-feeder voltage" id={f.min_voltage_v} value={t.min_voltage_v} unit="V" warn={t.min_voltage_v < 216} />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs text-mist/80">
        {(["L1", "L2", "L3"] as const).map((p) => (
          <div key={p} className="rounded-lg bg-white/5 py-1.5">{p}: <b className="text-white">{t.phase_kw[p]}</b> kW</div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-mist/50">Hover any number to see where it came from.</p>
    </section>
  );
}
