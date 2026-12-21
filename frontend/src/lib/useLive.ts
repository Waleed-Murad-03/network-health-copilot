import { useEffect, useState } from "react";
import type { AuditEntry, Tx } from "./types";

export function useLive() {
  const [tx, setTx] = useState<Tx[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let ws: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const open = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/ws`);
      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        if (!stopped) timer = setTimeout(open, 1500);
      };
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === "hello") setAudit(m.audit);
        else if (m.type === "state") setTx(m.transformers);
        else if (m.type === "audit") setAudit((a) => [...a.slice(-199), m.entry]);
      };
    };
    open();
    return () => { stopped = true; clearTimeout(timer); ws?.close(); };
  }, []);

  return { tx, audit, connected };
}
