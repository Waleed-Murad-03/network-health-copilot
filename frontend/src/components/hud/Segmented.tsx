import { motion } from "framer-motion";
import { useId } from "react";

/** iOS-style segmented control. The highlighted thumb slides to the chosen option. */
export default function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly T[]; onChange: (v: T) => void; label: string }) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className="relative flex rounded-full bg-ink/[.07] p-0.5">
      {options.map((o) => {
        const on = o === value;
        return (
          <button key={o} role="radio" aria-checked={on} onClick={() => onChange(o)}
            className={`relative z-10 flex-1 !rounded-full !border-0 !px-3 !py-1.5 text-[13px] transition-colors ${on ? "text-ink" : "text-muted hover:text-ink"}`}>
            {on && <motion.span layoutId={`thumb-${id}`} className="absolute inset-0 -z-10 rounded-full bg-[var(--glass-solid)] shadow-[0_1px_4px_rgba(0,0,0,.3)]" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
            {o}
          </button>
        );
      })}
    </div>
  );
}
