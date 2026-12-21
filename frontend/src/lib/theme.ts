import { useSyncExternalStore } from "react";

export type Theme = "dark" | "light";
const KEY = "nh-theme";
const listeners = new Set<() => void>();

export const getTheme = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");
export function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(KEY, t); } catch { /* private mode: the choice just is not remembered */ }
  listeners.forEach((f) => f());
}
export const toggleTheme = () => setTheme(getTheme() === "dark" ? "light" : "dark");
export function useTheme(): Theme {
  return useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, getTheme, () => "dark" as Theme);
}

/** Colours for the 3D scenes (three.js cannot read CSS variables, so they are listed here). */
export interface ScenePalette {
  bgFrom: string; bgTo: string; gridCell: string; gridSection: string; blockA: string; blockB: string; blockEmissive: string;
  road: string; roadGlow: number; pad: string; padEmissive: string; outline: string; home: string; homeEmissive: string; homeRing: string;
}
export const SCENE: Record<Theme, ScenePalette> = {
  dark: { bgFrom: "#232a5c", bgTo: "#181c34", gridCell: "#262e66", gridSection: "#364190", blockA: "#151a40", blockB: "#252d70", blockEmissive: "#0c1030",
    road: "#4a55a8", roadGlow: 0.55, pad: "#1a2050", padEmissive: "#232b6a", outline: "#d0cfd3", home: "#3a4590", homeEmissive: "#27307a", homeRing: "#2f3a7a" },
  light: { bgFrom: "#ffffff", bgTo: "#dde4ed", gridCell: "#c9d2e0", gridSection: "#aebbd0", blockA: "#dbe2ee", blockB: "#c4cee0", blockEmissive: "#b4c0d8",
    road: "#8e9bd0", roadGlow: 0.25, pad: "#c3cbe0", padEmissive: "#aab5d6", outline: "#3a4056", home: "#6f7cc0", homeEmissive: "#5967ad", homeRing: "#7f8cc8" },
};
export const useScene = () => SCENE[useTheme()];
