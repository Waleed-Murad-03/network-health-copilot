import { animate } from "framer-motion";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { getLineage } from "../lib/api";
import type { Lineage } from "../lib/types";
import LineageDiagram from "./LineageDiagram";

type Show = (id: string, x: number, y: number) => void;
const Ctx = createContext<{ show: Show; move: (x: number, y: number) => void; hide: () => void }>({ show() {}, move() {}, hide() {} });

/** Wrap the app once; it renders the floating lineage card for whichever number is hovered. */
export function LineageProvider({ children }: { children: ReactNode }) {
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [data, setData] = useState<Lineage | null>(null);
  const [err, setErr] = useState(false);
  const id = hover?.id;

  useEffect(() => {
    if (!id) { setData(null); setErr(false); return; }
    let live = true;
    const load = () => getLineage(id).then((g) => live && setData(g)).catch(() => live && setErr(true));
    load();
    const t = setInterval(load, 1500);   // keep the value fresh while hovering
    return () => { live = false; clearInterval(t); };
  }, [id]);

  const ctx = {
    show: (i: string, x: number, y: number) => setHover({ id: i, x, y }),
    move: (x: number, y: number) => setHover((h) => (h ? { ...h, x, y } : h)),
    hide: () => setHover(null),
  };

  const card = hover && createPortal(
    <div className="glass pointer-events-none fixed z-50 p-4 shadow-2xl"
      style={{ left: Math.min(hover.x + 18, window.innerWidth - 740), top: Math.max(8, Math.min(hover.y + 12, window.innerHeight - 520)), background: "rgba(24,28,52,.94)" }}>
      <div className="mb-2 flex items-baseline justify-between gap-6">
        <h3 className="text-sm text-white">Where this number comes from</h3>
        {data && <span className="text-xs text-mist/70">{data.label}: <b className="text-green">{data.value} {data.unit}</b></span>}
      </div>
      {data ? <LineageDiagram key={data.nodes.length} g={data} /> : <p className="text-xs text-mist/60">{err ? "No lineage recorded yet." : "Tracing…"}</p>}
    </div>, document.body);

  return <Ctx.Provider value={ctx}>{children}{card}</Ctx.Provider>;
}

function useCountUp(target: number, decimals: number) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const c = animate(from.current, target, { duration: 0.6, ease: "easeOut", onUpdate: (x) => { from.current = x; setV(x); } });
    return () => c.stop();
  }, [target]);
  return v.toFixed(decimals);
}

/** A number that counts up and shows its lineage on hover. */
export function Fig({ id, value, unit = "", decimals = 1, className = "" }:
  { id: string | undefined; value: number; unit?: string; decimals?: number; className?: string }) {
  const { show, move, hide } = useContext(Ctx);
  const text = useCountUp(value, decimals);
  return (
    <span className={`cursor-help border-b border-dotted border-mist/30 tabular-nums transition-colors hover:border-green ${className}`}
      onMouseEnter={(e) => id && show(id, e.clientX, e.clientY)}
      onMouseMove={(e) => move(e.clientX, e.clientY)}
      onMouseLeave={hide}>
      {text}{unit && <span className="ml-0.5 text-[0.7em] opacity-70">{unit}</span>}
    </span>
  );
}
