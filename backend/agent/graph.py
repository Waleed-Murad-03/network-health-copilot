"""The Network Health agent as a LangGraph graph: Detect -> Analyse -> Diagnose (more steps in later builds).

Division of labour (the key rule of this project):
  * numbers  : tools read them from the simulator (see tools.py)
  * judgement: rules rank the candidate causes; the LLM explains and picks among them
  * wording  : the LLM writes the sentences, then agent/validate.py checks every number in them
"""
import asyncio
import hashlib
import json
import operator
import time
from typing import Annotated, Awaitable, Callable, TypedDict

from langgraph.graph import END, StateGraph
from langgraph.types import interrupt

import config
import db
from agent import planner as P
from agent import tools as T
from agent.llm import OllamaClient
from agent.validate import contradicts, invented_numbers
from lineage import LineageStore
from sim import model as m
from sim.engine import Simulator

STEPS = ["Detect", "Analyse", "Diagnose", "Recommend", "Orchestrate", "Restore & learn"]

SYSTEM = ("You are the Network Health agent for a power distribution utility, talking to a control-room engineer. "
          "Read field names literally: headroom_before_alarm_c is the room LEFT before the alarm, not an excess; a limit is breached only when the value is above it. "
          "Use ONLY numbers that appear in the JSON facts. Never calculate or invent a number. "
          "Plain language, no markdown, no bullet points, no step numbers.")

HEADLINES = [
    "Detect: checking the live readings against the safe limits.",
    "Analyse: working out why a limit is breached.",
    "Diagnose: scoring the possible causes with simple rules.",
    "Recommend: testing fixes on a copy of the city before anything changes.",
    "Orchestrate: waiting for a person to approve or reject.",
    "Restore & learn: checking the result and saving a lesson.",
]

CAUSES = {
    "ev_phase_bunching": "Evening EV charging bunched on one phase",
    "tap_not_adjusted": "Transformer tap never adjusted after the load grew",
    "high_ambient_heat": "High outdoor temperature",
    "general_overload": "Overall load growth beyond the transformer rating",
}


# Sentence-case versions for use mid-sentence (keeps "EV" capitalised)
CAUSE_LC = {k: (v if v.startswith("EV") else v[0].lower() + v[1:]) for k, v in CAUSES.items()}


class S(TypedDict):
    run_id: int
    dt_id: str
    steps: Annotated[list, operator.add]
    facts: dict
    incident_id: int
    round: int


def _flat(results: list[dict]) -> dict:
    out: dict = {}
    for r in results:
        out.update(r["data"])
    return out


def rank_causes(f: dict) -> list[dict]:
    """Deterministic rules. Each returns a score 0..1 from the evidence; the LLM only chooses among these."""
    cands = []
    evening = 18 <= f.get("hour", 0) <= 22
    thermal = f.get("loading_pct", 0) > m.LOADING_LIMIT_PCT or f.get("top_oil_c", 0) > m.TOP_OIL_ALARM_C
    volt = f.get("min_voltage_v", 999) < m.VOLTAGE_FLOOR_V
    imb = f.get("imbalance_pct", 0)
    s = 0.35 * (imb >= 25) + 0.30 * (f.get("busiest_phase_charger_share_pct", 0) >= 50) + 0.15 * evening + 0.13 * thermal
    if s > 0.3:
        cands.append({"id": "ev_phase_bunching", "score": round(s, 2)})
    s = 0.40 * volt + 0.20 * (f.get("tap_pct", 0) <= 0) + 0.25 * (f.get("new_homes", 0) >= 5) + 0.05 * (f.get("loading_pct", 0) < 85)
    if s > 0.3:
        cands.append({"id": "tap_not_adjusted", "score": round(s, 2)})
    s = 0.50 * (f.get("outdoor_temp_c", 0) >= 36) + 0.30 * thermal + 0.15 * (imb < 25)
    if s > 0.3:
        cands.append({"id": "high_ambient_heat", "score": round(s, 2)})
    s = 0.60 * (f.get("loading_pct", 0) > m.LOADING_LIMIT_PCT and imb < 25 and f.get("outdoor_temp_c", 0) < 36)
    if s > 0.3:
        cands.append({"id": "general_overload", "score": round(s, 2)})
    return sorted(cands, key=lambda c: -c["score"])


class NetworkAgent:
    def __init__(self, sim: Simulator, store: LineageStore, llm: OllamaClient,
                 emit: Callable[[dict], Awaitable[None]], audit: Callable[..., Awaitable[dict]],
                 on_actions: Callable[[], Awaitable[None]] | None = None,
                 mark: Callable[[str, str], None] | None = None,
                 notify: Callable[[dict, str], Awaitable[str]] | None = None):
        self.sim, self.store, self.llm, self.emit, self.audit = sim, store, llm, emit, audit
        self.on_actions = on_actions or (lambda: asyncio.sleep(0))
        self.mark = mark or (lambda dt, label: None)
        self.notify = notify

    # ---------- live narration ----------
    async def beat(self, state: S, idx: int, actor: str, text: str, spotlight: dict | None = None) -> None:
        """Tell the screen, in one plain sentence, what is happening right now and who is doing it."""
        await self.emit({"type": "agent_beat", "run_id": state["run_id"], "dt_id": state["dt_id"], "index": idx, "step": STEPS[idx],
                         "actor": actor, "text": text, "spotlight": spotlight})

    # ---------- LLM with guard rail ----------
    async def narrate(self, step: str, task: str, facts: dict, template: str, breached: set | None = None, bt=None) -> tuple[str, str]:
        """Return (text, source). source = 'llm' if the model's wording passed the number check, else 'template'."""
        say = bt or (lambda actor, text: asyncio.sleep(0))
        if not await self.llm.available():
            await self.audit("llm", "llm_skipped", step, "Ollama not reachable; using template wording")
            await say("system", "The AI (Ollama) is not running, so the safe pre-written sentence is used.")
            return template, "template"
        prompt = f"Facts (JSON):\n{json.dumps(facts, default=str)}\n\nTask: {task}"
        digest = hashlib.sha1(prompt.encode()).hexdigest()[:8]
        for attempt in (1, 2):
            t0 = time.monotonic()
            await say("ai", f"The AI ({self.llm.model}) is writing the explanation. This can take up to about 30 seconds.")
            try:
                text = await self.llm.chat(SYSTEM, prompt)
            except Exception as e:
                await self.audit("llm", "llm_error", step, f"{self.llm.model}: {e!r}; using template")
                await say("system", "The AI call failed, so the safe pre-written sentence is used.")
                return template, "template"
            ms = int((time.monotonic() - t0) * 1000)
            bad = invented_numbers(text, facts)
            wrong = contradicts(text, breached) if breached is not None and not bad else None
            if wrong:
                await self.audit("llm", "llm_rejected", step, f"{self.llm.model}, prompt {digest}, {ms} ms, wording contradicts the measurements: \"{wrong[:90]}\"")
                await say("guard", "Checked the AI sentence: its meaning contradicted the measurements, so it was rejected." + (" Asking once more." if attempt == 1 else ""))
                continue
            if text and not bad:
                await self.audit("llm", "llm_call", step, f"{self.llm.model}, prompt {digest}, {ms} ms, numbers verified")
                await say("guard", "Checked the AI sentence: every number in it exists in the tool results, and the meaning matches.")
                return text, "llm"
            await self.audit("llm", "llm_rejected", step, f"{self.llm.model}, prompt {digest}, {ms} ms, numbers not in tool results: {bad or 'empty reply'}")
            await say("guard", "Checked the AI sentence: it used a number that is not in the data, so it was rejected." + (" Asking once more." if attempt == 1 else ""))
            prompt += f"\n\nYour last answer used numbers that are not in the facts ({', '.join(bad)}). Rewrite using only numbers from the facts."
        await say("system", "Using the safe pre-written sentence instead.")
        return template, "template"

    # ---------- shared step plumbing ----------
    async def run_step(self, state: S, idx: int, work) -> dict:
        name = STEPS[idx]
        await self.emit({"type": "agent_step", "run_id": state["run_id"], "dt_id": state["dt_id"], "index": idx, "step": name, "status": "running",
                         "headline": HEADLINES[idx]})
        await self.audit("agent", "step_started", name, f"{state['dt_id']}")
        ctx = T.Ctx(self.sim, self.store, name)
        out = await work(ctx, state)    # {results, facts, task, template, extra, figures?}
        for c in ctx.calls:
            await self.audit("agent", "tool_call", name, f"{c['name']}({json.dumps(c['args'])})")
        for b in ctx.beats:             # what the tools and rules found, one plain line at a time
            await self.beat(state, idx, b["actor"], b["text"], b["spotlight"])
            await asyncio.sleep(config.BEAT_PAUSE)

        async def bt(actor, text):
            await self.beat(state, idx, actor, text, {"dt_id": state["dt_id"], "kind": "tower"})
        if out.get("task"):
            text, source = await self.narrate(name, out["task"], out["narrate_facts"], out["template"], out.get("breached"), bt)
        else:
            text, source = out["template"], out.get("source_override", "rules")
        figs, seen = [], set()
        for r in out["results"]:
            for f in r["figures"]:
                if f["figure_id"] not in seen:
                    seen.add(f["figure_id"]); figs.append(f)
        for f in out.get("extra_figures", []):
            if f["figure_id"] not in seen:
                seen.add(f["figure_id"]); figs.append(f)
        rec = {"run_id": state["run_id"], "dt_id": state["dt_id"], "index": idx, "step": name, "status": "done", "text": text,
               "source": source, "tools": ctx.calls, "figures": figs, "extra": out.get("extra", {}), "headline": HEADLINES[idx]}
        await self.audit("agent", "step_done", name, text)
        await self.emit({"type": "agent_step", **rec})
        await asyncio.sleep(config.AGENT_STEP_PAUSE)
        return {"steps": [rec], "facts": {**state["facts"], **out["facts"]}}

    # ---------- the three steps ----------
    async def detect(self, state: S) -> dict:
        dt = state["dt_id"]

        async def work(ctx, st):
            r = [T.get_transformer_state(ctx, dt), T.get_weather(ctx, dt)]
            f = _flat(r)
            br = []
            if f["loading_pct"] > m.LOADING_LIMIT_PCT:
                br.append(("loading", f"loading is {f['loading_pct']}% against the {m.LOADING_LIMIT_PCT:g}% limit"))
            if f["top_oil_c"] > m.TOP_OIL_ALARM_C:
                br.append(("top_oil", f"top-oil temperature is {f['top_oil_c']} °C against the {m.TOP_OIL_ALARM_C:g} °C alarm"))
            if f["min_voltage_v"] < m.VOLTAGE_FLOOR_V:
                br.append(("voltage", f"the lowest end-of-feeder voltage is {f['min_voltage_v']} V against the {m.VOLTAGE_FLOOR_V:g} V floor"))
            tower = {"dt_id": dt, "kind": "tower"}
            ctx.say("simulator", f"Read the live readings of {f['name']} ({dt}): loading {f['loading_pct']}%, top-oil {f['top_oil_c']} °C, "
                                 f"lowest end-of-feeder voltage {f['min_voltage_v']} V, outdoor {f['outdoor_temp_c']} °C.", tower)
            for _k, why in br:
                ctx.say("rules", f"The rules noticed that {why}.", tower)
            if not br:
                ctx.say("rules", "The rules checked every limit: all readings are inside their limits.", tower)
            body = "; ".join(b[1] for b in br) if br else "all readings are inside their limits"
            tpl = f"{f['name']} ({dt}) needs attention: {body}. Outdoor temperature is {f['outdoor_temp_c']} °C."
            sb = self.sim.state(dt, settled=True)
            nf = {**f, "breaches": [b[1] for b in br]}
            if f["min_voltage_v"] < m.VOLTAGE_FLOOR_V:
                nf["voltage_shortfall_v"] = round(m.VOLTAGE_FLOOR_V - f["min_voltage_v"], 1)
            before = {"loading_pct": sb["loading_pct"], "top_oil_c": sb["top_oil_target_c"], "imbalance_pct": sb["imbalance_pct"], "min_voltage_v": sb["min_voltage_v"]}
            return {"results": r, "facts": {**f, "before_settled": before, "breaches_list": [b[0] for b in br]}, "narrate_facts": nf, "breached": {b[0] for b in br},
                    "task": "Write two plain sentences: which transformer has a problem, which limits are breached and by how much. Only the items listed in 'breaches' are breached.",
                    "template": tpl, "extra": {"breaches": [b[0] for b in br]}}
        return await self.run_step(state, 0, work)

    async def analyse(self, state: S) -> dict:
        dt = state["dt_id"]

        async def work(ctx, st):
            f0 = st["facts"]
            r = [T.get_phase_breakdown(ctx, dt), T.get_thermal_state(ctx, dt), T.get_voltage_profile(ctx, dt)]
            f = {**f0, **_flat(r)}
            parts = []
            if f0["loading_pct"] > m.LOADING_LIMIT_PCT or f0["top_oil_c"] > m.TOP_OIL_ALARM_C or f0["min_voltage_v"] >= m.VOLTAGE_FLOOR_V:
                parts.append(f"Phase imbalance is {f['imbalance_pct']}%: {f['busiest_phase']} carries {f['busiest_phase_share_pct']}% of the load "
                             f"and holds {f['busiest_phase_charger_share_pct']}% of the EV chargers. Hot-spot is {f['hot_spot_c']} °C, insulation ageing is "
                             f"{f['ageing_factor']} times normal, and " + (f"there is still {f['headroom_before_alarm_c']} °C of headroom before the {f['alarm_c']:g} °C alarm." if f["headroom_before_alarm_c"] >= 0 else f"top-oil is heading {-f['headroom_before_alarm_c']:.1f} °C above the {f['alarm_c']:g} °C alarm."))
            if f0["min_voltage_v"] < m.VOLTAGE_FLOOR_V:
                parts.append(f"The lowest end-of-feeder voltage is {f['min_voltage_v']} V, {f['shortfall_v']} V under the {f['floor_v']:g} V floor. "
                             f"Loading is only {f['loading_pct']}%, the tap is at {f['tap_pct']}% and {f['new_homes']} new houses sit on a {f['feeder_km']} km feeder.")
            ctx.say("tool", "Read the load on each of the three phases, the thermal model and the voltage along the feeder.", {"dt_id": dt, "kind": "tower"})
            if f0["min_voltage_v"] >= m.VOLTAGE_FLOOR_V:
                ctx.say("rules", f"{f['busiest_phase']} carries {f['busiest_phase_share_pct']}% of the load and holds {f['busiest_phase_charger_share_pct']}% of the EV chargers; "
                                 f"phase imbalance is {f['imbalance_pct']}%.", {"dt_id": dt, "kind": "phase", "ref": f["busiest_phase"]})
            else:
                ctx.say("rules", f"{f['new_homes']} new houses sit on a {f['feeder_km']} km feeder, the tap is at {f['tap_pct']}% and loading is only {f['loading_pct']}%.",
                        {"dt_id": dt, "kind": "homes"})
            br = set(f0.get("breaches_list", []))
            nfa = {k: v for k, v in f.items() if k != "name"}
            nfa["breached_limits"] = sorted(br)
            nfa["limits_within_range"] = sorted({"loading", "top_oil", "voltage"} - br)
            return {"results": r, "facts": f, "narrate_facts": nfa, "breached": br,
                    "task": "Write two or three plain sentences explaining what the measurements show about WHY the limit is breached (not what to do). "
                            "Only the limits in breached_limits are breached; the ones in limits_within_range are fine and must not be called a problem. Never say a breached limit is fine.",
                    "template": " ".join(parts), "extra": {}}
        return await self.run_step(state, 1, work)

    async def diagnose(self, state: S) -> dict:
        dt = state["dt_id"]

        async def work(ctx, st):
            f = st["facts"]
            cands = rank_causes(f)
            if not cands:
                cands = [{"id": "general_overload", "score": 0.3}]
            top = cands[0]
            ids = [c["id"] for c in cands]
            await self.beat(st, 2, "rules", f"Scored {len(cands)} possible cause{'s' if len(cands) != 1 else ''} with simple rules. Top candidate: {CAUSES[top['id']]} at {round(top['score'] * 100)}%.",
                            {"dt_id": dt, "kind": "cause", "ref": top["id"]})
            tpl = {
                "ev_phase_bunching": f"Most chargers sit on {f.get('busiest_phase')}: {f.get('busiest_phase_charger_share_pct')}% of them, so that phase carries {f.get('busiest_phase_share_pct')}% of the load and the imbalance is {f.get('imbalance_pct')}%. It is {f.get('hour')}:00, inside the evening charging peak.",
                "tap_not_adjusted": f"{f.get('new_homes')} new houses were connected on a {f.get('feeder_km')} km feeder while the tap stayed at {f.get('tap_pct')}%, so the far end sits {f.get('shortfall_v')} V under the floor.",
                "high_ambient_heat": f"It is {f.get('outdoor_temp_c')} °C outside, so the transformer starts hotter: top-oil is {f.get('top_oil_c')} °C against the {f.get('alarm_c')} °C alarm.",
                "general_overload": f"Loading is {f.get('loading_pct')}% of the rating with balanced phases (imbalance {f.get('imbalance_pct')}%), so total demand is above what the transformer can carry.",
            }
            chosen, why, source = top["id"], tpl[top["id"]], "rules"
            if not await self.llm.available():
                await self.beat(st, 2, "system", "The AI (Ollama) is not running, so the rules' top candidate is used.")
            if await self.llm.available():
                await self.beat(st, 2, "ai", f"The AI ({self.llm.model}) is choosing among the ranked causes and explaining why. This can take up to about 30 seconds.")
                prompt = ("Candidate causes (ranked by rules): " + json.dumps([{"id": c["id"], "title": CAUSES[c["id"]], "score": c["score"]} for c in cands])
                          + "\nFacts: " + json.dumps({k: v for k, v in f.items() if k != "name"}, default=str)
                          + '\nPick the most likely cause id and explain in one or two plain sentences, using only numbers from the facts (loading_pct is how full the transformer is against its rating, not load growth). Reply as JSON: {"cause": "<id>", "explanation": "<text>"}')
                try:
                    t0 = time.monotonic()
                    raw = await self.llm.chat(SYSTEM, prompt, json_mode=True, max_tokens=300)
                    ms = int((time.monotonic() - t0) * 1000)
                    j = json.loads(raw)
                    bad = invented_numbers(str(j.get("explanation", "")), {**f, "scores": [c["score"] for c in cands]})
                    if j.get("cause") in ids and j.get("explanation") and not bad:
                        chosen, why, source = j["cause"], j["explanation"], "llm"
                        await self.audit("llm", "llm_call", "Diagnose", f"{self.llm.model}, {ms} ms, chose {chosen}, numbers verified")
                        await self.beat(st, 2, "guard", "Checked the AI's answer: it chose one of the ranked causes and every number in its explanation exists in the data.")
                    else:
                        await self.beat(st, 2, "guard", "Checked the AI's answer: it was rejected (unknown cause or a number not in the data), so the rules' top candidate is used.")
                        await self.audit("llm", "llm_rejected", "Diagnose", f"{self.llm.model}, {ms} ms, cause={j.get('cause')}, bad numbers={bad}; using rules")
                except Exception as e:
                    await self.audit("llm", "llm_error", "Diagnose", f"{e!r}; using rules")
                    await self.beat(st, 2, "system", "The AI call failed, so the rules' top candidate is used.")
            score = next(c["score"] for c in cands if c["id"] == chosen)
            evid = {"ev_phase_bunching": ["imbalance_pct", "busiest_phase_charger_share_pct", "loading_pct"],
                    "tap_not_adjusted": ["min_voltage_v", "tap_pct", "new_homes"],
                    "high_ambient_heat": ["outdoor_temp_c", "top_oil_c"], "general_overload": ["loading_pct", "imbalance_pct"]}[chosen]
            inputs = [f"{dt}:{k}" for k in evid if f"{dt}:{k}" in self.store.figures]
            cf = self.store.register_derived(dt, "diagnosis_confidence", "Diagnosis confidence", "%", round(score * 100), "rule_score",
                                             inputs, "sum of the weights of the evidence rules that matched")
            self.store.add_consumer(cf, "agent", "Diagnose"); self.store.add_consumer(cf, "screen", "Agent timeline")
            fig = {"key": "diagnosis_confidence", "label": "Confidence", "value": round(score * 100), "unit": "%", "figure_id": cf, "decimals": 0}
            extra = {"cause_id": chosen, "cause": CAUSES[chosen], "confidence": round(score * 100),
                     "candidates": [{"id": c["id"], "title": CAUSES[c["id"]], "score": c["score"]} for c in cands]}
            return {"results": [], "extra_figures": [fig], "facts": {"cause_id": chosen, "cause": CAUSES[chosen], "confidence": round(score * 100)},
                    "template": f"Probable cause: {CAUSE_LC[chosen]}. {why}", "extra": extra, "source_override": source}
        # Diagnose writes its own wording (rules + optional LLM choice), so no second narration pass
        out = await self.run_step(state, 2, work)
        return out


    # ---------- Recommend ----------
    PRED_KEYS = [("loading_pct", "Loading", "%"), ("top_oil_c", "Top-oil", "°C"), ("imbalance_pct", "Imbalance", "%"), ("min_voltage_v", "End voltage", "V")]

    def _attach_prediction(self, ctx, dt: str, key: str, spec: dict, results: list) -> None:
        """Run the what-if tool for one action and put before/after numbers (with lineage ids) on the spec."""
        r = T.simulate_action(ctx, dt, key, [(spec["kind"], spec["args"])])
        results.append(r)
        pred, parts = {}, []
        wanted = ["min_voltage_v"] if spec["kind"] == "tap_change" else ["loading_pct", "top_oil_c", "imbalance_pct"]
        for (metric, label, unit), fig in zip(self.PRED_KEYS, r["figures"]):
            b, a = r["data"]["before"][metric], r["data"]["after"][metric]
            pred[metric] = {"label": label, "unit": unit, "before": b, "after": a, "figure_id": fig["figure_id"]}
            if metric in wanted:
                parts.append(f"{label} {b}{unit} to {a}{unit}")
        spec["predicted"] = {k: v for k, v in pred.items() if k in wanted}
        spec["impact"] = "Expected: " + ", ".join(parts)

    async def recommend(self, state: S) -> dict:
        dt = state["dt_id"]

        async def work(ctx, st):
            f = st["facts"]
            specs = P.plan_actions(f["cause_id"], f, self.sim, dt)
            conf = {"value": f["confidence"], "figure_id": f"{dt}:diagnosis_confidence"}
            if conf["figure_id"] in self.store.figures:
                self.store.add_consumer(conf["figure_id"], "agent", "Recommend")
                self.store.add_consumer(conf["figure_id"], "screen", "Approval card")
            results, ids = [], []
            for i, sp in enumerate(specs):
                sp["confidence_fig"] = conf
                ok, tried = P.lesson_stats(f["cause_id"], sp["kind"])
                if tried:
                    sp["why"] = sp["why"] + [f"Learned from earlier incidents: this fix restored the transformer {ok} of {tried} time{'s' if tried != 1 else ''}."]
                if sp["kind"] != "escalate_to_engineer":
                    self._attach_prediction(ctx, dt, f"a{st['run_id']}_{i}", sp, results)
                else:
                    sp["impact"] = "Expected: no change to the network; a person reviews the capacity."
            for sp in specs:
                if sp["kind"] != "escalate_to_engineer":
                    ctx.say("tool", f"Tested \"{sp['title']}\" on a copy of the city. {sp['impact']}.", {"dt_id": dt, "kind": "ghost"})
            ctx.say("human", "Nothing is applied yet. Every action waits for your approval.", {"dt_id": dt, "kind": "tower"})
            real = [sp for sp in specs if sp["kind"] != "escalate_to_engineer"]
            plan_after = None
            if len(real) > 1:
                r = T.simulate_action(ctx, dt, f"plan{st['run_id']}", [(sp["kind"], sp["args"]) for sp in real])
                results.append(r)
                plan_after = r["data"]["after"]
            with db.connect() as con:
                ids = [P.insert_action(con, st["incident_id"], dt, sp, 0) for sp in specs]
            await self.on_actions()
            for aid, sp in zip(ids, specs):
                await self.audit("agent", "action_proposed", "Recommend", f"#{aid} {sp['title']} ({sp['impact']})")
            titles = [sp["title"] for sp in specs]
            tail = f" Together they should bring loading to {plan_after['loading_pct']}% and top-oil to {plan_after['top_oil_c']} °C." if plan_after else (f" {specs[0]['impact']}." if specs else "")
            tpl = f"I recommend {len(specs)} action{'s' if len(specs) != 1 else ''}: " + "; ".join(titles) + "." + tail
            facts = {"actions": [{"title": sp["title"], "expected_changes": [{"metric": v["label"], "from": v["before"], "to": v["after"], "unit": v["unit"]}
                                                                            for v in sp.get("predicted", {}).values()]} for sp in specs],
                     "whole_plan_result": plan_after}
            return {"results": results, "facts": {"action_ids": ids}, "narrate_facts": facts, "template": tpl, "extra": {"action_ids": ids},
                    "task": "Write two plain sentences summarising the recommended plan and what it should achieve. Describe each expected change as going 'from' its value 'to' its new value, exactly as given in expected_changes. Mention that nothing happens until the engineer approves."}
        return await self.run_step(state, 3, work)

    # ---------- Orchestrate: wait for a human, then apply what was approved ----------
    async def _orch_event(self, state: S, status: str, text: str, extra: dict | None = None):
        await self.emit({"type": "agent_step", "run_id": state["run_id"], "dt_id": state["dt_id"], "index": 4, "step": "Orchestrate",
                         "status": status, "text": text, "source": "rules", "tools": [], "figures": [], "extra": extra or {},
                         "headline": HEADLINES[4]})

    async def orch_start(self, state: S) -> dict:
        n = P.pending_count(state["incident_id"])
        await self.audit("agent", "step_started", "Orchestrate", f"waiting for the engineer: {n} action(s) pending")
        await self._orch_event(state, "running", f"Waiting for your decision on {n} action{'s' if n != 1 else ''}. Nothing changes on the network until you approve.")
        await self.beat(state, 4, "human", f"Waiting for you: {n} action{'s' if n != 1 else ''} to approve or reject. Nothing changes on the network until you decide.", {"dt_id": state["dt_id"], "kind": "approval"})
        return {}

    async def orch_wait(self, state: S) -> dict:
        interrupt({"awaiting_decisions_for_incident": state["incident_id"]})   # graph pauses here until the runner resumes it
        return {}

    async def orch_apply(self, state: S) -> dict:
        dt, inc = state["dt_id"], state["incident_id"]
        applied, rejected, wos = [], [], []
        for a in P.list_actions(inc):
            if a["status"] == "approved":
                P.apply_effect(self.sim, dt, a["kind"], a["args"])
                wo = f"WO-{inc:03d}-{a['id']}" if a["field_work"] else None
                P.set_status(a["id"], "done", extra_meta={"work_order": wo})
                applied.append(a)
                if wo:
                    wos.append(wo)
                await self.audit("simulator", "action_applied", "Orchestrate", f"#{a['id']} {a['title']}" + (f" -> work order {wo}" if wo else ""))
                await self.beat(state, 4, "simulator", f"Applied: {a['title']}.", {"dt_id": dt, "kind": "tower"})
                if wo and self.notify:
                    via = await self.notify(a, wo)
                    await self.beat(state, 4, "system", f"Work order {wo} " + ("sent to the crew through Activepieces." if via == "activepieces" else "shown in the Crew mailbox (Activepieces is not running)."))
                    P.set_status(a["id"], "done", extra_meta={"work_order": wo, "notified_via": via})
            elif a["status"] == "rejected" and not a.get("handled"):
                rejected.append(a)
                P.set_status(a["id"], "rejected", extra_meta={"handled": True})
        # Do the approved actions already clear the limits? (what-if with no actions = current settled state)
        still_alarm = self.sim.what_if(dt, [])["status"] == "alarm"
        rnd, escalated, new_ids = state["round"], False, []
        if rejected and still_alarm:
            with db.connect() as con:
                if rnd < 1:
                    for r in rejected:
                        for sp in P.alternatives(r, self.sim, dt):
                            ctx = T.Ctx(self.sim, self.store, "Orchestrate")
                            sp["confidence_fig"] = r.get("confidence")
                            if sp["kind"] != "escalate_to_engineer":
                                self._attach_prediction(ctx, dt, f"alt{state['run_id']}_{r['id']}", sp, [])
                            else:
                                sp["impact"] = "Expected: no change to the network; a person reviews the capacity."
                            new_ids.append(P.insert_action(con, inc, dt, sp, 1))
                    rnd = 1
                if not new_ids:
                    esc = P._escalation(dt, "The recommended fixes were rejected, so the limit breach remains")
                    esc["impact"] = "No change was made to the network."
                    aid = P.insert_action(con, inc, dt, esc, 2, status="escalated")
                    escalated = True
        if applied:
            self.mark(dt, "Fix applied")
        await self.on_actions()
        reasons = "; ".join(f"{r['title']}" + (f" ({r['reject_reason']})" if r.get("reject_reason") else "") for r in rejected)
        if P.pending_count(inc) > 0:
            titles = "; ".join(a["title"] for a in P.list_actions(inc) if a["status"] == "pending")
            await self.audit("agent", "replanned", "Orchestrate", f"rejected: {reasons}; alternative: {titles}")
            await self.beat(state, 4, "agent", f"The transformer is still over its limit, so I prepared an alternative that needs your decision: {titles}.", {"dt_id": dt, "kind": "approval"})
            await self._orch_event(state, "running", f"You rejected: {reasons}. The transformer is still over its limit, so I prepared an alternative that needs your decision: {titles}.")
            return {"round": rnd}
        parts = []
        if applied:
            parts.append("Applied: " + "; ".join(a["title"] for a in applied) + ".")
        if wos:
            parts.append("Work order" + ("s " if len(wos) > 1 else " ") + ", ".join(wos) + " sent to the field crew.")
        if rejected:
            parts.append("Rejected: " + reasons + ". Rejected actions changed nothing.")
        if escalated:
            parts.append("The limit breach remains with no approved fix, so I escalated it to the duty engineer. Nothing on the network was changed.")
        text = " ".join(parts) or "No action was taken."
        await self.audit("agent", "step_done", "Orchestrate", text)
        rec = {"run_id": state["run_id"], "dt_id": dt, "index": 4, "step": "Orchestrate", "status": "done", "text": text, "source": "rules",
               "tools": [], "figures": [], "extra": {"applied": [a["title"] for a in applied], "rejected": [r["title"] for r in rejected],
                                                    "work_orders": wos, "escalated": escalated}}
        await self.emit({"type": "agent_step", **rec})
        return {"steps": [rec], "round": rnd}

    def _after_apply(self, state: S) -> str:
        return "wait" if P.pending_count(state["incident_id"]) > 0 else "restore"

    # ---------- Restore & learn ----------
    async def restore(self, state: S) -> dict:
        dt, inc = state["dt_id"], state["incident_id"]

        async def work(ctx, st):
            f = st["facts"]
            applied = [a for a in P.list_actions(inc) if a["status"] == "done"]
            if not applied:
                text = ("No fix was applied, so there is nothing to verify. The transformer is unchanged and the case stays open for the duty engineer."
                        if self.sim.what_if(dt, [])["status"] == "alarm" else "No fix was needed or applied.")
                ctx.say("rules", "No fix was applied, so there is nothing to verify.", {"dt_id": dt, "kind": "tower"})
                P.close_incident(inc, "Escalated", text)
                return {"results": [], "facts": {}, "template": text, "extra": {"outcome": "no_change", "applied": 0}}
            if config.RESTORE_SECONDS > 0:
                await self.beat(st, 5, "simulator", f"Waiting {config.RESTORE_SECONDS:g} seconds for the temperature to settle so the before and after are fair.", {"dt_id": dt, "kind": "restore"})
                await asyncio.sleep(config.RESTORE_SECONDS)       # let the temperature settle so the comparison is fair
            r = T.verify_outcome(ctx, dt, f["before_settled"])
            d = r["data"]
            restored = d["status_after"] != "alarm"
            cause = f.get("cause_id", "unknown")
            P.save_lesson(inc, dt, cause, [a["kind"] for a in applied], d["before"], d["after"], restored)
            n_ok, n = P.lesson_stats(cause, applied[0]["kind"])
            b, a = d["before"], d["after"]
            ctx.say("tool", "Read the transformer again after the fix and compared it with the readings from the start.", {"dt_id": dt, "kind": "restore"})
            volt = cause == "tap_not_adjusted"
            metrics = ["min_voltage_v"] if volt else ["loading_pct", "top_oil_c", "imbalance_pct"]
            if volt:
                b, a = {"min_voltage_v": b["min_voltage_v"]}, {"min_voltage_v": a["min_voltage_v"]}
            if volt and restored:
                tpl = f"Restored. The lowest end-of-feeder voltage went from {b['min_voltage_v']} V to {a['min_voltage_v']} V, above the {m.VOLTAGE_FLOOR_V:g} V floor."
            elif volt:
                tpl = f"Not yet restored: the lowest end-of-feeder voltage is {a['min_voltage_v']} V against the {m.VOLTAGE_FLOOR_V:g} V floor. The case stays open for the duty engineer."
            elif restored:
                tpl = (f"Restored. Loading went from {b['loading_pct']}% to {a['loading_pct']}%, top-oil from {b['top_oil_c']} °C to {a['top_oil_c']} °C, "
                       f"phase imbalance from {b['imbalance_pct']}% to {a['imbalance_pct']}%.")
            else:
                tpl = (f"Not yet restored: loading is {a['loading_pct']}% and top-oil {a['top_oil_c']} °C after the fix. "
                       "The case stays open for the duty engineer.")
            tpl += f" I saved this as a lesson: {CAUSE_LC.get(cause, cause)} was handled this way {n} time{'s' if n != 1 else ''}, restored {n_ok}."
            if volt:
                ctx.say("rules", f"Lowest end-of-feeder voltage went from {b['min_voltage_v']} V to {a['min_voltage_v']} V (floor {m.VOLTAGE_FLOOR_V:g} V).", {"dt_id": dt, "kind": "restore"})
            else:
                ctx.say("rules", f"Loading went from {b['loading_pct']}% to {a['loading_pct']}%, top-oil from {b['top_oil_c']} °C to {a['top_oil_c']} °C.", {"dt_id": dt, "kind": "restore"})
            ctx.say("rules", ("The transformer is back inside its limits." if restored else "A limit is still breached, so the case stays open for the duty engineer."), {"dt_id": dt, "kind": "restore"})
            ctx.say("system", "Saved a lesson so the next similar case can cite what worked.")
            P.close_incident(inc, "Restored" if restored else "Open", tpl)
            await self.audit("agent", "lesson_saved", "Restore & learn", f"{cause}: {', '.join(a['kind'] for a in applied)} -> {'restored' if restored else 'not restored'}")
            facts = {"before": b, "after": a, "restored": restored, "times_tried": n, "times_restored": n_ok}
            return {"results": [r], "facts": {}, "narrate_facts": facts, "template": tpl,
                    "extra": {"outcome": "restored" if restored else "not_restored", "applied": len(applied), "metrics": metrics, "before": b, "after": a, "times_tried": n, "times_restored": n_ok},
                    "task": "Write two plain sentences: whether the transformer is restored, the before and after numbers, and that the outcome was saved as a lesson for next time."}
        return await self.run_step(state, 5, work)


    def build(self, checkpointer=None):
        g = StateGraph(S)
        g.add_node("detect", self.detect)
        g.add_node("analyse", self.analyse)
        g.add_node("diagnose", self.diagnose)
        g.add_node("recommend", self.recommend)
        g.add_node("orch_start", self.orch_start)
        g.add_node("wait", self.orch_wait)
        g.add_node("orch_apply", self.orch_apply)
        g.set_entry_point("detect")
        g.add_edge("detect", "analyse")
        g.add_edge("analyse", "diagnose")
        g.add_edge("diagnose", "recommend")
        g.add_edge("recommend", "orch_start")
        g.add_edge("orch_start", "wait")
        g.add_edge("wait", "orch_apply")
        g.add_node("restore", self.restore)
        g.add_conditional_edges("orch_apply", self._after_apply, {"wait": "wait", "restore": "restore"})
        g.add_edge("restore", END)
        return g.compile(checkpointer=checkpointer)
