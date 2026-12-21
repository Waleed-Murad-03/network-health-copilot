import KpiStrip from "../KpiStrip";
import ThemeToggle from "../cockpit/ThemeToggle";

function Tag({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span title={`${label}: ${ok ? "up" : "not running"}`} className="flex items-center gap-1.5 rounded-full bg-ink/5 px-2.5 py-1 text-[11px] text-mist">
      <span className={`h-2 w-2 rounded-full ${ok ? "bg-green" : "bg-[#f59e0b]"}`} /><span className="hidden 2xl:inline">{label}</span><span className="sr-only 2xl:hidden">{label}</span>
    </span>
  );
}

/** Floating pill at the top: brand, key figures, theme and service status. */
export default function HudTopBar({ alarms, connected, ollama, activepieces, phone = false }: { phone?: boolean; alarms: number; connected: boolean; ollama: boolean; activepieces: boolean }) {
  return (
    <header className="glass fixed left-3 right-3 top-3 z-30 flex h-14 items-center gap-3 !rounded-full pl-3 pr-4">
      {/* Logo on a white badge = the brand book's full-colour variant; never recoloured or stretched */}
      <span className="grid shrink-0 place-items-center rounded-full bg-white px-3 py-1.5 shadow-sm">
        <img src="/esyasoft-logo.png" alt="Esyasoft" width={151} height={31} className={`block max-w-none ${phone ? "h-[16px] w-[78px]" : "h-[22px] w-[107px]"}`} />
      </span>
      <div className="min-w-0 shrink-0 border-l border-ink/15 pl-3">
        <h1 className={`truncate leading-tight text-ink ${phone ? "text-[13px]" : "text-base"}`}>{phone ? "Network Health" : "Network Health Copilot"}</h1>
        <p className={`text-[11px] leading-tight text-muted ${phone ? "" : "hidden xl:block"}`}>Pune · synthetic data · {alarms ? <b className="text-bad">{alarms} in alarm</b> : "all transformers healthy"}</p>
      </div>
      <div className="hidden min-w-0 flex-1 overflow-hidden xl:block"><KpiStrip compact hud /></div><div className="flex-1 xl:hidden" />
      <ThemeToggle />
      <div className={`shrink-0 items-center gap-1.5 ${phone ? "hidden" : "flex"}`}><Tag label="Simulator" ok={connected} /><Tag label="Ollama" ok={ollama} /><Tag label="Activepieces" ok={activepieces} /></div>
    </header>
  );
}
