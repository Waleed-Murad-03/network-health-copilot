import type { AgentRun, AuditEntry } from "../../lib/types";
import { Badge } from "../LivePanel";

/** One line at the bottom: the newest thing the agent said, or the newest audit entry. */
export default function Ticker({ run, audit }: { run: AgentRun | null; audit: AuditEntry[] }) {
  const beat = run?.beats?.[run.beats.length - 1];
  const last = audit[audit.length - 1];
  return (
    <div role="status" aria-label="Latest activity" className="glass flex h-[60px] w-[340px] shrink-0 items-center gap-2 overflow-hidden !rounded-full px-4 text-xs">
      {beat ? (<><Badge actor={beat.actor} /><span key={beat.text} className="min-w-0 animate-[tickIn_.5s_ease-out] truncate text-mist" title={beat.text}>{beat.text}</span></>)
        : last ? (<><span className="font-mono text-[11px] text-muted">{last.ts.slice(11, 16)}</span><span className="truncate text-mist" title={last.detail ?? last.event}>{last.actor}: {last.event}</span></>)
        : <span className="text-muted">Waiting for activity…</span>}
    </div>
  );
}
