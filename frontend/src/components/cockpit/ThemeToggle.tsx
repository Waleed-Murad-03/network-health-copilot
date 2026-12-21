import { toggleTheme, useTheme } from "../../lib/theme";

/** Sun / moon switch. Starts dark, remembers the choice. */
export default function ThemeToggle() {
  const theme = useTheme();
  const light = theme === "light";
  return (
    <button onClick={toggleTheme} aria-pressed={light} aria-label={light ? "Switch to dark theme" : "Switch to light theme"} title={light ? "Dark theme" : "Light theme"}
      className="grid h-8 w-8 shrink-0 place-items-center !rounded-full !border !border-ink/15 !p-0 text-mist transition hover:bg-ink/10 active:scale-90">
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {light ? <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /> : <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>}
      </svg>
    </button>
  );
}
