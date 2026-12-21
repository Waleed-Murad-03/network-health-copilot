import { useState } from "react";
import { postCause, resetScenario } from "../lib/api";
import type { Tx } from "../lib/types";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs uppercase tracking-wider text-mist/60">{label}</span>
      {children}
    </label>
  );
}
const field = "w-full rounded-lg border border-white/10 bg-deep/70 px-3 py-2 text-sm text-white outline-none focus:border-green";
const btn = "rounded-lg bg-green px-4 py-2 text-xs text-deep transition hover:brightness-110 active:scale-95 disabled:opacity-40";
const ghost = "rounded-lg border border-white/15 px-4 py-2 text-xs text-mist transition hover:border-green hover:text-white active:scale-95";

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
    <section className="glass flex h-full flex-col gap-3 overflow-y-auto p-4">
      <div>
        <h2 className="text-base text-white">Causes</h2>
        <p className="text-xs text-mist/60">Change what happens on the network. The simulator recalculates everything.</p>
      </div>

      <Row label="Transformer">
        <select className={field} value={selected} onChange={(e) => onSelect(e.target.value)}>
          {tx.map((t) => <option key={t.id} value={t.id}>{t.id} · {t.name}</option>)}
        </select>
      </Row>

      <div className="rounded-xl border border-white/10 p-3">
        <h3 className="mb-2 text-sm text-white">EV chargers (22 kW)</h3>
        <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <Row label="Phase">
            <select className={field} value={phase} onChange={(e) => setPhase(e.target.value as "L1")}>
              {["L1", "L2", "L3"].map((p) => <option key={p}>{p}</option>)}
            </select>
          </Row>
          <Row label="How many">
            <input className={field} type="number" min={1} max={30} value={n} onChange={(e) => setN(+e.target.value)} />
          </Row>
          <button className={btn} onClick={() => run({ cause: "add_chargers", dt_id: selected, phase, n })}>Add</button>
        </div>
      </div>

      <div className="rounded-xl border border-white/10 p-3">
        <h3 className="mb-2 text-sm text-white">New houses (far end of feeder)</h3>
        <div className="grid grid-cols-[1fr_auto] items-end gap-2">
          <Row label="How many">
            <input className={field} type="number" min={1} max={100} value={houses} onChange={(e) => setHouses(+e.target.value)} />
          </Row>
          <button className={btn} onClick={() => run({ cause: "add_houses", dt_id: selected, n: houses })}>Connect</button>
        </div>
      </div>

      <Row label={`Outdoor temperature: ${cur?.outdoor_temp_c ?? "…"} °C`}>
        <input type="range" min={15} max={48} step={1} className="w-full accent-[#3bb44a]"
          value={cur?.outdoor_temp_c ?? 30} onChange={(e) => run({ cause: "outdoor_temp", value: +e.target.value })} />
      </Row>
      <Row label={`Time of day: ${String(cur?.hour ?? 19).padStart(2, "0")}:00`}>
        <input type="range" min={0} max={23} step={1} className="w-full accent-[#3bb44a]"
          value={cur?.hour ?? 19} onChange={(e) => run({ cause: "hour", value: +e.target.value })} />
      </Row>

      <div className="flex flex-wrap gap-2">
        <button className={ghost} onClick={() => { onSelect("DT-08"); run({ cause: "add_chargers", dt_id: "DT-08", phase: "L2", n: 8 }); }}>Scenario 1: EV hub</button>
        <button className={ghost} onClick={() => { onSelect("DT-04"); run({ cause: "add_houses", dt_id: "DT-04", n: 20 }); }}>Scenario 2: low voltage</button>
        <button className={ghost} onClick={() => { resetScenario(); setMsg("Back to the healthy baseline."); }}>Reset</button>
      </div>
      {msg && <p className="text-xs text-green">{msg}</p>}
    </section>
  );
}
