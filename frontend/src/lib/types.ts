export type Status = "ok" | "warn" | "alarm";

export interface Tx {
  id: string; name: string; area: string; lat: number; lng: number;
  rating_kva: number; tap_pct: number;
  phase_kw: Record<"L1" | "L2" | "L3", number>;
  loading_pct: number; imbalance_pct: number;
  top_oil_c: number; top_oil_target_c: number; hot_spot_c: number; ageing_factor: number;
  end_voltage_v: Record<"L1" | "L2" | "L3", number>; min_voltage_v: number;
  outdoor_temp_c: number; hour: number; n_homes: number; n_chargers: number;
  status: Status;
  figures: Record<string, string>;
}

export interface AuditEntry {
  id: number; ts: string; actor: string; step: string | null; event: string; detail: string | null;
}

export interface LineageNode { id: string; kind: string; label: string; detail: string }
export interface Lineage {
  figure_id: string; label: string; value: number; unit: string;
  nodes: LineageNode[]; edges: [string, string][];
}

export interface AgentFigure { key: string; label: string; value: number; unit: string; figure_id: string; decimals: number }
export interface AgentBeat {
  run_id: number; dt_id: string; index: number; step: string; actor: string; text: string;
  spotlight?: { kind: string; ref?: string } | null;
}
export interface AgentStep {
  headline?: string;
  run_id: number; dt_id: string; index: number; step: string; status: "running" | "done";
  text?: string; source?: "llm" | "template" | "rules"; tools?: { name: string; args: Record<string, unknown> }[];
  figures?: AgentFigure[]; extra?: Record<string, any>;
}
export interface Predicted { label: string; unit: string; before: number; after: number; figure_id: string }
export interface AgentAction {
  id: number; dt_id: string; kind: string; status: "pending" | "approved" | "rejected" | "done" | "escalated" | "cancelled";
  title: string; why: string[]; impact: string; reversible: string; field_work: boolean; round: number;
  predicted: Record<string, Predicted>; confidence: { value: number; figure_id: string } | null; work_order: string | null; reject_reason: string | null;
}
export interface AgentRun {
  run_id: number; dt_id: string; status: "running" | "awaiting_approval" | "finished" | "failed" | "cancelled";
  trigger?: string; steps: AgentStep[]; actions: AgentAction[]; step_names: string[]; beats?: AgentBeat[];
}
