import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";

/** Short splash on first load: logo and a progress bar. Click or press any key to skip. */
export default function Boot() {
  const [show, setShow] = useState(() => !sessionStorage.getItem("nh-booted"));
  useEffect(() => {
    if (!show) return;
    const done = () => { sessionStorage.setItem("nh-booted", "1"); setShow(false); };
    const t = setTimeout(done, 1500);
    window.addEventListener("keydown", done);
    return () => { clearTimeout(t); window.removeEventListener("keydown", done); };
  }, [show]);
  return (
    <AnimatePresence>
      {show && (
        <motion.div key="boot" role="presentation" onClick={() => { sessionStorage.setItem("nh-booted", "1"); setShow(false); }}
          className="fixed inset-0 z-[100] grid cursor-pointer place-items-center bg-[var(--page-bg)]"
          initial={{ opacity: 1 }} exit={{ opacity: 0, scale: 1.04 }} transition={{ duration: 0.5, ease: [0.32, 0.72, 0, 1] }}>
          <div className="flex flex-col items-center gap-5">
            <motion.span initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 200, damping: 20 }} className="rounded-full bg-white px-6 py-3 shadow-lg">
              <img src="/esyasoft-logo.png" alt="Esyasoft" width={151} height={31} className="block h-[31px] w-[151px] max-w-none" />
            </motion.span>
            <div className="text-sm tracking-wide text-muted">Network Health Copilot</div>
            <div className="h-1 w-48 overflow-hidden rounded-full bg-ink/10"><motion.div className="h-full rounded-full bg-green" initial={{ width: "0%" }} animate={{ width: "100%" }} transition={{ duration: 1.3, ease: "easeInOut" }} /></div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
