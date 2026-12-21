import { motion } from "framer-motion";
import type { Lineage } from "../lib/types";

const W = 124, H = 40, GX = 10, GY = 30;
const KIND_STYLE: Record<string, { fill: string; stroke: string; tag: string }> = {
  table:    { fill: "color-mix(in srgb, var(--c-olive) 45%, transparent)",  stroke: "var(--c-olive)", tag: "Source table" },
  function: { fill: "color-mix(in srgb, var(--c-green) 10%, transparent)", stroke: "var(--c-green)", tag: "Simulator function" },
  value:    { fill: "color-mix(in srgb, var(--c-green) 28%, transparent)", stroke: "var(--c-green)", tag: "This number" },
  tool:     { fill: "color-mix(in srgb, var(--c-mist) 10%, transparent)", stroke: "var(--c-mist)", tag: "Tool call" },
  agent:    { fill: "color-mix(in srgb, var(--c-mist) 10%, transparent)", stroke: "var(--c-mist)", tag: "Agent step" },
  screen:   { fill: "color-mix(in srgb, var(--c-mist) 10%, transparent)", stroke: "var(--c-mist)", tag: "Screen" },
};

/** Top-to-bottom layered layout: a node's row is its longest distance from a source. */
export function layout(g: Lineage) {
  const depth: Record<string, number> = Object.fromEntries(g.nodes.map((n) => [n.id, 0]));
  for (let i = 0; i < g.nodes.length; i++)
    for (const [a, b] of g.edges) depth[b] = Math.max(depth[b], depth[a] + 1);
  const rows: string[][] = [];
  g.nodes.forEach((n) => (rows[depth[n.id]] ??= []).push(n.id));
  const maxCols = Math.max(...rows.map((r) => r.length));
  const width = maxCols * (W + GX) - GX;
  const pos: Record<string, { x: number; y: number }> = {};
  rows.forEach((r, ri) => {
    const rowW = r.length * (W + GX) - GX;
    r.forEach((id, ci) => (pos[id] = { x: (width - rowW) / 2 + ci * (W + GX), y: ri * (H + GY) }));
  });
  return { pos, width, height: rows.length * (H + GY) - GY };
}

export default function LineageDiagram({ g }: { g: Lineage }) {
  const { pos, width, height } = layout(g);
  const byId = Object.fromEntries(g.nodes.map((n) => [n.id, n]));
  return (
    <svg viewBox={`-6 -6 ${width + 12} ${height + 12}`} style={{ width: Math.min(width + 12, 680), maxHeight: 440 }} className="block">
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" fill="var(--c-green)" />
        </marker>
      </defs>
      {g.edges.map(([a, b], i) => {
        const p = pos[a], q = pos[b];
        const x1 = p.x + W / 2, y1 = p.y + H, x2 = q.x + W / 2, y2 = q.y - 2, my = (y1 + y2) / 2;
        return (
          <motion.path key={a + b} d={`M${x1} ${y1}C${x1} ${my} ${x2} ${my} ${x2} ${y2}`} fill="none"
            stroke="var(--c-green)" strokeOpacity={0.75} strokeWidth={1.4} markerEnd="url(#arr)"
            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay: 0.05 * i }} />
        );
      })}
      {g.nodes.map((n, i) => {
        const s = KIND_STYLE[n.kind] ?? KIND_STYLE.function;
        const p = pos[n.id];
        return (
          <motion.g key={n.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.03 * i }}>
            <title>{byId[n.id].detail}</title>
            <rect x={p.x} y={p.y} width={W} height={H} rx={9} fill={s.fill} stroke={s.stroke} strokeWidth={n.kind === "value" ? 1.8 : 1} />
            <text x={p.x + W / 2} y={p.y + 14} textAnchor="middle" fontSize={8} fill="var(--c-mist)" fillOpacity={0.65} style={{ textTransform: "uppercase", letterSpacing: ".08em" }}>{s.tag}</text>
            <text x={p.x + W / 2} y={p.y + 29} textAnchor="middle" fontSize={11.5} fontWeight={600} fill="#fff">
              {n.label.length > 20 ? n.label.slice(0, 19) + "…" : n.label}
            </text>
          </motion.g>
        );
      })}
    </svg>
  );
}
