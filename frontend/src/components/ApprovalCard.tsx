import { motion } from "framer-motion";
import { useState } from "react";
import type { AgentAction } from "../lib/types";
import { Fig } from "./Fig";

const BADGE: Record<string, string> = {
  pending: "text-warn border-warn/50", approved: "text-leaf border-green/50", done: "text-leaf border-green/50",
  rejected: "text-bad border-alert/50", escalated: "text-warn border-warn/50", cancelled: "text-muted border-ink/20",
};
const LABEL: Record<string, string> = { done: "approved and applied", escalated: "escalated to the duty engineer" };

export default function ApprovalCard({ a, canDecide }: { a: AgentAction; canDecide: boolean }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const send = async (path: "approve" | "reject") => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/actions/${a.id}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: reason.trim() || null }) });
      if (!r.ok) setErr((await r.json()).detail ?? "Could not send the decision");
    } finally { setBusy(false); }
  };

  const pred = Object.values(a.predicted ?? {});
  return (
    <motion.div layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
      className={`rounded-2xl p-4 ${a.status === "pending" ? "bg-warn/10 ring-1 ring-warn/40" : "bg-ink/[.05]"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          {a.round > 0 && <div className="mb-0.5 text-[10px] uppercase tracking-wider text-warn">Alternative after your rejection</div>}
          <h4 className="text-sm font-semibold text-ink">{a.title}</h4>
        </div>
        <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${BADGE[a.status]}`}>{LABEL[a.status] ?? a.status}</span>
      </div>

      <div className="mt-2 grid gap-3 md:grid-cols-[1.4fr_1fr]">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-muted">Why</div>
          <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-xs text-mist">{a.why.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
        <div className="space-y-2 text-xs text-mist">
          {!!pred.length && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-muted">Expected result (simulated, nothing changed yet)</div>
              <div className="mt-0.5 space-y-0.5">
                {pred.map((p) => (
                  <div key={p.figure_id}>{p.label}: <span className="text-muted">{p.before}{p.unit}</span> → <b className="text-leaf"><Fig id={p.figure_id} value={p.after} unit={p.unit} /></b></div>
                ))}
              </div>
            </div>
          )}
          <div><span className="text-[10px] uppercase tracking-wider text-muted">Reversible: </span>{a.reversible}</div>
          {a.confidence && <div><span className="text-[10px] uppercase tracking-wider text-muted">Confidence: </span><b className="text-ink"><Fig id={a.confidence.figure_id} value={a.confidence.value} unit="%" decimals={0} /></b></div>}
          {a.work_order && <div className="text-leaf">Work order {a.work_order} created</div>}
          {a.reject_reason && <div className="text-bad">Reason: {a.reject_reason}</div>}
        </div>
      </div>

      {a.status === "pending" && (
        <div className="mt-3">
          {rejecting ? (
            <div className="flex flex-wrap items-center gap-2">
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)"
                className="field min-w-[160px] flex-1" />
              <button disabled={busy || !canDecide} onClick={() => send("reject")} className="pill pill-red">Confirm reject</button>
              <button onClick={() => setRejecting(false)} className="pill pill-soft">Back</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button disabled={busy || !canDecide} onClick={() => send("approve")} className="pill pill-green !px-6">Approve</button>
              <button disabled={busy || !canDecide} onClick={() => setRejecting(true)} className="pill pill-red-soft !px-6">Reject</button>
              {!canDecide && <span className="text-[11px] text-muted">Waiting for the agent to be ready…</span>}
            </div>
          )}
          {err && <p className="mt-1 text-xs text-bad">{err}</p>}
        </div>
      )}
    </motion.div>
  );
}
