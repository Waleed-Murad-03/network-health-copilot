import json
import pytest
from fastapi.testclient import TestClient
import config
import main


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", str(tmp_path / "t.db"))
    monkeypatch.setattr(config, "TICK_SECONDS", 0.05)
    monkeypatch.setattr(config, "AGENT_AUTORUN", False)
    with TestClient(main.app) as c:
        yield c


def next_of(ws, typ, limit=60):
    for _ in range(limit):
        m = json.loads(ws.receive_text())
        if m["type"] == typ:
            return m
    raise AssertionError(f"no {typ} message")


def test_ws_hello_and_state_with_figure_ids(client):
    with client.websocket_connect("/ws") as ws:
        assert json.loads(ws.receive_text())["type"] == "hello"
        st = next_of(ws, "state")
        assert len(st["transformers"]) == 12
        t = st["transformers"][0]
        assert t["figures"]["loading_pct"] == f"{t['id']}:loading_pct"
        assert client.get(f"/api/lineage/{t['figures']['loading_pct']}").status_code == 200


def test_cause_changes_state_and_is_audited(client):
    with client.websocket_connect("/ws") as ws:
        next_of(ws, "hello")
        r = client.post("/api/causes", json={"cause": "add_chargers", "dt_id": "DT-08", "phase": "L2", "n": 8})
        assert r.status_code == 200
        entries = []
        for _ in range(200):
            m = json.loads(ws.receive_text())
            if m["type"] == "audit":
                entries.append(m["entry"]["event"])
            if m["type"] == "state":
                dt8 = next(t for t in m["transformers"] if t["id"] == "DT-08")
                if dt8["status"] == "alarm":
                    break
        else:
            raise AssertionError("DT-08 never went to alarm")
        assert dt8["loading_pct"] > 100
    events = [e["event"] for e in client.get("/api/audit").json()]
    assert "cause_changed" in events and "status_change" in events


def test_bad_cause_rejected(client):
    assert client.post("/api/causes", json={"cause": "add_chargers", "dt_id": "DT-08", "n": 8}).status_code == 422
    assert client.post("/api/causes", json={"cause": "outdoor_temp", "value": 500}).status_code == 422


def test_reset_restores_baseline_and_keeps_audit(client):
    client.post("/api/causes", json={"cause": "add_houses", "dt_id": "DT-04", "n": 20})
    client.post("/api/reset")
    st = client.get("/api/state").json()
    assert all(t["status"] == "ok" for t in st["transformers"])
    assert any(e["event"] == "cause_changed" for e in client.get("/api/audit").json())
