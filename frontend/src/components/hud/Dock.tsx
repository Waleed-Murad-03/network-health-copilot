import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** Right-hand panel that slides in over the stage. Esc or the close button hides it. */
export default function Dock({ open, title, subtitle, scrollable, onClose, children, width, sheet = false }: { sheet?: boolean; open: boolean; title: string; subtitle?: string; scrollable: boolean; onClose: () => void; children: ReactNode; width: number }) {
  const [scrolled, setScrolled] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLSelectElement)) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  useEffect(() => setScrolled(false), [title]);
  return (
    <AnimatePresence>
      {open && (
        <motion.aside key="dock" aria-label={title} style={sheet ? undefined : { width }}
          className={`glass dock-body fixed z-30 flex flex-col overflow-hidden !rounded-3xl ${sheet ? "inset-x-2 bottom-[88px] h-[56dvh]" : "bottom-[84px] right-3 top-[80px] z-20"}`}
          initial={sheet ? { y: 400, opacity: 0 } : { x: width + 40, opacity: 0 }} animate={{ x: 0, y: 0, opacity: 1 }} exit={sheet ? { y: 400, opacity: 0 } : { x: width + 40, opacity: 0 }} transition={{ type: "spring", stiffness: 260, damping: 30 }}>
          {sheet && <button onClick={onClose} aria-label="Close panel (drag handle)" className="mx-auto grid h-7 w-20 shrink-0 place-items-center !border-0 !p-0 !min-h-0"><span className="h-1.5 w-10 rounded-full bg-ink/25" /></button>}
          <div className={`flex items-center gap-3 px-5 pb-2 pt-4 transition-shadow ${scrolled ? "shadow-[0_1px_0_var(--glass-line)]" : ""}`}>
            <div className="min-w-0 flex-1">
              <h2 className={`truncate !normal-case leading-tight text-ink transition-all duration-300 ${scrolled ? "text-lg" : "text-[26px]"}`}>{title}</h2>
              {subtitle && <p className={`truncate text-xs text-muted transition-all duration-300 ${scrolled ? "max-h-0 opacity-0" : "max-h-5"}`}>{subtitle}</p>}
            </div>
            <button onClick={onClose} aria-label="Close panel" title="Close (Esc)" className="grid h-8 w-8 shrink-0 place-items-center !rounded-full !border-0 !p-0 text-mist transition hover:bg-ink/10 active:scale-90">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <div ref={body} onScroll={(e) => setScrolled((e.target as HTMLElement).scrollTop > 8)} className={`min-h-0 flex-1 ${scrollable ? "overflow-y-auto" : "overflow-hidden"}`}>{children}</div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
