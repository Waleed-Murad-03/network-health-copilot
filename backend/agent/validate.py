"""Guard rail: every number the LLM writes must already exist in the tool results."""
import re

_IDS = re.compile(r"\b(?:DT-\d+|F-\d+|L[123]|CRW-\d+|WO-\d+)\b", re.I)
_NUM = re.compile(r"(?<![\w.])[-+]?\d+(?:\.\d+)?")


def flatten_numbers(obj) -> list[float]:
    out: list[float] = []
    if isinstance(obj, bool):
        return out
    if isinstance(obj, (int, float)):
        out.append(float(obj))
    elif isinstance(obj, dict):
        for v in obj.values():
            out += flatten_numbers(v)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            out += flatten_numbers(v)
    elif isinstance(obj, str):
        out += [float(x) for x in _NUM.findall(_IDS.sub("", obj))]
    return out


def invented_numbers(text: str, facts) -> list[str]:
    """Numbers in `text` that do not appear (to the precision written) in `facts`."""
    text = text or ""
    allowed = flatten_numbers(facts)
    bad = []
    for tok in _NUM.findall(_IDS.sub("", text)):
        decimals = len(tok.split(".")[1]) if "." in tok else 0
        tol = 0.5 * 10 ** -decimals + 1e-9
        val = float(tok)
        if not any(abs(abs(val) - abs(a)) <= tol for a in allowed):
            bad.append(tok)
    return bad


_DENY = re.compile(r"not (been )?breached|within (the |its )?(acceptable|safe|normal)?\s*(limits?|bounds|range)|no breach|is fine|not a problem|remains? acceptable|acceptable bounds", re.I)
_TOPOIL_ALARM = re.compile(r"(top.?oil|oil temperature|temperature).*(tripped|exceed|breach)|tripped", re.I)


def contradicts(text: str, breached: set[str]) -> str | None:
    """Catch the one thing the number check cannot: wording that says a breached limit is fine (or a healthy one tripped).

    breached uses the names 'loading', 'top_oil', 'voltage'. Returns the offending sentence or None."""
    for sent in re.split(r"(?<=[.!?])\s+", text or ""):
        low = sent.lower()
        if "voltage" in breached and ("voltage" in low or "floor" in low) and _DENY.search(low):
            return sent
        if "loading" in breached and "loading" in low and _DENY.search(low):
            return sent
        if not breached and "tripped" in low:
            return sent
    return None
