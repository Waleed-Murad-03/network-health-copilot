import type { Lineage } from "./types";

export async function postCause(body: Record<string, unknown>): Promise<string> {
  const r = await fetch("/api/causes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json()).detail ?? "Request failed");
  return (await r.json()).detail as string;
}

export async function resetScenario() {
  await fetch("/api/reset", { method: "POST" });
}

const cache = new Map<string, { at: number; data: Lineage }>();
export async function getLineage(id: string): Promise<Lineage> {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 1500) return hit.data;
  const r = await fetch(`/api/lineage/${encodeURIComponent(id)}`);
  if (!r.ok) throw new Error("No lineage");
  const data = (await r.json()) as Lineage;
  cache.set(id, { at: Date.now(), data });
  return data;
}

export const statusColor = (s: string) =>
  s === "alarm" ? "var(--color-alert)" : s === "warn" ? "var(--color-warn)" : "var(--color-green)";

/** Status colour safe for text (passes contrast on glass in both themes). */
export const statusText = (s: string) => (s === "alarm" ? "var(--bad)" : s === "warn" ? "var(--warn)" : "var(--leaf)");
