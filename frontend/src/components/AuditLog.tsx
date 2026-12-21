import { AnimatePresence, motion } from "framer-motion";
import type { AuditEntry } from "../lib/types";

const actorColor: Record<string, string> = {
  human: "var(--c-green)", agent: "var(--c-mist)", llm: "var(--c-mist)", simulator: "var(--c-warn)", system: "var(--c-olive)", activepieces: "var(--c-green)",
};

export default function AuditLog({ audit }: { audit: AuditEntry[] }) {
  const rows = [...audit].reverse().slice(0, 40);
  return (
    <section className="glass flex min-h-0 flex-col p-4">
      <h2 className="mb-2 text-sm text-ink">Audit log</h2>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1 text-xs">
        <AnimatePresence initial={false}>
          {rows.map((e) => (
            <motion.div key={e.id} layout initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} className="flex gap-2 rounded-md bg-ink/5 px-2 py-1">
              <span className="shrink-0 text-muted">{e.ts.slice(11, 19)}</span>
              <span className="w-20 shrink-0 font-bold uppercase" style={{ color: actorColor[e.actor] ?? "var(--c-mist)" }}>{e.actor}</span>
              <span className="text-mist">{e.event.replace(/_/g, " ")}{e.detail ? `: ${e.detail}` : ""}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </section>
  );
}
