import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";

export interface Command { id: string; label: string; hint?: string; run: () => void }

/** Ctrl+K (or Cmd+K): type to jump anywhere. Arrow keys move, Enter runs, Esc closes. */
export default function CommandPalette({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: Command[] }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useMemo(() => { const t = q.trim().toLowerCase(); return t ? commands.filter((c) => (c.label + " " + (c.hint ?? "")).toLowerCase().includes(t)) : commands; }, [q, commands]);
  useEffect(() => { if (open) { setQ(""); setI(0); setTimeout(() => input.current?.focus(), 30); } }, [open]);
  useEffect(() => setI(0), [q]);
  const go = (c?: Command) => { if (c) { onClose(); c.run(); } };
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[90] grid place-items-start justify-center bg-black/30 pt-[14vh]" onMouseDown={onClose}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}
            initial={{ opacity: 0, y: -12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="glass w-[min(560px,92vw)] overflow-hidden !rounded-3xl !p-0">
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a command or a transformer, e.g. DT-08" aria-label="Search commands"
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setI((n) => Math.min(n + 1, list.length - 1)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setI((n) => Math.max(n - 1, 0)); }
                else if (e.key === "Enter") go(list[i]);
                else if (e.key === "Escape") onClose();
              }}
              className="w-full border-0 border-b border-ink/10 bg-transparent px-5 py-4 text-base text-ink outline-none placeholder:text-muted" />
            <ul className="max-h-[50vh] overflow-y-auto p-2">
              {list.length === 0 && <li className="px-3 py-4 text-sm text-muted">Nothing matches.</li>}
              {list.map((c, n) => (
                <li key={c.id}>
                  <button onMouseEnter={() => setI(n)} onClick={() => go(c)} className={`flex w-full items-center gap-3 !rounded-xl !border-0 px-3 py-2.5 text-left text-sm ${n === i ? "bg-ink/10 text-ink" : "text-mist"}`}>
                    <span className="flex-1 truncate">{c.label}</span>{c.hint && <span className="text-xs text-muted">{c.hint}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
