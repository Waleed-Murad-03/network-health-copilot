import { motion } from "framer-motion";
import { useState } from "react";
import type { AgentAction } from "../lib/types";
import { Fig } from "./Fig";

const BADGE: Record<string, string> = {
  pending: "text-warn border-warn/50", approved: "text-green border-green/50", done: "text-green border-green/50",
  rejected: "text-alert border-alert/50", escalated: "text-warn border-warn/50", cancelled: "text-mist/50 border-white/20",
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
      className={`rounded-xl border p-4 ${a.status === "pending" ? "border-warn/40 bg-warn/5" : "border-white/10 bg-white/[.03]"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          {a.round > 0 && <div className="mb-0.5 text-[10px] uppercase tracking-wider text-warn">Alternative after your rejection</div>}
          <h4 className="text-sm font-semibold text-white">{a.title}</h4>
        </div>
        <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${BADGE[a.status]}`}>{LABEL[a.status] ?? a.status}</span>
      </div>

      <div className="mt-2 grid gap-3 md:grid-cols-[1.4fr_1fr]">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-mist/50">Why</div>
          <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-xs text-mist">{a.why.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
        <div className="space-y-2 text-xs text-mist">
          {!!pred.length && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-mist/50">Expected result (simulated, nothing changed yet)</div>
              <div className="mt-0.5 space-y-0.5">
                {pred.map((p) => (
                  <div key={p.figure_id}>{p.label}: <span className="text-mist/70">{p.before}{p.unit}</span> → <b className="text-green"><Fig id={p.figure_id} value={p.after} unit={p.unit} /></b></div>
                ))}
              </div>
            </div>
          )}
          <div><span className="text-[10px] uppercase tracking-wider text-mist/50">Reversible: </span>{a.reversible}</div>
          {a.confidence && <div><span className="text-[10px] uppercase tracking-wider text-mist/50">Confidence: </span><b className="text-white"><Fig id={a.confidence.figure_id} value={a.confidence.value} unit="%" decimals={0} /></b></div>}
          {a.work_order && <div className="text-green">Work order {a.work_order} created</div>}
          {a.reject_reason && <div className="text-alert">Reason: {a.reject_reason}</div>}
        </div>
      </div>

      {a.status === "pending" && (
        <div className="mt-3">
          {rejecting ? (
            <div className="flex flex-wrap items-center gap-2">
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)"
                className="min-w-[200px] flex-1 rounded-lg border border-white/15 bg-deep/70 px-3 py-2 text-xs text-white outline-none focus:border-alert" />
              <button disabled={busy || !canDecide} onClick={() => send("reject")} className="rounded-lg bg-alert px-4 py-2 text-xs text-white transition hover:brightness-110 active:scale-95 disabled:opacity-40">Confirm reject</button>
              <button onClick={() => setRejecting(false)} className="rounded-lg border border-white/15 px-3 py-2 text-xs text-mist">Back</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button disabled={busy || !canDecide} onClick={() => send("approve")} className="rounded-lg bg-green px-5 py-2 text-xs text-deep transition hover:brightness-110 active:scale-95 disabled:opacity-40">Approve</button>
              <button disabled={busy || !canDecide} onClick={() => setRejecting(true)} className="rounded-lg border border-alert/60 px-5 py-2 text-xs text-alert transition hover:bg-alert/10 active:scale-95 disabled:opacity-40">Reject</button>
              {!canDecide && <span className="text-[11px] text-mist/50">Waiting for the agent to be ready…</span>}
            </div>
          )}
          {err && <p className="mt-1 text-xs text-alert">{err}</p>}
        </div>
      )}
    </motion.div>
  );
}
