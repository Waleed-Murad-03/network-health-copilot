import type { ReactNode } from "react";

export type PanelId = "agent" | "causes" | "details" | "charts" | "audit" | "mailbox";

const P: Record<PanelId, ReactNode> = {
  agent: <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z" />,
  causes: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  details: <path d="M13 3L5 14h6l-1 7 8-11h-6z" />,
  charts: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  audit: <path d="M5 6h14M5 12h14M5 18h9" />,
  mailbox: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 7 9-7" /></>,
};

export function Icon({ id, size = 20 }: { id: PanelId; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[id]}</svg>;
}

export const PANEL_LABEL: Record<PanelId, string> = { agent: "Agent", causes: "Causes", details: "Details", charts: "Charts", audit: "Audit", mailbox: "Mailbox" };
