import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import type { AuditEntry } from "../../lib/types";

interface Toast { id: number; text: string; tone: "ok" | "warn" | "bad" | "info" }
const TONE = { ok: "bg-green", warn: "bg-[#f59e0b]", bad: "bg-[#ef4444]", info: "bg-[#60a5fa]" };

/** Small banners for the moments that matter. Built only from audit entries (no new numbers). */
export default function Toasts({ audit, cx }: { audit: AuditEntry[]; cx: number }) {
  const [list, setList] = useState<Toast[]>([]);
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!audit.length) return;
    if (last.current === null) { last.current = audit[audit.length - 1].id; return; }   // skip history on first load
    const fresh = audit.filter((a) => a.id > (last.current as number));
    if (!fresh.length) return;
    last.current = fresh[fresh.length - 1].id;
    const add: Toast[] = [];
    for (const a of fresh) {
      const d = a.detail ?? "";
      if (a.event === "status_change") {
        const m = d.match(/^(DT-\d+) (\w+) -> (\w+)/);
        if (m && m[3] === "alarm") add.push({ id: a.id, text: `${m[1]} went into alarm`, tone: "bad" });
        else if (m && m[3] === "ok" && m[2] !== "ok") add.push({ id: a.id, text: `${m[1]} is back to healthy`, tone: "ok" });
      } else if (a.event === "action_approved") add.push({ id: a.id, text: "You approved an action", tone: "ok" });
      else if (a.event === "action_rejected") add.push({ id: a.id, text: "You rejected an action. The agent will look for another way", tone: "warn" });
      else if (a.event === "scenario_reset") add.push({ id: a.id, text: "Back to the healthy baseline", tone: "info" });
      else if (a.event === "notification_mailbox" || a.event === "notification_sent") add.push({ id: a.id, text: "Work order sent to the crew", tone: "info" });
    }
    if (!add.length) return;
    setList((l) => [...l, ...add].slice(-4));
    add.forEach((t) => setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), 4500));
  }, [audit]);
  return (
    <div aria-live="polite" style={{ left: cx }} className="pointer-events-none fixed top-[130px] z-40 flex -translate-x-1/2 flex-col items-center gap-2">
      <AnimatePresence>
        {list.map((t) => (
          <motion.div key={t.id} layout initial={{ opacity: 0, y: -14, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            className="glass pointer-events-auto flex items-center gap-2.5 !rounded-full px-4 py-2 text-sm text-ink">
            <span className={`h-2.5 w-2.5 rounded-full ${TONE[t.tone]}`} />{t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
