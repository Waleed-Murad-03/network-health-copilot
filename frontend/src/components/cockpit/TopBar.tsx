import KpiStrip from "../KpiStrip";
import ThemeToggle from "./ThemeToggle";

function Pill({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span className="flex items-center gap-1.5 rounded-full border border-ink/10 px-2.5 py-0.5 text-[11px]">
      <span className={`h-2 w-2 rounded-full ${ok ? "bg-green" : "bg-warn"}`} />{label}
    </span>
  );
}

export interface TopBarProps {
  alarms: number; connected: boolean; ollama: boolean; activepieces: boolean; selected: string; mailCount: number;
  onOpen: (tab: "details" | "charts" | "audit" | "mailbox") => void;
}

export default function TopBar({ alarms, connected, ollama, activepieces, selected, mailCount, onOpen }: TopBarProps) {
  const btn = "shrink-0 whitespace-nowrap rounded-lg border border-ink/15 px-3 py-1.5 text-xs text-mist transition hover:bg-ink/10 active:scale-95";
  return (
    <header className="flex shrink-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          {/* Logo on a white badge = the brand book's full-colour variant; never recoloured or stretched */}
          <span className="grid place-items-center rounded-lg bg-white px-3 py-1.5">
            <img src="/esyasoft-logo.png" alt="Esyasoft" width={151} height={31} className="block h-[24px] w-[117px] max-w-none" />
          </span>
          <div className="border-l border-ink/15 pl-3">
            <h1 className="text-base leading-tight text-ink md:text-xl">Network Health Copilot</h1>
            <p className="hidden text-[11px] text-muted sm:block">Pune distribution network · synthetic data · {alarms ? <b className="text-bad">{alarms} in alarm</b> : "all transformers healthy"}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 lg:flex-wrap lg:overflow-visible">
          <button className={btn} onClick={() => onOpen("details")}>Details · {selected}</button>
          <button className={btn} onClick={() => onOpen("charts")}>Charts</button>
          <button className={btn} onClick={() => onOpen("audit")}>Audit log</button>
          <button className={btn} onClick={() => onOpen("mailbox")}>Crew mailbox{mailCount > 0 && <span className="ml-1.5 rounded-full bg-green px-1.5 text-[10px] text-deep">{mailCount}</span>}</button>
          <span className="mx-1 hidden h-5 w-px bg-ink/15 md:block" />
          <ThemeToggle />
          <Pill label="Simulator" ok={connected} />
          <Pill label="Ollama" ok={ollama} />
          <Pill label="Activepieces" ok={activepieces} />
        </div>
      </div>
      <KpiStrip compact />
    </header>
  );
}
