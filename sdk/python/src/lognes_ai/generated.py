# Generated from spec/openapi.yaml. Do not edit.
from typing import Literal, NotRequired, TypedDict

ActorType = Literal["human", "agent", "system"]
Outcome = Literal["requested", "executed", "failed", "denied", "approved", "rejected"]
ReporterType = Literal["code", "agent"]


class LogActionRequest(TypedDict):
    actor_type: ActorType
    actor_id: str
    action: str
    resource: str
    outcome: Outcome
    log: NotRequired[str]
    event_id: NotRequired[str]
    on_behalf_of: NotRequired[str]
    occurred_at: NotRequired[str]
    input_hash: NotRequired[str]
    output_hash: NotRequired[str]
    correlation_id: NotRequired[str]
    details: NotRequired[dict[str, str | bool | int]]


class Receipt(TypedDict):
    event_id: str
    log: str
    seq: int
    recorded_at: str
    hash: str
    sealed: bool
