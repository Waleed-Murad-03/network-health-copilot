import { useEffect, useState } from "react";
import type { AgentBeat, AgentRun, AgentStep, AuditEntry, Tx } from "./types";

export function useLive() {
  const [tx, setTx] = useState<Tx[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [connected, setConnected] = useState(false);
  const [run, setRun] = useState<AgentRun | null>(null);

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
        if (m.type === "hello") { setAudit(m.audit); setRun(m.agent ?? null); }
        else if (m.type === "agent_run") setRun((r) => (r && r.run_id === m.run_id ? { ...r, status: m.status } : { ...m, steps: [], actions: [], beats: [] }));
        else if (m.type === "agent_actions") setRun((r) => (r && r.run_id === m.run_id ? { ...r, actions: m.actions } : r));
        else if (m.type === "agent_step") setRun((r) => {
          if (!r || r.run_id !== m.run_id) return r;
          const step = m as AgentStep;
          return { ...r, steps: [...r.steps.filter((s) => s.index !== step.index), step].sort((a, b) => a.index - b.index) };
        });
        else if (m.type === "agent_beat") setRun((r) => (r && r.run_id === m.run_id ? { ...r, beats: [...(r.beats ?? []), m as AgentBeat].slice(-300) } : r));
        else if (m.type === "state") setTx(m.transformers);
        else if (m.type === "audit") setAudit((a) => [...a.slice(-199), m.entry]);
      };
    };
    open();
    return () => { stopped = true; clearTimeout(timer); ws?.close(); };
  }, []);

  return { tx, audit, connected, run };
}
