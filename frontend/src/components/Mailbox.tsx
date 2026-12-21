import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";

interface Msg { id: number; ts: string; to_crew: string; subject: string; body: string; work_order_id: string; delivered_via: "activepieces" | "mailbox" }

export default function Mailbox() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => fetch("/api/mailbox").then((r) => r.json()).then((d: Msg[]) => {
      if (!live) return;
      setMsgs((old) => { if (d.length > old.length && d[0]) setOpen(d[0].id); return d; });
    }).catch(() => {});
    load();
    const t = setInterval(load, 2000);
    return () => { live = false; clearInterval(t); };
  }, []);
  return (
    <section className="glass flex min-h-0 flex-col p-4">
      <div className="dock-hide mb-2 flex items-baseline justify-between">
        <h2 className="text-sm text-ink">Crew mailbox</h2>
        <span className="text-[11px] text-muted">Work orders sent after you approve</span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {!msgs.length && <p className="text-xs text-muted">Nothing sent yet. Approving a field-work action sends a work order to the crew.</p>}
        <AnimatePresence initial={false}>
          {msgs.map((m) => (
            <motion.div key={m.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="overflow-hidden rounded-2xl bg-ink/[.05]">
              <button onClick={() => setOpen(open === m.id ? null : m.id)} aria-expanded={open === m.id} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs">
                <span className="shrink-0 text-muted">{m.ts.slice(11, 19)}</span>
                <span className="min-w-0 flex-1 truncate normal-case text-ink">{m.subject}</span>
                <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${m.delivered_via === "activepieces" ? "border-green/50 text-leaf" : "border-ink/25 text-mist"}`}>
                  {m.delivered_via === "activepieces" ? "via Activepieces" : "on-screen only"}
                </span>
              </button>
              {open === m.id && (
                <div className="border-t border-ink/10 px-3 py-3 text-xs text-mist">
                  <div className="mb-1 text-muted">To: {m.to_crew}</div>
                  <pre className="whitespace-pre-wrap font-[inherit] leading-relaxed">{m.body}</pre>
                </div>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </section>
  );
}
