/** The six named agents (one per step). Names and jobs are labels only; every number still comes from the simulator. */
export interface AgentInfo { name: string; step: string; job: string }
export const AGENTS: AgentInfo[] = [
  { name: "Sentinel", step: "Detect", job: "watches the live readings against the safe limits" },
  { name: "Analyst", step: "Analyse", job: "measures the load, heat and voltage in detail" },
  { name: "Diagnostician", step: "Diagnose", job: "works out the most likely cause, with evidence" },
  { name: "Planner", step: "Recommend", job: "proposes fixes and tests each one in a simulation" },
  { name: "Coordinator", step: "Orchestrate", job: "asks you to decide, then sends approved work to the crew" },
  { name: "Learner", step: "Restore & learn", job: "checks the network is back to normal and saves a lesson" },
];
export const agentAt = (i: number): AgentInfo | undefined => AGENTS[i];
