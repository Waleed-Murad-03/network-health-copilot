import { AnimatePresence, motion } from "framer-motion";
import type { AuditEntry } from "../lib/types";

const actorColor: Record<string, string> = {
  human: "#3bb44a", agent: "#d0cfd3", llm: "#d0cfd3", simulator: "#f59e0b", system: "#59574c", activepieces: "#3bb44a",
};

export default function AuditLog({ audit }: { audit: AuditEntry[] }) {
  const rows = [...audit].reverse().slice(0, 40);
  return (
    <section className="glass flex min-h-0 flex-col p-4">
      <h2 className="mb-2 text-sm text-white">Audit log</h2>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1 text-xs">
        <AnimatePresence initial={false}>
          {rows.map((e) => (
            <motion.div key={e.id} layout initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} className="flex gap-2 rounded-md bg-white/5 px-2 py-1">
              <span className="shrink-0 text-mist/50">{e.ts.slice(11, 19)}</span>
              <span className="w-20 shrink-0 font-bold uppercase" style={{ color: actorColor[e.actor] ?? "#d0cfd3" }}>{e.actor}</span>
              <span className="text-mist">{e.event.replace(/_/g, " ")}{e.detail ? `: ${e.detail}` : ""}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </section>
  );
}
