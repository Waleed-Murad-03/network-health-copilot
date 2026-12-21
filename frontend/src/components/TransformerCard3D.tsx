import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Sparkles } from "@react-three/drei";
import * as THREE from "three";
import type { Tx } from "../lib/types";
import { statusColor, statusText } from "../lib/api";
import { Fig } from "./Fig";

const GREEN = new THREE.Color("#3bb44a"), AMBER = new THREE.Color("#f59e0b"), RED = new THREE.Color("#ef4444");
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** 0 = cool, 1 = dangerously hot. Colour goes brand green -> amber -> red (orange/red are warnings only). */
function heatColor(h: number, out = new THREE.Color()) {
  return h < 0.5 ? out.copy(GREEN).lerp(AMBER, h * 2) : out.copy(AMBER).lerp(RED, (h - 0.5) * 2);
}

function Model({ oil, hot, alarm }: { oil: number; hot: number; alarm: boolean }) {
  // Target heat levels come straight from the simulator's temperatures
  const body = clamp01((oil - 45) / 55);        // tank follows top-oil: 45 C cool .. 100 C very hot
  const fins = clamp01((hot - 60) / 70);        // radiators follow the hot-spot: 60 C .. 130 C
  const tank = useRef<THREE.MeshStandardMaterial>(null!);
  // One material shared by every fin, so they all glow together
  const finMat = useRef(new THREE.MeshStandardMaterial({ color: "#3a4272", metalness: 0.65, roughness: 0.4, emissive: new THREE.Color("#3bb44a"), emissiveIntensity: 0.15 }));
  const halo = useRef<THREE.MeshBasicMaterial>(null!);
  const light = useRef<THREE.PointLight>(null!);
  const ring = useRef<THREE.MeshBasicMaterial>(null!);
  const c = useMemo(() => new THREE.Color(), []);

  useFrame(({ clock }, dt) => {
    const k = 1 - Math.exp(-dt * 3);   // smooth easing toward the target
    const pulse = alarm ? 0.75 + 0.25 * Math.sin(clock.elapsedTime * 5) : 1;
    heatColor(body, c); tank.current.emissive.lerp(c, k);
    tank.current.emissiveIntensity += (0.12 + body * 1.0 * pulse - tank.current.emissiveIntensity) * k;
    heatColor(fins, c); finMat.current.emissive.lerp(c, k);
    finMat.current.emissiveIntensity += (0.15 + fins * 1.6 * pulse - finMat.current.emissiveIntensity) * k;
    heatColor(body, c); halo.current.color.lerp(c, k);
    halo.current.opacity += (0.03 + body * 0.22 * pulse - halo.current.opacity) * k;
    light.current.color.lerp(c, k);
    light.current.intensity += (1 + body * 14 * pulse - light.current.intensity) * k;
    ring.current.color.lerp(c, k);
  });

  const steel = { color: "#3a4272", metalness: 0.65, roughness: 0.4 } as const;
  return (
    <group position={[0, -1.1, 0]}>
      {/* base plinth and status ring */}
      <mesh position={[0, 0.07, 0]}><boxGeometry args={[3.8, 0.14, 2.2]} /><meshStandardMaterial color="#232849" metalness={0.5} roughness={0.6} /></mesh>
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[2.35, 2.42, 64]} /><meshBasicMaterial ref={ring} color="#3bb44a" transparent opacity={0.8} /></mesh>

      {/* tank + lid */}
      <mesh position={[0, 0.95, 0]}><boxGeometry args={[2.4, 1.6, 1.4]} /><meshStandardMaterial ref={tank} {...steel} emissive="#3bb44a" emissiveIntensity={0.12} /></mesh>
      <mesh position={[0, 1.79, 0]}><boxGeometry args={[2.55, 0.1, 1.55]} /><meshStandardMaterial color="#2c3363" metalness={0.7} roughness={0.35} /></mesh>

      {/* radiator fins on both sides */}
      {[-1, 1].flatMap((side) => Array.from({ length: 9 }, (_, i) => (
        <mesh key={`${side}-${i}`} position={[side * (1.35 + i * 0.11), 0.95, 0]}>
          <boxGeometry args={[0.05, 1.3, 1.0]} />
          <primitive object={finMat.current} attach="material" />
        </mesh>
      )))}

      {/* conservator tank */}
      <mesh position={[0, 2.25, -0.35]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.24, 0.24, 1.9, 32]} /><meshStandardMaterial {...steel} /></mesh>
      {[-0.7, 0.7].map((x) => <mesh key={x} position={[x, 2.0, -0.35]}><boxGeometry args={[0.08, 0.4, 0.08]} /><meshStandardMaterial {...steel} /></mesh>)}

      {/* three HV bushings with ribbed insulators */}
      {[-0.7, 0, 0.7].map((x) => (
        <group key={x} position={[x, 1.84, 0.3]}>
          <mesh position={[0, 0.3, 0]}><cylinderGeometry args={[0.07, 0.1, 0.6, 16]} /><meshStandardMaterial color="#d0cfd3" roughness={0.35} metalness={0.1} /></mesh>
          {[0.12, 0.26, 0.4, 0.54].map((y) => <mesh key={y} position={[0, y, 0]}><cylinderGeometry args={[0.17, 0.17, 0.035, 20]} /><meshStandardMaterial color="#d0cfd3" roughness={0.35} /></mesh>)}
          <mesh position={[0, 0.66, 0]}><cylinderGeometry args={[0.04, 0.04, 0.1, 12]} /><meshStandardMaterial color="#59574c" metalness={0.8} roughness={0.3} /></mesh>
        </group>
      ))}
      {/* four LV bushings on the front */}
      {[-0.55, -0.18, 0.18, 0.55].map((x) => (
        <mesh key={x} position={[x, 1.55, 0.78]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.05, 0.07, 0.25, 12]} /><meshStandardMaterial color="#59574c" metalness={0.8} roughness={0.35} /></mesh>
      ))}
      {/* nameplate in brand green */}
      <mesh position={[0, 0.9, 0.71]}><boxGeometry args={[0.7, 0.28, 0.02]} /><meshStandardMaterial color="#3bb44a" emissive="#3bb44a" emissiveIntensity={0.5} /></mesh>

      {/* heat halo: a slightly larger translucent shell that glows with temperature */}
      <mesh position={[0, 1.05, 0]}><boxGeometry args={[4.9, 1.95, 1.7]} /><meshBasicMaterial ref={halo} transparent opacity={0.05} color="#3bb44a" blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.BackSide} /></mesh>
      <pointLight ref={light} position={[0, 1.2, 1.6]} distance={9} intensity={1} color="#3bb44a" />
    </group>
  );
}

export default function TransformerCard3D({ t }: { t: Tx | undefined }) {
  if (!t) return null;
  const heat = clamp01((t.top_oil_c - 45) / 55);
  const sparkColor = heatColor(heat).getStyle();
  return (
    <section className="glass relative h-[380px] overflow-hidden !p-0">
      <Canvas camera={{ position: [5.2, 2.4, 6], fov: 36 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
        <ambientLight intensity={0.55} />
        <directionalLight position={[4, 6, 5]} intensity={1.6} />
        <directionalLight position={[-5, 3, -4]} intensity={0.6} color="#8da0ff" />
        <Model oil={t.top_oil_c} hot={t.hot_spot_c} alarm={t.status === "alarm"} />
        {heat > 0.35 && <Sparkles key={Math.round(heat * 4)} count={Math.round(20 + heat * 80)} scale={[4.6, 2.6, 2.2]} position={[0, 0.8, 0]} size={3.5} speed={0.6 + heat} color={sparkColor} opacity={0.9} />}
        <OrbitControls enablePan={false} autoRotate autoRotateSpeed={0.9} minDistance={5} maxDistance={11} minPolarAngle={0.5} maxPolarAngle={Math.PI / 2 - 0.05} />
      </Canvas>
      <div className="pointer-events-none absolute left-4 top-4">
        <h2 className="text-sm text-ink">{t.id} · live thermal model</h2>
        <p className="text-[11px] text-muted">Drag to rotate · glow follows top-oil temperature</p>
      </div>
      <div className="absolute bottom-4 left-4 flex gap-3">
        <div className="rounded-xl border border-ink/10 bg-surface/70 px-3 py-2 backdrop-blur">
          <div className="text-[10px] uppercase tracking-wider text-muted">Top-oil</div>
          <div className="text-2xl font-bold" style={{ color: statusColor(t.top_oil_c > 85 ? "alarm" : t.top_oil_c > 75 ? "warn" : "ok") }}>
            <Fig id={t.figures.top_oil_c} value={t.top_oil_c} unit="°C" />
          </div>
        </div>
        <div className="rounded-xl border border-ink/10 bg-surface/70 px-3 py-2 backdrop-blur">
          <div className="text-[10px] uppercase tracking-wider text-muted">Hot-spot</div>
          <div className="text-2xl font-bold text-ink"><Fig id={t.figures.hot_spot_c} value={t.hot_spot_c} unit="°C" /></div>
        </div>
      </div>
      <span className="pointer-events-none absolute right-4 top-4 rounded-full px-3 py-1 text-xs font-bold uppercase"
        style={{ color: statusText(t.status), border: `1px solid ${statusColor(t.status)}` }}>{t.status}</span>
    </section>
  );
}
