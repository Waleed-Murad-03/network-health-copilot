import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, type ReactNode } from "react";

export interface DrawerTab { id: string; label: string; badge?: number; content: ReactNode }

/** Side drawer with tabs. Opens over the cockpit, closes with Esc, the backdrop or the close button. */
export default function Drawer({ open, tab, tabs, onTab, onClose }: { open: boolean; tab: string; tabs: DrawerTab[]; onTab: (id: string) => void; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  const cur = tabs.find((t) => t.id === tab) ?? tabs[0];
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="backdrop" className="fixed inset-0 z-40 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside key="drawer" role="dialog" aria-modal="true" aria-label={cur.label}
            className="glass fixed bottom-3 right-3 top-3 z-50 flex w-[min(620px,calc(100vw-24px))] flex-col !bg-[rgba(24,28,52,.96)] shadow-2xl"
            initial={{ x: 80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 80, opacity: 0 }} transition={{ type: "spring", stiffness: 320, damping: 32 }}>
            <div className="flex items-center gap-1 border-b border-white/10 p-2" role="tablist">
              {tabs.map((t) => (
                <button key={t.id} role="tab" aria-selected={t.id === cur.id} onClick={() => onTab(t.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs ${t.id === cur.id ? "bg-green text-deep" : "text-mist hover:bg-white/10"}`}>
                  {t.label}{!!t.badge && <span className="ml-1.5 rounded-full bg-white/20 px-1.5 text-[10px]">{t.badge}</span>}
                </button>
              ))}
              <button ref={closeRef} onClick={onClose} aria-label="Close panel" className="ml-auto rounded-lg border border-white/15 px-3 py-1.5 text-xs text-mist hover:bg-white/10">Close</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{cur.content}</div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
