from __future__ import annotations

import hashlib
import json
from typing import Any


def canonicalize(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def genesis_prev_hash(public_log_id: str) -> str:
    return sha256_hex(f"lognes:log:v1\n{public_log_id}")


def event_payload(event: dict[str, Any]) -> dict[str, Any]:
    return {
        "log": event["log"],
        "seq": event["seq"],
        "event_id": event["event_id"],
        "actor_type": event["actor_type"],
        "actor_id": event["actor_id"],
        "on_behalf_of": event.get("on_behalf_of"),
        "action": event["action"],
        "resource": event["resource"],
        "outcome": event["outcome"],
        "occurred_at": event.get("occurred_at"),
        "recorded_at": event["recorded_at"],
        "input_hash": event.get("input_hash"),
        "output_hash": event.get("output_hash"),
        "correlation_id": event.get("correlation_id"),
        "details": event.get("details"),
        "reported_by": event["reported_by"],
        "prev_hash": event["prev_hash"],
    }


def hash_event(event: dict[str, Any]) -> str:
    return sha256_hex("lognes:event:v1\n" + canonicalize(event_payload(event)))


def verify_events(
    public_log_id: str,
    events: list[dict[str, Any]],
    start_prev_hash: str | None = None,
) -> dict[str, Any]:
    previous = start_prev_hash or genesis_prev_hash(public_log_id)
    for event in events:
        if event["log"] != public_log_id or event["prev_hash"] != previous or hash_event(event) != event["hash"]:
            return {"intact": False, "broken_at": event["seq"]}
        previous = event["hash"]
    return {"intact": True, "broken_at": None}
