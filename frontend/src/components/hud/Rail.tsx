import { Icon, PANEL_LABEL, type PanelId } from "./icons";

const ORDER: PanelId[] = ["agent", "causes", "details", "charts", "audit", "mailbox"];

/** Left icon rail. Click an item to open its panel in the dock, click it again to close the dock. */
export default function Rail({ panel, onPick, mailCount, agentState, bar = false }: { bar?: boolean; panel: PanelId | null; onPick: (p: PanelId) => void; mailCount: number; agentState: "idle" | "running" | "approval" }) {
  return (
    <nav aria-label="Panels" className={bar ? "glass fixed inset-x-2 bottom-2 z-40 grid grid-cols-6 gap-0.5 !rounded-3xl p-1" : "glass fixed left-3 top-[80px] z-20 flex w-[68px] flex-col gap-1 !rounded-3xl p-1.5"}>
      {ORDER.map((id) => {
        const on = panel === id;
        return (
          <button key={id} onClick={() => onPick(id)} aria-current={on ? "page" : undefined} aria-label={PANEL_LABEL[id]}
            className={`relative flex min-h-[54px] min-w-0 flex-col items-center justify-center gap-0.5 !rounded-2xl !border-0 !px-0 !py-1.5 !font-medium !normal-case !tracking-normal transition active:scale-95 ${on ? "bg-ink/10 text-ink" : "text-muted hover:bg-ink/5 hover:text-ink"}`}>
            <span className={on ? "text-leaf" : ""}><Icon id={id} /></span>
            <span className="text-[10.5px] leading-none">{PANEL_LABEL[id]}</span>
            {id === "mailbox" && mailCount > 0 && <span className="absolute right-2 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-green px-1 text-[10px] font-bold text-deep">{mailCount}</span>}
            {id === "agent" && agentState !== "idle" && (
              <span aria-hidden="true" className={`absolute right-3 top-2 h-2 w-2 rounded-full ${agentState === "approval" ? "animate-ping bg-[#f59e0b]" : "animate-pulse bg-green"}`} />
            )}
          </button>
        );
      })}
    </nav>
  );
}
