import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { ColumnLayer, PathLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { Tx } from "../lib/types";

const CENTER: [number, number] = [73.857, 18.535];
const OVERVIEW = { center: CENTER, zoom: 10.6, pitch: 58, bearing: -18 };
const TILEJSON = "https://tiles.openfreemap.org/planet";   // free vector tiles, no API key
const BG_LAYER: maplibregl.LayerSpecification = { id: "bg", type: "background", paint: { "background-color": "#181c34" } };
// Offline: plain Deep Blue. Online: roads, water, parks and 3D buildings in brand colours (no sprites or fonts needed).
const FALLBACK_STYLE: maplibregl.StyleSpecification = { version: 8, sources: {}, layers: [BG_LAYER] };
const major = ["motorway", "trunk", "primary"], mid = ["secondary", "tertiary"];
const ROAD = (id: string, classes: string[], color: string, w: number[]): maplibregl.LayerSpecification => ({
  id, type: "line", source: "omt", "source-layer": "transportation", filter: ["in", ["get", "class"], ["literal", classes]],
  layout: { "line-cap": "round", "line-join": "round" },
  paint: { "line-color": color, "line-width": ["interpolate", ["linear"], ["zoom"], 8, w[0], 14, w[1], 18, w[2]] },
});
const TILE_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: { omt: { type: "vector", url: TILEJSON, attribution: "© OpenStreetMap contributors · OpenFreeMap" } },
  layers: [
    BG_LAYER,
    { id: "park", type: "fill", source: "omt", "source-layer": "landcover", filter: ["in", ["get", "class"], ["literal", ["grass", "wood"]]], paint: { "fill-color": "#1d2d3f", "fill-opacity": 0.7 } },
    { id: "water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": "#0d1128" } },
    { id: "waterway", type: "line", source: "omt", "source-layer": "waterway", paint: { "line-color": "#0d1128", "line-width": 1.5 } },
    ROAD("road-minor", ["minor", "service", "residential", "living_street"], "#2a3158", [0.2, 0.8, 4]),
    ROAD("road-mid", mid, "#3a4272", [0.5, 1.6, 8]),
    ROAD("road-major", major, "#5a639a", [1, 2.6, 12]),
    { id: "buildings", type: "fill-extrusion", source: "omt", "source-layer": "building", minzoom: 13,
      paint: { "fill-extrusion-color": "#2f3668", "fill-extrusion-opacity": 0.85,
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0] } },
  ],
};

type RGBA = [number, number, number, number];
const GREEN: RGBA = [59, 180, 74, 255], AMBER: RGBA = [245, 158, 11, 255], RED: RGBA = [239, 68, 68, 255];
const colorOf = (s: string): RGBA => (s === "alarm" ? RED : s === "warn" ? AMBER : GREEN);

/** Small deterministic hash -> 0..1, so building clusters never jump between frames. */
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967295; };

interface Bldg { id: string; dt: string; pos: [number, number]; f: number }
const buildingCache = new Map<string, Bldg[]>();
function buildings(t: Tx): Bldg[] {
  let b = buildingCache.get(t.id);
  if (!b) {
    b = Array.from({ length: 16 }, (_, i) => {
      const a = hash(`${t.id}a${i}`) * Math.PI * 2, r = 380 + hash(`${t.id}r${i}`) * 520;   // metres from the transformer
      return { id: `${t.id}-${i}`, dt: t.id, f: 0.55 + hash(`${t.id}f${i}`) * 0.9,
        pos: [t.lng + (r * Math.cos(a)) / (111320 * Math.cos((t.lat * Math.PI) / 180)), t.lat + (r * Math.sin(a)) / 110540] as [number, number] };
    });
    buildingCache.set(t.id, b);
  }
  return b;
}

/** The feeder runs from the transformer in a fixed direction; its length comes from the simulator data (km). */
function feeder(t: Tx, km: number) {
  const a = hash(t.id + "feeder") * Math.PI * 2, d = km * 1000;
  const end: [number, number] = [t.lng + (d * Math.cos(a)) / (111320 * Math.cos((t.lat * Math.PI) / 180)), t.lat + (d * Math.sin(a)) / 110540];
  return { path: [[t.lng, t.lat], end] as [number, number][], end };
}
const FEEDER_KM: Record<string, number> = { "DT-04": 0.85 };   // others are short; real length shown in the card

export default function MapScene({ tx, selected, focus, onSelect }: { tx: Tx[]; selected: string; focus: number; onSelect: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const txRef = useRef<Tx[]>(tx);
  const selRef = useRef(selected);
  const selectCb = useRef(onSelect);
  const [offline, setOffline] = useState(false);
  txRef.current = tx; selRef.current = selected; selectCb.current = onSelect;

  // ---- create the map once ----
  useEffect(() => {
    let dead = false;
    (async () => {
      let style = TILE_STYLE;
      try {
        const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 3500);
        await fetch(TILEJSON, { signal: ctl.signal }); clearTimeout(to);
      } catch { style = FALLBACK_STYLE; setOffline(true); }   // offline: plain Deep Blue, layers still render
      if (dead || !box.current) return;
      const map = new maplibregl.Map({ container: box.current, style, ...OVERVIEW, maxPitch: 75, attributionControl: { compact: true } });
      map.on("error", (e) => console.warn("map error", e.error?.message));
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
      const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
      map.addControl(overlay as unknown as maplibregl.IControl);
      mapRef.current = map; overlayRef.current = overlay;
      if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__map = map;   // handy for debugging in the console
    })();
    return () => { dead = true; mapRef.current?.remove(); mapRef.current = null; overlayRef.current = null; };
  }, []);

  // ---- animation loop: layers are rebuilt ~30x a second so rings pulse and columns glide ----
  useEffect(() => {
    let raf = 0, last = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 33 || !overlayRef.current) return;
      last = now;
      const data = txRef.current, sel = selRef.current;
      const alarms = data.filter((t) => t.status === "alarm");
      const ph = (now / 1800) % 1;
      const bl = data.flatMap(buildings);
      const byId = new Map(data.map((t) => [t.id, t]));
      overlayRef.current.setProps({
        layers: [
          new PathLayer({ id: "feeders", data, getPath: (t: Tx) => feeder(t, FEEDER_KM[t.id] ?? 0.4).path, getColor: [208, 207, 211, 70], widthMinPixels: 1.5, getWidth: 6 }),
          new ScatterplotLayer({ id: "feeder-ends", data, getPosition: (t: Tx) => feeder(t, FEEDER_KM[t.id] ?? 0.4).end,
            getFillColor: (t: Tx) => (t.min_voltage_v < 216 ? RED : t.min_voltage_v < 221 ? AMBER : [208, 207, 211, 160]) as RGBA,
            getRadius: 7, radiusUnits: "pixels", updateTriggers: { getFillColor: data.map((t) => t.min_voltage_v < 216 ? 2 : t.min_voltage_v < 221 ? 1 : 0).join() } }),
          new ColumnLayer({ id: "buildings", data: bl, diskResolution: 4, radius: 60, extruded: true, getPosition: (b: Bldg) => b.pos,
            getElevation: (b: Bldg) => 30 + (byId.get(b.dt)?.loading_pct ?? 0) * 3.2 * b.f,
            getFillColor: (b: Bldg) => { const c = colorOf(byId.get(b.dt)?.status ?? "ok"); return [c[0], c[1], c[2], 150] as RGBA; },
            transitions: { getElevation: 700, getFillColor: 700 }, material: { ambient: 0.6, diffuse: 0.6, shininess: 40 },
            updateTriggers: { getElevation: data.map((t) => t.loading_pct).join(), getFillColor: data.map((t) => t.status).join() } }),
          new ColumnLayer({ id: "columns", data, diskResolution: 24, radius: 120, extruded: true, pickable: true, getPosition: (t: Tx) => [t.lng, t.lat],
            getElevation: (t: Tx) => 60 + t.loading_pct * 14, getFillColor: (t: Tx) => colorOf(t.status),
            getLineColor: [255, 255, 255, 90], transitions: { getElevation: 700, getFillColor: 700 },
            material: { ambient: 0.5, diffuse: 0.7, shininess: 80 }, onClick: (i: { object?: Tx }) => i.object && selectCb.current(i.object.id),
            updateTriggers: { getElevation: data.map((t) => t.loading_pct).join(), getFillColor: data.map((t) => t.status).join() } }),
          new ScatterplotLayer({ id: "glow", data, getPosition: (t: Tx) => [t.lng, t.lat], getFillColor: (t: Tx) => { const c = colorOf(t.status); return [c[0], c[1], c[2], t.status === "ok" ? 40 : 90] as RGBA; },
            getRadius: (t: Tx) => (t.id === sel ? 34 : 24), radiusUnits: "pixels", updateTriggers: { getFillColor: data.map((t) => t.status).join(), getRadius: sel } }),
          new ScatterplotLayer({ id: "core", data, getPosition: (t: Tx) => [t.lng, t.lat], getFillColor: (t: Tx) => colorOf(t.status), getRadius: 6, radiusUnits: "pixels",
            stroked: true, getLineColor: (t: Tx) => (t.id === sel ? [255, 255, 255, 255] : [255, 255, 255, 0]), lineWidthMinPixels: 2,
            updateTriggers: { getFillColor: data.map((t) => t.status).join(), getLineColor: sel } }),
          ...[0, 0.5].map((off) => new ScatterplotLayer({ id: `ring${off}`, data: alarms, getPosition: (t: Tx) => [t.lng, t.lat],
            getRadius: 200 + ((ph + off) % 1) * 1500, radiusUnits: "meters", filled: false, stroked: true, getLineWidth: 3, lineWidthUnits: "pixels",
            getLineColor: [239, 68, 68, Math.round(255 * (1 - ((ph + off) % 1)))], updateTriggers: { getRadius: ph, getLineColor: ph } })),
        ],
        getTooltip: ({ object }: { object?: Tx }) => object && object.loading_pct !== undefined ? {
          html: `<b>${object.id}</b> ${object.name}<br/>${object.loading_pct}% loading · ${object.top_oil_c} °C`,
          style: { background: "rgba(24,28,52,.95)", color: "#fff", border: "1px solid rgba(208,207,211,.2)", borderRadius: "10px", fontFamily: "Barlow", fontSize: "12px" },
        } : null,
      } as never);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ---- smooth camera fly-to when the selection changes ----
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = txRef.current.find((x) => x.id === selected);
    if (t && mapRef.current) mapRef.current.flyTo({ center: [t.lng, t.lat], zoom: 14.2, pitch: 62, bearing: -28, duration: 2400, essential: true });
  }, [focus]);

  return (
    <div className="glass relative h-[320px] overflow-hidden sm:h-[460px] !p-0">
      <div ref={box} style={{ position: "absolute", inset: 0 }} />
      <div className="pointer-events-none absolute left-4 top-4">
        <h2 className="text-sm text-white">Network map · Pune</h2>
        <p className="text-[11px] text-mist/60">Column height = loading. Click a transformer to fly in.{offline && " (offline: plain background)"}</p>
      </div>
      <button onClick={() => mapRef.current?.flyTo({ ...OVERVIEW, duration: 2000 })}
        className="absolute bottom-4 left-4 rounded-lg border border-white/20 bg-deep/80 px-3 py-1.5 text-[11px] text-mist backdrop-blur transition hover:border-green hover:text-white">City overview</button>
      <div className="pointer-events-none absolute bottom-4 right-4 flex gap-3 rounded-lg bg-deep/70 px-3 py-1.5 text-[11px] text-mist backdrop-blur">
        {[["Healthy", "#3bb44a"], ["Watch", "#f59e0b"], ["Alarm", "#ef4444"]].map(([l, c]) => (
          <span key={l} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</span>
        ))}
      </div>
    </div>
  );
}
