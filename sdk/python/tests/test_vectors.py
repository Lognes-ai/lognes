import json
from pathlib import Path

from lognes_ai.hash import genesis_prev_hash, hash_event, verify_events

VECTORS = json.loads((Path(__file__).resolve().parents[3] / "spec/vectors/core.json").read_text())


def test_event_hashes_match_vectors():
    assert genesis_prev_hash("customer_184") == VECTORS["genesis_prev_hash"]
    for event in VECTORS["events"]:
        assert hash_event(event) == event["hash"]


def test_tampered_chain_reports_break():
    intact = verify_events("customer_184", VECTORS["events"])
    assert intact == {"intact": True, "broken_at": None}
    broken = verify_events("customer_184", VECTORS["tampered_chain"]["events"])
    assert broken["intact"] is False
    assert broken["broken_at"] == 2
