import { useEffect, useState } from "react";
import type { AgentStep } from "../lib/types";
import { Fig } from "./Fig";

export interface Pt { t: number; loading_pct: number; top_oil_c: number; min_voltage_v: number }
export interface Hist { points: Pt[]; markers: { t: number; label: string }[] }

export function MiniChart({ h, k, label, unit, limit, limitLabel }: { h: Hist; k: keyof Pt; label: string; unit: string; limit: number; limitLabel: string }) {
  const W = 320, H = 130, L = 34, R = 8, T = 10, B = 20;
  const pts = h.points.slice(-150);
  if (pts.length < 2) return <div className="grid h-[130px] place-items-center text-xs text-muted">Collecting readings…</div>;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const vals = pts.map((p) => p[k] as number);
  const lo = Math.min(...vals, limit) - 4, hi = Math.max(...vals, limit) + 4;
  const x = (t: number) => L + ((t - t0) / Math.max(t1 - t0, 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p[k] as number).toFixed(1)}`).join(" ");
  const marks = h.markers.filter((m) => m.t >= t0 && m.t <= t1);
  const secs = Math.round(t1 - t0);
  return (
    <div>
      <div className="mb-1 text-[11px] uppercase tracking-wider text-muted">{label}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${label} over the last ${secs} seconds`}>
        {[lo + (hi - lo) * 0.1, (lo + hi) / 2, hi - (hi - lo) * 0.1].map((v, i) => (
          <g key={i}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--c-ink)" strokeOpacity=".08" /><text x={L - 4} y={y(v) + 3} textAnchor="end" fontSize="9" fill="var(--c-mist)" opacity=".6">{Math.round(v)}</text></g>
        ))}
        <line x1={L} x2={W - R} y1={y(limit)} y2={y(limit)} stroke="var(--c-warn)" strokeDasharray="4 3" />
        <text x={W - R} y={y(limit) - 3} textAnchor="end" fontSize="9" fill="var(--c-warn)">{limitLabel}</text>
        <path d={path} fill="none" stroke="var(--c-green)" strokeWidth="2" strokeLinejoin="round" />
        {marks.map((m, i) => (
          <g key={i}><line x1={x(m.t)} x2={x(m.t)} y1={T} y2={H - B} stroke="#fff" strokeDasharray="3 3" strokeOpacity=".8" />
            <text x={x(m.t) + 4} y={T + 8} fontSize="9" fill="#fff">{m.label}</text></g>
        ))}
        <text x={L} y={H - 5} fontSize="9" fill="var(--c-mist)" opacity=".6">{secs}s ago</text>
        <text x={W - R} y={H - 5} textAnchor="end" fontSize="9" fill="var(--c-mist)" opacity=".6">now ({unit})</text>
      </svg>
    </div>
  );
}

export default function BeforeAfter({ s, dt }: { s: AgentStep; dt: string }) {
  const [h, setH] = useState<Hist>({ points: [], markers: [] });
  useEffect(() => {
    let live = true;
    const load = () => fetch(`/api/history/${dt}`).then((r) => r.json()).then((d) => live && setH(d)).catch(() => {});
    load();
    const t = setInterval(load, 1500);
    return () => { live = false; clearInterval(t); };
  }, [dt]);

  const fig = (key: string) => s.figures?.find((f) => f.key === key);
  const volt = (s.extra?.metrics as string[] | undefined)?.[0] === "min_voltage_v";
  const all: [string, string][] = [["loading_pct", "Loading"], ["top_oil_c", "Top-oil"], ["imbalance_pct", "Imbalance"], ["min_voltage_v", "End voltage"]];
  const rows = volt ? all.filter(([k]) => k === "min_voltage_v") : all.filter(([k]) => k !== "min_voltage_v" || !s.extra?.metrics).slice(0, 4);
  return (
    <div className="mt-3 rounded-xl border border-ink/10 bg-surface/50 p-3">
      <div className="grid gap-4 md:grid-cols-2">
        {volt ? <MiniChart h={h} k="min_voltage_v" label="Lowest end-of-feeder voltage" unit="V" limit={216} limitLabel="216 V floor" /> : <>
          <MiniChart h={h} k="loading_pct" label="Transformer loading" unit="%" limit={100} limitLabel="100% limit" />
          <MiniChart h={h} k="top_oil_c" label="Top-oil temperature" unit="°C" limit={85} limitLabel="85 °C alarm" />
        </>}
      </div>
      {s.status === "done" && fig(volt ? "after_min_voltage_v" : "after_loading_pct") && (
        <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
          {rows.map(([k, label]) => {
            const b = fig(`before_${k}`), a = fig(`after_${k}`);
            if (!a || !b) return null;
            return (
              <div key={k} className="rounded-lg bg-ink/5 p-2 text-xs text-mist">
                <div className="text-[10px] uppercase tracking-wider text-muted">{label}</div>
                <span className="text-muted"><Fig id={b.figure_id} value={b.value} unit={b.unit} /></span>{" → "}
                <b className="text-leaf"><Fig id={a.figure_id} value={a.value} unit={a.unit} /></b>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
