import { AnimatePresence, motion } from "framer-motion";
import type { AgentRun, AgentStep } from "../lib/types";
import { Fig } from "./Fig";
import ApprovalCard from "./ApprovalCard";
import BeforeAfter from "./BeforeAfter";

const NAMES = ["Detect", "Analyse", "Diagnose", "Recommend", "Orchestrate", "Restore & learn"];
const SOURCE: Record<string, string> = { llm: "AI wording · numbers verified", template: "Template wording", rules: "Rules + AI choice" };

export function StepBody({ s }: { s: AgentStep }) {
  const cand = (s.extra?.candidates ?? []) as { id: string; title: string; score: number }[];
  return (
    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="overflow-hidden">
      <p className="mt-1 text-sm leading-relaxed text-mist">{s.text}</p>
      {s.step === "Diagnose" && s.extra?.cause && (
        <div className="mt-2 rounded-xl border border-green/40 bg-green/10 p-3">
          <div className="text-[11px] uppercase tracking-wider text-mist/60">Probable cause</div>
          <div className="flex items-baseline justify-between gap-3">
            <b className="text-white">{s.extra.cause}</b>
            {s.figures?.filter((f) => f.key === "diagnosis_confidence").map((f) => (
              <span key={f.figure_id} className="text-xl font-bold text-green"><Fig id={f.figure_id} value={f.value} unit="%" decimals={0} /></span>
            ))}
          </div>
          {cand.length > 1 && <div className="mt-1 text-[11px] text-mist/60">Also considered: {cand.slice(1).map((c) => `${c.title} (${Math.round(c.score * 100)}%)`).join(" · ")}</div>}
        </div>
      )}
      {!!s.tools?.length && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {s.tools.map((t, i) => <span key={i} className="rounded-md border border-white/15 bg-deep/60 px-2 py-0.5 font-mono text-[10.5px] text-mist/80">{t.name}()</span>)}
        </div>
      )}
      {!!s.figures?.length && s.step !== "Restore & learn" && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {s.figures.filter((f) => f.key !== "diagnosis_confidence").map((f) => (
            <span key={f.figure_id} className="rounded-md bg-white/5 px-2 py-0.5 text-[11px] text-mist/80">{f.label}: <b className="text-white"><Fig id={f.figure_id} value={f.value} unit={f.unit} decimals={f.decimals} /></b></span>
          ))}
        </div>
      )}
      {s.source && <div className="mt-2 text-[10.5px] uppercase tracking-wider text-mist/40">{SOURCE[s.source]}</div>}
    </motion.div>
  );
}

export default function AgentTimeline({ run, selected, onRun }: { run: AgentRun | null; selected: string; onRun: () => void }) {
  const running = run?.status === "running" || run?.status === "awaiting_approval";
  const byIdx = new Map((run?.steps ?? []).map((s) => [s.index, s]));
  return (
    <section className="glass h-full overflow-y-auto p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base text-white">Network health agent{run ? ` · ${run.dt_id}` : ""}</h2>
          <p role="status" aria-live="polite" className="text-xs text-mist/60">{run ? (running ? "Working…" : run.status === "awaiting_approval" ? "Waiting for your decision. Nothing changes until you approve." : run.status === "failed" ? "Run failed, see the audit log" : run.status === "cancelled" ? "Run cancelled" : "Last run finished") : "Starts by itself when a transformer goes into alarm."}</p>
        </div>
        <button onClick={onRun} disabled={running}
          className="rounded-lg border border-green/60 px-4 py-2 text-xs text-green transition hover:bg-green hover:text-deep active:scale-95 disabled:opacity-40">
          Run on {selected}
        </button>
      </div>
      <ol className="space-y-2">
        <AnimatePresence initial={false}>
          {NAMES.map((name, i) => {
            const s = byIdx.get(i);
            const state = s ? (s.status === "done" ? "done" : "running") : "pending";
            return (
              <motion.li key={name} layout className={`rounded-xl border p-3 ${state === "pending" ? "border-white/5 opacity-40" : "border-white/10 bg-white/[.04]"}`}>
                <div className="flex items-center gap-3">
                  <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${state === "done" ? "bg-green text-deep" : state === "running" ? "animate-pulse bg-green/30 text-green" : "bg-white/10 text-mist/60"}`}>{state === "done" ? "✓" : i + 1}</span>
                  <h3 className="text-sm text-white">{name}</h3>
                  {state === "running" && <span className="text-xs text-green">working…</span>}
                </div>
                {s?.status === "done" && <StepBody s={s} />}
                {s?.status === "running" && s.text && <p className="mt-1 text-sm text-mist">{s.text}</p>}
                {i === 5 && s && s.extra?.outcome !== "no_change" && run && <BeforeAfter s={s} dt={run.dt_id} />}
                {i === 4 && !!run?.actions?.length && (
                  <div className="mt-3 space-y-2">
                    {run.actions.map((a) => <ApprovalCard key={a.id} a={a} canDecide={run.status === "awaiting_approval"} />)}
                  </div>
                )}
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ol>
    </section>
  );
}
