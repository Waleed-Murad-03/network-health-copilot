import { statusColor, statusText } from "../lib/api";
import type { Tx } from "../lib/types";
import { Fig } from "./Fig";

function Stat({ label, id, value, unit, d = 1, warn }: { label: string; id?: string; value: number; unit: string; d?: number; warn?: boolean }) {
  return (
    <div className="rounded-2xl bg-ink/[.05] p-3">
      <div className="text-[11px] uppercase tracking-wider text-muted">{label}</div>
      <div className={`text-xl font-bold ${warn ? "text-bad" : "text-ink"}`}><Fig id={id} value={value} unit={unit} decimals={d} /></div>
    </div>
  );
}

export default function Detail({ t }: { t: Tx | undefined }) {
  if (!t) return null;
  const f = t.figures;
  return (
    <section className="glass p-4">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <h2 className="text-base text-ink">{t.id} · {t.name}</h2>
          <p className="text-xs text-muted">{t.area} · {t.rating_kva} kVA · tap {t.tap_pct > 0 ? "+" : ""}{t.tap_pct}% · {t.n_homes} homes · {t.n_chargers} chargers</p>
        </div>
        <span className="rounded-full px-3 py-1 text-xs font-bold uppercase" style={{ color: statusText(t.status), background: `color-mix(in srgb, ${statusColor(t.status)} 16%, transparent)` }}>{t.status}</span>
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
          <div key={p} className="rounded-xl bg-ink/[.05] py-1.5">{p}: <b className="text-ink">{t.phase_kw[p]}</b> kW</div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-muted">Hover any number to see where it came from.</p>
    </section>
  );
}
