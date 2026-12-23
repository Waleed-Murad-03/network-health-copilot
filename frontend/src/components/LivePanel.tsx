import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import type { AgentBeat, AgentRun } from "../lib/types";
import ApprovalCard from "./ApprovalCard";
import BeforeAfter from "./BeforeAfter";
import { StepBody } from "./AgentTimeline";
import KpiStrip from "./KpiStrip";
import { AGENTS, agentAt } from "../lib/agents";

export const NAMES = ["Detect", "Analyse", "Diagnose", "Recommend", "Orchestrate", "Restore & learn"];
const FALLBACK = ["The system sees something is wrong", "Working out what is happening", "Finding the most likely cause", "Choosing safe fixes", "Waiting for your decision", "Checking the fix worked"];

const ACTOR: Record<string, { label: string; cls: string }> = {
  rules: { label: "Rules", cls: "bg-sky-500/15 text-sky-800 dark:bg-sky-400/20 dark:text-sky-200" },
  simulator: { label: "Simulator", cls: "bg-indigo-500/15 text-indigo-800 dark:bg-indigo-400/25 dark:text-indigo-200" },
  tool: { label: "Tool", cls: "bg-ink/10 text-mist" },
  ai: { label: "AI", cls: "bg-violet-500/15 text-violet-800 dark:bg-violet-400/25 dark:text-violet-200" },
  guard: { label: "Check", cls: "bg-green/20 text-leaf" },
  human: { label: "You", cls: "bg-green text-deep" },
  system: { label: "System", cls: "bg-ink/10 text-mist" },
  agent: { label: "Agent", cls: "bg-amber-500/20 text-amber-900 dark:bg-amber-400/20 dark:text-amber-200" },
};
export function Badge({ actor }: { actor: string }) {
  const a = ACTOR[actor] ?? ACTOR.system;
  return <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider ${a.cls}`}>{a.label}</span>;
}

function BeatRow({ b, last, live }: { b: AgentBeat; last: boolean; live: boolean }) {
  return (
    <motion.li initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className="flex items-start gap-2 py-1 text-[13px] leading-snug">
      <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full text-[10px] font-bold ${last && live ? "animate-pulse bg-green/30 text-leaf" : "bg-green text-deep"}`}>{last && live ? "•" : "✓"}</span>
      <Badge actor={b.actor} />
      <span className={last && live ? "text-ink" : "text-mist/80"}>{b.text}</span>
    </motion.li>
  );
}

function Rail({ cur, doneUpTo, onPick }: { cur: number; doneUpTo: number; onPick: (i: number) => void }) {
  return (
    <ol className="flex items-center" aria-label="Agent progress">
      {NAMES.map((n, i) => {
        const done = i <= doneUpTo, now = i === cur;
        return (
          <li key={n} className="flex flex-1 items-center last:flex-none">
            <button onClick={() => onPick(i)} title={`${AGENTS[i]?.name}: ${n}`} aria-label={`${AGENTS[i]?.name} (${n})${done ? ", done" : now ? ", now" : ""}`} aria-current={now ? "step" : undefined}
              className={`grid h-6 w-6 shrink-0 place-items-center !rounded-full !border-0 !p-0 text-[11px] font-bold ${done ? "bg-green text-deep" : now ? "animate-pulse bg-green/30 text-ink ring-1 ring-green" : "bg-ink/10 text-muted"}`}>{done ? "✓" : i + 1}</button>
            {i < NAMES.length - 1 && <span className={`mx-1 h-0.5 flex-1 rounded ${i < doneUpTo ? "bg-green" : "bg-ink/10"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

export default function LivePanel({ run, selected, onRun }: { run: AgentRun | null; selected: string; onRun: () => void }) {
  const running = run?.status === "running" || run?.status === "awaiting_approval";
  const steps = new Map((run?.steps ?? []).map((s) => [s.index, s]));
  const beats = run?.beats ?? [];
  const latestIdx = run?.steps.length ? Math.max(...run.steps.map((s) => s.index)) : -1;
  const doneUpTo = Math.max(-1, ...(run?.steps ?? []).filter((s) => s.status === "done").map((s) => s.index));
  const [open, setOpen] = useState<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const runId = run?.run_id;
  useEffect(() => setOpen(null), [runId]);
  useEffect(() => { scroller.current?.scrollTo({ top: 0, behavior: "smooth" }); }, [latestIdx]);

      const lastBeat = beats[beats.length - 1];
  const finished = run?.status === "finished" || run?.status === "failed" || run?.status === "cancelled";
  const status = !run ? "Starts by itself when a transformer goes into alarm."
    : run.status === "awaiting_approval" ? "Waiting for your decision. Nothing changes until you approve."
    : run.status === "failed" ? "Run failed, see the audit log" : run.status === "cancelled" ? "Run cancelled"
    : finished ? "Last run finished" : "Working…";
  const shownIdx = open ?? latestIdx;

  return (
    <section className="glass flex h-full flex-col p-4" aria-label="Network health agent">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base text-ink">Network health agent{run ? ` · ${run.dt_id}` : ""}</h2>
          <p className="text-xs text-muted">{status}</p>
        </div>
        <button onClick={onRun} disabled={running} className="rounded-lg border border-green/60 px-4 py-2 text-xs text-leaf transition hover:bg-green hover:text-deep active:scale-95 disabled:opacity-40">Run on {selected}</button>
      </div>

      <Rail cur={latestIdx} doneUpTo={doneUpTo} onPick={(i) => steps.has(i) && setOpen(i === latestIdx ? null : i)} />

      <ol className="mt-1 flex" aria-hidden="true">
        {AGENTS.map((a, i) => (
          <li key={a.name} className={`flex-auto whitespace-nowrap text-center text-[10px] leading-tight ${i === shownIdx && run ? "font-bold text-ink" : i <= doneUpTo ? "text-leaf" : "text-muted"}`}>{a.name}</li>
        ))}
      </ol>

      {/* screen readers hear every new line once */}
      <p className="sr-only" role="status" aria-live="polite">{lastBeat ? `${lastBeat.step}: ${lastBeat.text}` : ""}</p>

      <div ref={scroller} className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {!run && <><KpiStrip bento />{!run && <p className="rounded-2xl bg-ink/[.05] p-3 text-sm text-muted">When a transformer goes over its limit, this panel tells you, in plain words, what is happening at that second and who is doing it: the rules, the simulator, the AI, or you.</p>}</>}

        {run && (
          <div className="rounded-xl border border-green/40 bg-green/[.07] p-3">
            <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-muted">
              <span>{running ? "Right now" : "Last thing that happened"} · Step {shownIdx + 1} of 6</span>
              {open !== null && open !== latestIdx && <button onClick={() => setOpen(null)} className="!rounded !border-0 !p-0 !text-leaf !normal-case !tracking-normal underline">back to live</button>}
            </div>
            {agentAt(shownIdx) && (
              <div className="mt-1.5 flex items-start gap-2 rounded-lg bg-ink/[.06] px-2.5 py-1.5 text-[12.5px] text-mist">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-green text-[10px] font-bold text-deep">{shownIdx + 1}</span>
                <span><b className="text-ink">{agentAt(shownIdx)!.name} agent</b> {running && shownIdx === latestIdx ? "is" : "was"} {agentAt(shownIdx)!.step === "Orchestrate" && run?.status === "awaiting_approval" ? "waiting for you: " : "on duty: "}it {agentAt(shownIdx)!.job}.</span>
              </div>
            )}
            <motion.h3 key={shownIdx} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="mt-1 text-lg leading-tight text-ink">
              {steps.get(shownIdx)?.headline ?? FALLBACK[Math.max(shownIdx, 0)]}
            </motion.h3>
            {lastBeat && open === null && (
              <p className="mt-2 flex items-start gap-2 text-sm text-ink"><Badge actor={lastBeat.actor} /><span>{lastBeat.text}</span></p>
            )}
          </div>
        )}

        {run && (
          <ul aria-label={`What happened in ${NAMES[shownIdx] ?? "this step"}`}>
            {beats.filter((b, bi) => b.index === shownIdx && !(open === null && bi === beats.length - 1)).map((b, i, arr) => <BeatRow key={i} b={b} last={i === arr.length - 1} live={false} />)}
          </ul>
        )}

        {run && steps.get(shownIdx)?.status === "done" && <div className="rounded-xl bg-ink/[.04] p-3"><StepBody s={steps.get(shownIdx)!} /></div>}
        {run && shownIdx === 4 && !!run.actions.length && (
          <div className="space-y-2">{run.actions.map((a) => <ApprovalCard key={a.id} a={a} canDecide={run.status === "awaiting_approval"} />)}</div>
        )}
        {run && shownIdx === 5 && steps.get(5) && steps.get(5)!.extra?.outcome !== "no_change" && <BeforeAfter s={steps.get(5)!} dt={run.dt_id} />}

        {/* finished steps, collapsed: one line each, click to look back */}
        {run && doneUpTo >= 0 && (
          <div>
            <h4 className="mb-1 text-[10.5px] uppercase tracking-wider text-muted">Steps so far</h4>
            <AnimatePresence initial={false}>
              {NAMES.map((n, i) => {
                const s = steps.get(i);
                if (!s || s.status !== "done" || i === shownIdx) return null;
                return (
                  <motion.button key={n} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={() => setOpen(i === latestIdx ? null : i)}
                    className="mb-1 flex w-full items-start gap-2 !rounded-lg !border-ink/10 !px-2.5 !py-1.5 text-left !font-normal !normal-case !tracking-normal">
                    <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-green text-[10px] font-bold text-deep">✓</span>
                    <span className="min-w-0 text-[12.5px] text-mist"><b className="text-ink">{AGENTS[i]?.name}</b> · {s.headline ?? n}</span>
                  </motion.button>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>
    </section>
  );
}
