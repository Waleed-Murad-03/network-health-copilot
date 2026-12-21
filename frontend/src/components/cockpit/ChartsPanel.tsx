import { useEffect, useState } from "react";
import { MiniChart, type Hist } from "../BeforeAfter";

/** Live history of the selected transformer: loading, top-oil temperature and end-of-feeder voltage. */
export default function ChartsPanel({ dt }: { dt: string }) {
  const [h, setH] = useState<Hist>({ points: [], markers: [] });
  useEffect(() => {
    let live = true;
    const load = () => fetch(`/api/history/${dt}`).then((r) => r.json()).then((d) => live && setH(d)).catch(() => {});
    load();
    const t = setInterval(load, 1500);
    return () => { live = false; clearInterval(t); };
  }, [dt]);
  return (
    <div className="space-y-5 p-4">
      <p className="text-xs text-mist/60">Last few minutes of {dt}. The dotted orange line is the limit. A white dashed line marks when a fix was applied.</p>
      <MiniChart h={h} k="loading_pct" label="Transformer loading" unit="%" limit={100} limitLabel="100% limit" />
      <MiniChart h={h} k="top_oil_c" label="Top-oil temperature" unit="°C" limit={85} limitLabel="85 °C alarm" />
      <MiniChart h={h} k="min_voltage_v" label="Lowest end-of-feeder voltage" unit="V" limit={216} limitLabel="216 V floor" />
    </div>
  );
}
