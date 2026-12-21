import { useEffect } from "react";

export interface MenuItem { label: string; run: () => void }

/** Right-click menu on a tower. Closes on any click, Esc or scroll. */
export default function ContextMenu({ at, title, items, onClose }: { at: { x: number; y: number } | null; title: string; items: MenuItem[]; onClose: () => void }) {
  useEffect(() => {
    if (!at) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k); window.addEventListener("pointerdown", onClose, { once: true });
    return () => { window.removeEventListener("keydown", k); window.removeEventListener("pointerdown", onClose); };
  }, [at, onClose]);
  if (!at) return null;
  const x = Math.min(at.x, window.innerWidth - 220), y = Math.min(at.y, window.innerHeight - 40 - items.length * 40);
  return (
    <div role="menu" aria-label={title} style={{ left: x, top: y }} onPointerDown={(e) => e.stopPropagation()}
      className="glass fixed z-[80] w-52 animate-[flyIn_.25s_var(--spring)_both] !rounded-2xl p-1.5">
      <div className="px-3 pb-1 pt-1.5 text-[11px] font-semibold text-muted">{title}</div>
      {items.map((m) => (
        <button key={m.label} role="menuitem" onClick={() => { onClose(); m.run(); }} className="block w-full !rounded-lg !border-0 px-3 py-2 text-left text-sm font-medium text-ink hover:bg-ink/10">{m.label}</button>
      ))}
    </div>
  );
}
