import { AnimatePresence, motion } from "framer-motion";
import type { AgentRun } from "../../lib/types";
import { agentAt } from "../../lib/agents";

/** Top-centre pill that shows what the agent is doing right now. Click it to open the Agent panel. */
export default function MissionIsland({ run, onOpen, manual, onResume, cx, maxW }: { cx: number; maxW: number; run: AgentRun | null; onOpen: () => void; manual: boolean; onResume: () => void }) {
  const live = !!run && (run.status === "running" || run.status === "awaiting_approval");
  const names = run?.step_names ?? [];
  const cur = run ? Math.max(0, run.steps.length - 1) : 0;
  const beat = run?.beats?.[run.beats.length - 1];
  const waiting = run?.status === "awaiting_approval";
  return (
    <div style={{ left: cx, maxWidth: maxW }} className="pointer-events-none fixed top-[76px] z-30 flex -translate-x-1/2 flex-col items-center gap-2">
      <AnimatePresence>
        {live && run && (
          <motion.button key="island" onClick={onOpen} aria-label={`Agent is working on ${run.dt_id}. Open the Agent panel`}
            initial={{ opacity: 0, y: -16, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 300, damping: 26 }}
            className={`glass pointer-events-auto flex max-w-full items-center gap-3 !rounded-full !border-0 px-4 py-2 text-left ${waiting ? "ring-2 ring-[#f59e0b]" : ""}`}>
            <span className="flex shrink-0 gap-1" aria-hidden="true">
              {(names.length ? names : [1, 2, 3, 4, 5, 6]).map((_, i) => (
                <span key={i} className={`h-1.5 w-1.5 rounded-full ${i < cur ? "bg-green" : i === cur ? (waiting ? "bg-[#f59e0b]" : "animate-pulse bg-green") : "bg-ink/20"}`} />
              ))}
            </span>
            <span className="min-w-0">
              <span className="block text-[11px] leading-tight text-muted">{agentAt(cur)?.name ?? "Agent"} agent · {run.dt_id} · {waiting ? "needs your decision" : "working"}</span>
              <span className="block truncate text-[13px] font-semibold leading-tight text-ink">{waiting ? "Waiting for you to approve or reject" : beat?.text ?? "Starting…"}</span>
            </span>
          </motion.button>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {manual && live && (
          <motion.button key="resume" onClick={onResume} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="glass pointer-events-auto !rounded-full !border-0 px-3 py-1 text-xs text-ink">Resume auto camera</motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
