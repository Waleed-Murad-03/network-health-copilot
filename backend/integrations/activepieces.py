"""Crew notification. On Approve of a field-work action the backend POSTs a work order to an Activepieces webhook
(local Docker). If Activepieces is not running or not configured, the message goes to the on-screen mailbox only,
so the demo works offline. The mailbox always keeps a copy; `delivered_via` says which route was used."""
import json
from datetime import datetime, timezone

import httpx

import config
import db

CREW = "Field crew, Pune distribution"


def configured() -> bool:
    return bool(config.ACTIVEPIECES_WEBHOOK_URL) and "CHANGE_ME" not in config.ACTIVEPIECES_WEBHOOK_URL


def build_message(action: dict, work_order: str) -> dict:
    """Plain, deterministic wording: every figure comes from the stored action, nothing is invented."""
    with db.connect() as con:
        t = con.execute("SELECT name, area FROM transformers WHERE id=?", (action["dt_id"],)).fetchone()
    where = f"{t['name']}, {t['area']} ({action['dt_id']})" if t else action["dt_id"]
    why = "\n".join(f"- {w}" for w in action["why"])
    body = (f"Work order {work_order}\nLocation: {where}\nTask: {action['title']}\n\nWhy:\n{why}\n\n"
            f"{action['impact']}\nReversible: {action['reversible']}\n"
            "Approved by the control-room engineer. Please confirm on completion.")
    return {"work_order_id": work_order, "dt_id": action["dt_id"], "to_crew": CREW,
            "subject": f"{work_order}: {action['title']}", "body": body}


async def send(msg: dict) -> str:
    """Try Activepieces; return 'activepieces' on success, otherwise 'mailbox'."""
    if not configured():
        return "mailbox"
    try:
        async with httpx.AsyncClient(timeout=3.0) as c:
            r = await c.post(config.ACTIVEPIECES_WEBHOOK_URL, json=msg)
        return "activepieces" if r.is_success else "mailbox"
    except httpx.HTTPError:
        return "mailbox"


def store(msg: dict, via: str) -> dict:
    ts = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with db.connect() as con:
        cur = con.execute("INSERT INTO mailbox (ts,to_crew,subject,body,work_order_id,delivered_via) VALUES (?,?,?,?,?,?)",
                          (ts, msg["to_crew"], msg["subject"], msg["body"], msg["work_order_id"], via))
    return {"id": cur.lastrowid, "ts": ts, **{k: msg[k] for k in ("to_crew", "subject", "body", "work_order_id")}, "delivered_via": via}


def list_messages(limit: int = 50) -> list[dict]:
    with db.connect() as con:
        return [dict(r) for r in con.execute("SELECT * FROM mailbox ORDER BY id DESC LIMIT ?", (limit,))]
