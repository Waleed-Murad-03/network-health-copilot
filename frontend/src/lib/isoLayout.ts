import type { Tx } from "./types";

export type P2 = [number, number];            // x, z on the ground plane
export interface Layout { pos: Map<string, P2>; feeder: Map<string, P2[]>; roads: [P2, P2][]; radius: number; du: number; dv: number }

/** Small seeded random so the city looks the same on every load. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
export const hash = (str: string) => [...str].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Turn the real latitude / longitude of the 12 transformers into flat ground coordinates, then derive feeders and roads from them. */
export function makeLayout(tx: Pick<Tx, "id" | "lat" | "lng">[]): Layout {
  const pos = new Map<string, P2>(), feeder = new Map<string, P2[]>();
  if (!tx.length) return { pos, feeder, roads: [], radius: 16, du: 30, dv: 14 };
  const lat0 = tx.reduce((a, t) => a + t.lat, 0) / tx.length, lng0 = tx.reduce((a, t) => a + t.lng, 0) / tx.length;
  const kx = Math.cos((lat0 * Math.PI) / 180);
  const flat = tx.map((t) => [(t.lng - lng0) * kx, -(t.lat - lat0)] as P2);
  // rotate so the long direction of the city runs left-right on screen (the isometric "right" direction is x positive, z negative)
  const cxx = flat.reduce((a, [x]) => a + x * x, 0), czz = flat.reduce((a, [, z]) => a + z * z, 0), cxz = flat.reduce((a, [x, z]) => a + x * z, 0);
  const theta = 0.5 * Math.atan2(2 * cxz, cxx - czz), phi = -Math.PI / 4 - theta, cs = Math.cos(phi), sn = Math.sin(phi);
  const raw = flat.map(([x, z]) => [x * cs - z * sn, x * sn + z * cs] as P2);
  const ext = Math.max(...raw.map(([x, z]) => Math.hypot(x, z))) || 1;
  const k = 15 / ext;                                            // fit inside about 15 units from the centre
  tx.forEach((t, i) => pos.set(t.id, [raw[i][0] * k, raw[i][1] * k]));

  // each feeder runs from its transformer along one axis, then turns, ending at the "far end" homes
  tx.forEach((t) => {
    const r = rng(hash(t.id)), [x, z] = pos.get(t.id)!;
    const sx = r() < 0.5 ? -1 : 1, sz = r() < 0.5 ? -1 : 1, a = 1.6 + r() * 1.6, b = 1.2 + r() * 1.6;
    feeder.set(t.id, [[x, z], [x + sx * a, z], [x + sx * a, z + sz * b]]);
  });

  // roads: connect transformers with a minimum spanning tree, plus a couple of extra links so it looks like a grid
  const ids = tx.map((t) => t.id), inTree = new Set([ids[0]]), edges: [string, string][] = [];
  const d = (a: string, b: string) => Math.hypot(pos.get(a)![0] - pos.get(b)![0], pos.get(a)![1] - pos.get(b)![1]);
  while (inTree.size < ids.length) {
    let best: [string, string] | null = null, bd = Infinity;
    for (const a of inTree) for (const b of ids) if (!inTree.has(b) && d(a, b) < bd) { bd = d(a, b); best = [a, b]; }
    edges.push(best!); inTree.add(best![1]);
  }
  const r2 = rng(99);
  for (let n = 0; n < 4; n++) { const a = ids[Math.floor(r2() * ids.length)], b = ids[Math.floor(r2() * ids.length)]; if (a !== b && d(a, b) < 12) edges.push([a, b]); }
  const roads: [P2, P2][] = [];
  edges.forEach(([a, b]) => {
    const A = pos.get(a)!, B = pos.get(b)!, mid: P2 = [B[0], A[1]];
    roads.push([A, mid], [mid, B]);
  });
  const all = [...pos.values(), ...[...feeder.values()].flat()];
  const u = all.map(([x, z]) => (x - z) / Math.SQRT2), v = all.map(([x, z]) => ((x + z) / Math.SQRT2) * 0.577);
  const radius = Math.max(...all.map(([x, z]) => Math.hypot(x, z))) + 3;
  return { pos, feeder, roads, radius, du: Math.max(...u) - Math.min(...u), dv: Math.max(...v) - Math.min(...v) };
}

export function distToSeg(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz));
}

/** Point at fraction t (0..1) along a polyline. */
export function along(pts: P2[], t: number): P2 {
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let want = t * seg.reduce((a, b) => a + b, 0);
  for (let i = 0; i < seg.length; i++) {
    if (want <= seg[i] || i === seg.length - 1) { const f = seg[i] ? Math.min(1, want / seg[i]) : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; }
    want -= seg[i];
  }
  return pts[0];
}
