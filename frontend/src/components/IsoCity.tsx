import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Grid, Html, Line, OrbitControls } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Tx } from "../lib/types";
import { along, distToSeg, hash, makeLayout, rng, type Layout, type P2 } from "../lib/isoLayout";
import { Fig } from "./Fig";
import { useScene } from "../lib/theme";

const COL = { ok: "#3bb44a", warn: "#f59e0b", alarm: "#ef4444", flowOk: "#8be39a" };
const statusHex = (s: string) => (s === "alarm" ? COL.alarm : s === "warn" ? COL.warn : COL.ok);
const reduceMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const towerHeight = (loading: number) => 0.6 + (Math.min(loading, 150) / 100) * 3.4;     // 100% loading = 4.0 units

export interface Spotlight { dt_id: string; kind: string; ref?: string; actor?: string; step?: string }
export interface SpotExtras { causeLabel?: string; confidence?: number; ghostLoading?: number; ghostText?: string }

/** What the agent is looking at right now: a pulsing ring plus one small label, different for each kind of step. */
function SpotFX({ spot, extras, t, p, far }: { spot: Spotlight; extras: SpotExtras; t: Tx; p: P2; far: P2 }) {
  const rings = useRef<(THREE.Mesh | null)[]>([]);
  const colour = spot.kind === "approval" ? "#f59e0b" : spot.kind === "restore" ? "#3bb44a" : "#9be7ff";
  useFrame(({ clock }) => {
    rings.current.forEach((r, i) => {
      if (!r) return;
      const ph = reduceMotion ? 0.5 : (clock.elapsedTime / 1.4 + i * 0.5) % 1;
      r.scale.setScalar(0.7 + ph * 2.2); (r.material as THREE.MeshBasicMaterial).opacity = (1 - ph) * 0.9;
    });
  });
  const centre: P2 = spot.kind === "homes" ? far : p;
  const h = towerHeight(t.loading_pct);
  const kw = t.phase_kw, maxKw = Math.max(kw.L1, kw.L2, kw.L3, 1);
  const tag = (txt: string, tone = "bg-surface/90 text-ink") => <div className={`whitespace-nowrap rounded-lg border border-ink/30 px-2 py-1 text-[11px] font-bold shadow-lg ${tone}`}>{txt}</div>;
  return (
    <group>
      <group position={[centre[0], 0.08, centre[1]]}>
        {[0, 1].map((i) => (
          <mesh key={i} ref={(m) => { rings.current[i] = m; }} rotation-x={-Math.PI / 2}>
            <torusGeometry args={[1, 0.05, 8, 56]} /><meshBasicMaterial color={colour} transparent toneMapped={false} depthWrite={false} />
          </mesh>
        ))}
      </group>
      {spot.kind === "phase" && (["L1", "L2", "L3"] as const).map((ph, i) => {
        const hh = 0.3 + (kw[ph] / maxKw) * 2.4, on = spot.ref === ph;
        return (
          <group key={ph} position={[p[0] + 1.7 + i * 0.5, 0, p[1] + 1.7 - i * 0.5]}>
            <mesh position-y={hh / 2} scale={[0.34, hh, 0.34]}><boxGeometry /><meshStandardMaterial color={on ? "#f59e0b" : "#8a93d6"} emissive={on ? "#f59e0b" : "#3a4590"} emissiveIntensity={on ? 1 : 0.4} toneMapped={false} /></mesh>
            <Html position={[0, hh + 0.4, 0]} center zIndexRange={[30, 20]} style={{ pointerEvents: "none" }}>{tag(on ? `${ph} · ${Math.round(kw[ph])} kW` : ph, on ? "bg-[#f59e0b] text-deep" : "bg-surface/80 text-mist")}</Html>
          </group>
        );
      })}
      {spot.kind === "homes" && (
        <Html position={[far[0], 1.4, far[1]]} center zIndexRange={[30, 20]} style={{ pointerEvents: "none" }}>{tag(`Far-end homes · ${t.min_voltage_v} V (floor 216 V)`, t.min_voltage_v < 216 ? "bg-[#f59e0b] text-deep" : "bg-surface/90 text-ink")}</Html>
      )}
      {spot.kind === "cause" && (
        <Html position={[p[0], h + 2.6, p[1]]} center zIndexRange={[30, 20]} style={{ pointerEvents: "none" }}>
          {tag(`Probable cause: ${extras.causeLabel ?? "…"}${extras.confidence != null ? ` · ${Math.round(extras.confidence)}%` : ""}`, "bg-green text-deep")}
        </Html>
      )}
      {spot.kind === "ghost" && (
        <group position={[p[0] + 1.1, 0, p[1] - 1.1]}>
          {extras.ghostLoading != null && (
            <mesh position-y={towerHeight(extras.ghostLoading) / 2} scale={[1, towerHeight(extras.ghostLoading), 1]}>
              <cylinderGeometry args={[0.38, 0.46, 1, 20]} /><meshBasicMaterial color="#3bb44a" transparent opacity={0.4} toneMapped={false} depthWrite={false} />
            </mesh>
          )}
          <Html position={[0, (extras.ghostLoading != null ? towerHeight(extras.ghostLoading) : h) + 0.9, 0]} center zIndexRange={[30, 20]} style={{ pointerEvents: "none" }}>{tag(`If applied: ${extras.ghostText ?? "tested on a copy"} (simulated)`, "bg-green/90 text-deep")}</Html>
        </group>
      )}
      {spot.kind === "approval" && <Html position={[p[0], h + 2.6, p[1]]} center zIndexRange={[30, 20]} style={{ pointerEvents: "none" }}>{tag("Waiting for you to approve", "bg-[#f59e0b] text-deep")}</Html>}
      {spot.kind === "restore" && <Html position={[p[0], h + 2.6, p[1]]} center zIndexRange={[30, 20]} style={{ pointerEvents: "none" }}>{tag("Checking the result", "bg-green text-deep")}</Html>}
    </group>
  );
}

/* ---------- ground, roads and city blocks (decor; deterministic) ---------- */
function Ground({ layout }: { layout: Layout }) {
  const S = useScene();
  const R = layout.radius + 6;
  return (
    <group>
      <Grid args={[R * 2.6, R * 2.6]} cellSize={1} cellThickness={0.4} cellColor={S.gridCell} sectionSize={4} sectionThickness={1} sectionColor={S.gridSection} fadeDistance={R * 1.5} fadeStrength={2} position-y={0} />
    </group>
  );
}

function Roads({ layout }: { layout: Layout }) {
  const S = useScene();
  return (
    <group>
      {layout.roads.map(([a, b], i) => {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 0.01) return null;
        const horizontal = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
        return (
          <mesh key={i} position={[(a[0] + b[0]) / 2, 0.015, (a[1] + b[1]) / 2]} scale={horizontal ? [len + 0.3, 0.03, 0.34] : [0.34, 0.03, len + 0.3]}>
            <boxGeometry /><meshStandardMaterial color={S.road} emissive={S.road} emissiveIntensity={S.roadGlow} toneMapped={false} />
          </mesh>
        );
      })}
    </group>
  );
}

function Blocks({ layout }: { layout: Layout }) {
  const S = useScene();
  const ref = useRef<THREE.InstancedMesh>(null!);
  const cells = useMemo(() => {
    const r = rng(7), out: { x: number; z: number; h: number; w: number; c: number }[] = [];
    const towers = [...layout.pos.values()], R = layout.radius + 2, step = 1.5;
    const ends = [...layout.feeder.values()].flatMap((p) => p);
    for (let gx = -R; gx <= R; gx += step) for (let gz = -R; gz <= R; gz += step) {
      const p: P2 = [gx + (r() - 0.5) * 0.4, gz + (r() - 0.5) * 0.4];
      if (Math.hypot(p[0], p[1]) > R) continue;
      if (layout.roads.some(([a, b]) => distToSeg(p, a, b) < 0.75)) continue;
      if (towers.some((t) => Math.hypot(p[0] - t[0], p[1] - t[1]) < 1.5)) continue;
      if (ends.some((t) => Math.hypot(p[0] - t[0], p[1] - t[1]) < 0.9)) continue;
      if (r() < 0.38 + 0.5 * Math.max(0, Math.hypot(p[0], p[1]) / R - 0.55)) continue;
      const centre = 1 - Math.min(1, Math.hypot(p[0], p[1]) / R);
      out.push({ x: p[0], z: p[1], h: 0.18 + r() * 0.5 + (r() < 0.2 ? r() * 1.4 * (0.4 + centre) : 0), w: 0.55 + r() * 0.35, c: r() });
    }
    return out;
  }, [layout]);
  useEffect(() => {
    const m = new THREE.Object3D(), col = new THREE.Color();
    cells.forEach((c, i) => {
      m.position.set(c.x, c.h / 2, c.z); m.scale.set(c.w, c.h, c.w); m.updateMatrix(); ref.current.setMatrixAt(i, m.matrix);
      ref.current.setColorAt(i, col.set(S.blockA).lerp(new THREE.Color(S.blockB), c.c));
    });
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [cells, S]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, cells.length]} key={cells.length}>
      <boxGeometry /><meshStandardMaterial roughness={0.8} metalness={0.1} emissive={S.blockEmissive} emissiveIntensity={0.35} />
    </instancedMesh>
  );
}

/* ---------- one transformer tower ---------- */
function Tower({ t, p, selected, hovered, onSelect, onHover, onMenu }: { onMenu?: (x: number, y: number) => void; t: Tx; p: P2; selected: boolean; hovered: boolean; onSelect: () => void; onHover: (on: boolean) => void }) {
  const S = useScene();
  const body = useRef<THREE.Mesh>(null!), cap = useRef<THREE.Mesh>(null!), ring1 = useRef<THREE.Mesh>(null!), ring2 = useRef<THREE.Mesh>(null!);
  const mat = useRef<THREE.MeshStandardMaterial>(null!), capMat = useRef<THREE.MeshBasicMaterial>(null!);
  const h = useRef(towerHeight(t.loading_pct)), color = useRef(new THREE.Color(statusHex(t.status)));
  const target = useMemo(() => new THREE.Color(), []);
  useFrame(({ clock }, dt) => {
    const want = towerHeight(t.loading_pct), k = 1 - Math.exp(-dt * 4);
    h.current += (want - h.current) * k;
    target.set(statusHex(t.status)); color.current.lerp(target, k);
    body.current.scale.set(1, h.current, 1); body.current.position.y = h.current / 2;
    cap.current.position.y = h.current + 0.12;
    mat.current.color.copy(color.current); mat.current.emissive.copy(color.current);
    capMat.current.color.copy(color.current);
    const alarm = t.status === "alarm", time = clock.elapsedTime;
    [ring1.current, ring2.current].forEach((r, i) => {
      if (!r) return;
      const ph = reduceMotion ? 0.5 : ((time / 1.6 + i * 0.5) % 1);
      r.visible = alarm; r.scale.setScalar(0.8 + ph * 2.6);
      (r.material as THREE.MeshBasicMaterial).opacity = (1 - ph) * 0.8;
    });
  });
  return (
    <group position={[p[0], 0, p[1]]}>
      <mesh position-y={0.04}><cylinderGeometry args={[0.85, 0.95, 0.08, 6]} /><meshStandardMaterial color={S.pad} emissive={S.padEmissive} emissiveIntensity={0.7} /></mesh>
      <mesh ref={body} onClick={(e) => { e.stopPropagation(); onSelect(); }} onContextMenu={(e) => { e.stopPropagation(); onMenu?.(e.nativeEvent.clientX, e.nativeEvent.clientY); }} onPointerOver={(e) => { e.stopPropagation(); onHover(true); }} onPointerOut={() => onHover(false)}>
        <cylinderGeometry args={[0.38, 0.46, 1, 20]} />
        <meshStandardMaterial ref={mat} emissiveIntensity={0.9} roughness={0.35} metalness={0.2} toneMapped={false} transparent opacity={0.96} />
      </mesh>
      <mesh ref={cap}><sphereGeometry args={[0.3, 16, 12]} /><meshBasicMaterial ref={capMat} toneMapped={false} /></mesh>
      {[ring1, ring2].map((r, i) => (
        <mesh key={i} ref={r} rotation-x={-Math.PI / 2} position-y={0.06} visible={false}>
          <torusGeometry args={[1, 0.035, 8, 56]} /><meshBasicMaterial color={COL.alarm} transparent toneMapped={false} depthWrite={false} />
        </mesh>
      ))}
      {(selected || hovered) && (
        <Line points={[[-1.25, 0.07, -1.25], [1.25, 0.07, -1.25], [1.25, 0.07, 1.25], [-1.25, 0.07, 1.25], [-1.25, 0.07, -1.25]]} color={selected ? "#3bb44a" : S.outline} lineWidth={selected ? 2.4 : 1.2} />
      )}
      <Html position={[0, towerHeight(t.loading_pct) + 0.95, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
        <div className={`whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-bold ${selected ? "bg-green text-deep" : "bg-surface/85 text-mist"}`}>{t.id}{(selected || t.status !== "ok") && ` · ${Math.round(t.loading_pct)}%`}</div>
      </Html>
      {hovered && !selected && (
        <Html position={[0, towerHeight(t.loading_pct) + 1.9, 0]} center zIndexRange={[20, 10]} style={{ pointerEvents: "none" }}>
          <div className="glass whitespace-nowrap px-2.5 py-1.5 text-[11px] !rounded-lg text-ink">{t.name}<span className="ml-2 text-muted">{t.top_oil_c}°C · {t.min_voltage_v}V</span></div>
        </Html>
      )}
    </group>
  );
}

/* ---------- feeder line with flowing power dots, and the far-end homes ---------- */
function Feeder({ t, pts }: { t: Tx; pts: P2[] }) {
  const S = useScene();
  const N = 7, ref = useRef<THREE.InstancedMesh>(null!), end = useRef<THREE.Mesh>(null!), dummy = useMemo(() => new THREE.Object3D(), []);
  const lowV = t.min_voltage_v < 216, over = t.loading_pct > 100;
  const base = lowV ? COL.warn : over ? COL.alarm : COL.flowOk;
  useFrame(({ clock }) => {
    const speed = reduceMotion ? 0 : (lowV ? 0.06 : 0.1 + Math.min(t.loading_pct, 130) / 100 * 0.22), time = clock.elapsedTime;
    for (let i = 0; i < N; i++) {
      const [x, z] = along(pts, (i / N + time * speed) % 1);
      dummy.position.set(x, 0.22, z); dummy.scale.setScalar(lowV ? 0.7 : 1); dummy.updateMatrix(); ref.current.setMatrixAt(i, dummy.matrix);
    }
    ref.current.instanceMatrix.needsUpdate = true;
    if (end.current) { const s = lowV && !reduceMotion ? 1 + Math.sin(time * 4) * 0.15 : 1; end.current.scale.setScalar(s); }
  });
  const far = pts[pts.length - 1];
  return (
    <group>
      <Line points={pts.map(([x, z]) => [x, 0.12, z] as [number, number, number])} color={base} lineWidth={1.6} transparent opacity={0.55} />
      <instancedMesh ref={ref} args={[undefined, undefined, N]}><sphereGeometry args={[0.1, 8, 8]} /><meshBasicMaterial color={base} toneMapped={false} /></instancedMesh>
      <group position={[far[0], 0, far[1]]}>
        {[[-0.22, -0.2, 0.3], [0.2, -0.12, 0.4], [0.0, 0.22, 0.28]].map(([x, z, h], i) => (
          <mesh key={i} position={[x, h / 2, z]} scale={[0.26, h, 0.26]}><boxGeometry /><meshStandardMaterial color={lowV ? COL.warn : S.home} emissive={lowV ? COL.warn : S.homeEmissive} emissiveIntensity={lowV ? 0.9 : 0.5} toneMapped={false} /></mesh>
        ))}
        <mesh ref={end} rotation-x={-Math.PI / 2} position-y={0.04} visible><ringGeometry args={[0.55, 0.62, 28]} /><meshBasicMaterial color={lowV ? COL.warn : S.homeRing} transparent opacity={lowV ? 0.9 : 0.5} toneMapped={false} /></mesh>
      </group>
    </group>
  );
}

/* ---------- camera: fixed isometric angle, smooth fly-to, wheel zoom, drag to pan ---------- */
export interface Insets { l: number; r: number; t: number; b: number }
const ZERO: Insets = { l: 0, r: 0, t: 0, b: 0 };

function Rig({ onManual, layout, target, nonce, overview, insets, zoomCmd }: { onManual?: () => void; layout: Layout; target: P2 | null; nonce: number; overview: number; insets: Insets; zoomCmd: { n: number; f: number } }) {
  const controls = useRef<any>(null);
  const { camera, size } = useThree();
  const anim = useRef<{ t: THREE.Vector3; z: number } | null>(null);
  const off = useRef({ x: 0, y: 0 });
  // zoom that fits the whole city into the part of the screen that is not covered by floating panels
  const fit = () => Math.min((size.width - insets.l - insets.r) / (layout.du + 6), (size.height - insets.t - insets.b) / (layout.dv + 9));
  const started = useRef(false);
  useEffect(() => {                         // first fit, and on "City overview"
    const c = controls.current; if (!c) return;
    if (!started.current) { started.current = true; camera.zoom = fit(); camera.updateProjectionMatrix(); c.target.set(0, 0, 0); camera.position.set(40, 40, 40); c.update(); return; }
    anim.current = { t: new THREE.Vector3(0, 0, 0), z: fit() };
  }, [overview, layout.radius, size.width > 0]);
  useEffect(() => {                         // panels opened or closed: re-frame the city
    if (!started.current) return;
    const c = controls.current;
    anim.current = { t: c ? c.target.clone() : new THREE.Vector3(), z: camera.zoom * (fit() / Math.max(fitRef.current, 1)) };
    fitRef.current = fit();
  }, [insets.l, insets.r, insets.t, insets.b]);
  const fitRef = useRef(0); fitRef.current ||= fit();
  useEffect(() => {                         // fly to the selected transformer
    if (!nonce || !target) return;
    anim.current = { t: new THREE.Vector3(target[0], 0, target[1]), z: Math.max(fit() * 1.9, 30) };
  }, [nonce]);
  useEffect(() => {                         // + and - buttons
    if (!zoomCmd.n) return;
    const c = controls.current;
    anim.current = { t: c ? c.target.clone() : new THREE.Vector3(), z: Math.min(90, Math.max(8, camera.zoom * zoomCmd.f)) };
  }, [zoomCmd.n]);
  useFrame((_, dt) => {
    const c = controls.current; if (!c) return;
    // slide the picture so the middle of the free area sits in the middle of the view
    const k0 = reduceMotion ? 1 : 1 - Math.exp(-dt * 6), ox = (insets.r - insets.l) / 2, oy = (insets.b - insets.t) / 2;
    if (Math.abs(off.current.x - ox) > 0.3 || Math.abs(off.current.y - oy) > 0.3) {
      off.current.x += (ox - off.current.x) * k0; off.current.y += (oy - off.current.y) * k0;
      camera.setViewOffset(size.width, size.height, off.current.x, off.current.y, size.width, size.height);
    }
    const a = anim.current; if (!a) return;
    const k = reduceMotion ? 1 : 1 - Math.exp(-dt * 3.2), delta = a.t.clone().sub(c.target).multiplyScalar(k);
    camera.position.add(delta); c.target.add(delta);
    camera.zoom += (a.z - camera.zoom) * k; camera.updateProjectionMatrix(); c.update();
    if (delta.length() < 0.005 && Math.abs(a.z - camera.zoom) < 0.05) anim.current = null;
  });
  return <OrbitControls ref={controls} makeDefault enableRotate={false} screenSpacePanning minZoom={8} maxZoom={90} zoomSpeed={0.8} onStart={() => { anim.current = null; onManual?.(); }} mouseButtons={{ LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }} />;
}

export default function IsoCity({ tx, selected, focus, onSelect, spotlight, extras = {}, stage = false, insets = ZERO, onMenu, onManual }: { onMenu?: (id: string, x: number, y: number) => void; onManual?: () => void; tx: Tx[]; selected: string; focus: number; onSelect: (id: string) => void; spotlight?: Spotlight | null; extras?: SpotExtras; stage?: boolean; insets?: Insets }) {
  const layout = useMemo(() => makeLayout(tx), [tx.length > 0]);          // positions never change, so build once
  const SC = useScene();
  const [hover, setHover] = useState<string | null>(null);
  const [overview, setOverview] = useState(0);
  const [zoomCmd, setZoomCmd] = useState({ n: 0, f: 1 });
  const cur = tx.find((t) => t.id === selected);
  const target = layout.pos.get(selected) ?? null;
  return (
    <div onContextMenu={(e) => e.preventDefault()} role="region" aria-label="Isometric map of the 12 transformers. Towers are tall when loaded. Use the transformer row below the map to select one with the keyboard." className={stage ? "absolute inset-0 overflow-hidden" : "glass relative h-full min-h-[200px] overflow-hidden !p-0"} style={{ background: `radial-gradient(900px 500px at 50% 35%, ${SC.bgFrom} 0%, ${SC.bgTo} 70%)` }}>
      <Canvas orthographic dpr={[1, 2]} camera={{ position: [40, 40, 40], zoom: 18, near: -400, far: 400 }} gl={{ antialias: true }} onPointerMissed={() => setHover(null)}
        style={{ cursor: hover ? "pointer" : "grab" }}>
        <ambientLight intensity={0.9} />
        <directionalLight position={[10, 18, 6]} intensity={1.4} />
        <Ground layout={layout} /><Roads layout={layout} /><Blocks layout={layout} />
        {tx.map((t) => layout.feeder.get(t.id) && <Feeder key={t.id + "f"} t={t} pts={layout.feeder.get(t.id)!} />)}
        {tx.map((t) => layout.pos.get(t.id) && (
          <Tower key={t.id} t={t} p={layout.pos.get(t.id)!} selected={t.id === selected} hovered={hover === t.id} onSelect={() => onSelect(t.id)} onMenu={(x, y) => onMenu?.(t.id, x, y)} onHover={(on) => setHover(on ? t.id : null)} />
        ))}
        {spotlight && layout.pos.get(spotlight.dt_id) && tx.find((x) => x.id === spotlight.dt_id) && (
          <SpotFX spot={spotlight} extras={extras} t={tx.find((x) => x.id === spotlight.dt_id)!} p={layout.pos.get(spotlight.dt_id)!} far={layout.feeder.get(spotlight.dt_id)!.at(-1)!} />
        )}
        <Rig onManual={onManual} layout={layout} target={target} nonce={focus} overview={overview} insets={insets} zoomCmd={zoomCmd} />
      </Canvas>

      {stage ? (
        <>
          <div className="pointer-events-none absolute flex flex-col items-end gap-2 transition-[right,bottom] duration-500" style={{ right: insets.r + 12, bottom: insets.b + 12 }}>
            <div className="glass pointer-events-auto flex flex-col gap-0.5 !rounded-2xl p-1">
              {[["+", "Zoom in", 1.35], ["\u2212", "Zoom out", 1 / 1.35]].map(([g, l, f]) => (
                <button key={l as string} aria-label={l as string} title={l as string} onClick={() => setZoomCmd((z) => ({ n: z.n + 1, f: f as number }))}
                  className="grid h-9 w-9 place-items-center !rounded-xl !border-0 !p-0 text-lg text-mist transition hover:bg-ink/10 active:scale-90">{g}</button>
              ))}
              <span className="mx-2 h-px bg-ink/15" />
              <button aria-label="Fit the whole city" title="Fit the whole city" onClick={() => setOverview((n) => n + 1)}
                className="grid h-9 w-9 place-items-center !rounded-xl !border-0 !p-0 text-mist transition hover:bg-ink/10 active:scale-90">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
              </button>
            </div>
            <div className="glass pointer-events-none flex flex-wrap justify-end gap-x-3 gap-y-1 !rounded-full px-3 py-1.5 text-[11px] text-mist">
              {[["Healthy", COL.ok], ["Watch", COL.warn], ["Alarm", COL.alarm], ["Power flow", COL.flowOk]].map(([l, c]) => (
                <span key={l} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</span>
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
      <div className="pointer-events-none absolute left-4 top-4">
        <h2 className="text-sm text-ink">Network map · Pune</h2>
        <p className="text-[11px] text-muted">Tower height = loading. Click a tower to select it. Drag to move, scroll to zoom.</p>
      </div>
      {cur && (
        <div className="glass absolute right-3 top-3 w-[210px] !rounded-xl p-3 text-xs" style={{ background: "color-mix(in srgb, var(--surface) 85%, transparent)" }}>
          <div className="flex items-center justify-between"><b className="text-ink">{cur.id}</b><span className="text-[10px] font-bold uppercase" style={{ color: statusHex(cur.status) }}>{cur.status}</span></div>
          <div className="truncate text-muted">{cur.name}</div>
          <div className="mt-1.5 grid grid-cols-3 gap-1 text-center">
            <div><div className="text-[9px] uppercase text-muted">Loading</div><b className="text-ink"><Fig id={cur.figures.loading_pct} value={cur.loading_pct} unit="%" /></b></div>
            <div><div className="text-[9px] uppercase text-muted">Top-oil</div><b className="text-ink"><Fig id={cur.figures.top_oil_c} value={cur.top_oil_c} unit="°C" /></b></div>
            <div><div className="text-[9px] uppercase text-muted">End volt</div><b className="text-ink"><Fig id={cur.figures.min_voltage_v} value={cur.min_voltage_v} unit="V" /></b></div>
          </div>
        </div>
      )}
      <button onClick={() => setOverview((n) => n + 1)}
        className="absolute bottom-3 left-3 rounded-lg border border-ink/20 bg-surface/80 px-3 py-1.5 text-[11px] text-mist backdrop-blur transition hover:border-green hover:text-ink">City overview</button>
      <div className="pointer-events-none absolute bottom-3 right-3 flex flex-wrap justify-end gap-x-3 gap-y-1 rounded-lg bg-surface/70 px-3 py-1.5 text-[11px] text-mist backdrop-blur">
        {[["Healthy", COL.ok], ["Watch", COL.warn], ["Alarm", COL.alarm]].map(([l, c]) => (
          <span key={l} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: COL.flowOk }} />Power flow</span>
      </div>
        </>
      )}
    </div>
  );
}
