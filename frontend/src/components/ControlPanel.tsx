import { useState } from "react";
import { postCause, resetScenario } from "../lib/api";
import type { Tx } from "../lib/types";
import Segmented from "./hud/Segmented";

const Chevron = () => <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="ml-auto text-muted" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>;

function Slider({ label, value, min, max, unit, onChange }: { label: string; value: number; min: number; max: number; unit: string; onChange: (v: number) => void }) {
  return (
    <div className="px-4 py-3">
      <div className="mb-2 flex items-baseline justify-between text-sm"><span className="text-mist">{label}</span><b className="tabular-nums text-ink">{unit === ":00" ? String(value).padStart(2, "0") : value}{unit === ":00" ? ":00" : ` ${unit}`}</b></div>
      <input type="range" className="mac" min={min} max={max} step={1} value={value} aria-label={label}
        style={{ ["--p" as string]: `${((value - min) / (max - min)) * 100}%` }} onChange={(e) => onChange(+e.target.value)} />
    </div>
  );
}

export default function ControlPanel({ tx, selected, onSelect }: { tx: Tx[]; selected: string; onSelect: (id: string) => void }) {
  const [phase, setPhase] = useState<"L1" | "L2" | "L3">("L2");
  const [n, setN] = useState(8);
  const [houses, setHouses] = useState(20);
  const [msg, setMsg] = useState("");
  const cur = tx[0];

  const run = async (body: Record<string, unknown>) => {
    try { setMsg(await postCause(body)); } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <section className="glass flex h-full flex-col gap-4 overflow-y-auto p-4">
      <div className="dock-hide">
        <h2 className="text-base text-ink">Causes</h2>
        <p className="text-xs text-muted">Change what happens on the network. The simulator recalculates everything.</p>
      </div>

      <div>
        <div className="sec">Transformer</div>
        <div className="group p-2">
          <select className="field" aria-label="Transformer" value={selected} onChange={(e) => onSelect(e.target.value)}>
            {tx.map((t) => <option key={t.id} value={t.id}>{t.id} · {t.name}</option>)}
          </select>
        </div>
      </div>

      <div>
        <div className="sec">EV chargers (22 kW)</div>
        <div className="group">
          <div className="lrow"><span className="w-24 shrink-0 text-sm text-mist">Phase</span><div className="min-w-0 flex-1"><Segmented label="Phase" value={phase} options={["L1", "L2", "L3"] as const} onChange={setPhase} /></div></div>
          <label className="lrow"><span className="w-24 shrink-0 text-sm text-mist">How many</span><input className="field !w-24 text-right tabular-nums" type="number" min={1} max={30} value={n} onChange={(e) => setN(+e.target.value)} /></label>
          <div className="p-2"><button className="pill pill-green w-full" onClick={() => run({ cause: "add_chargers", dt_id: selected, phase, n })}>Add {n} chargers on {phase}</button></div>
        </div>
      </div>

      <div>
        <div className="sec">New houses (far end of feeder)</div>
        <div className="group">
          <label className="lrow"><span className="w-24 shrink-0 text-sm text-mist">How many</span><input className="field !w-24 text-right tabular-nums" type="number" min={1} max={100} value={houses} onChange={(e) => setHouses(+e.target.value)} /></label>
          <div className="p-2"><button className="pill pill-green w-full" onClick={() => run({ cause: "add_houses", dt_id: selected, n: houses })}>Connect {houses} houses</button></div>
        </div>
      </div>

      <div>
        <div className="sec">Weather and time</div>
        <div className="group">
          <Slider label="Outdoor temperature" unit="°C" min={15} max={48} value={cur?.outdoor_temp_c ?? 30} onChange={(v) => run({ cause: "outdoor_temp", value: v })} />
          <Slider label="Time of day" unit=":00" min={0} max={23} value={cur?.hour ?? 19} onChange={(v) => run({ cause: "hour", value: v })} />
        </div>
      </div>

      <div>
        <div className="sec">Ready-made cases</div>
        <div className="group">
          <button className="lrow text-sm text-ink" onClick={() => { onSelect("DT-08"); run({ cause: "add_chargers", dt_id: "DT-08", phase: "L2", n: 8 }); }}>Scenario 1: EV hub<Chevron /></button>
          <button className="lrow text-sm text-ink" onClick={() => { onSelect("DT-04"); run({ cause: "add_houses", dt_id: "DT-04", n: 20 }); }}>Scenario 2: low voltage<Chevron /></button>
          <button className="lrow text-sm text-bad" onClick={() => { resetScenario(); setMsg("Back to the healthy baseline."); }}>Reset<Chevron /></button>
        </div>
      </div>
      {msg && <p className="text-xs text-leaf" role="status">{msg}</p>}
    </section>
  );
}
