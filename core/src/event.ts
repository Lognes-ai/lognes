import { canonicalize, type JsonValue } from "./canonicalize";
import { sha256, toHex } from "./bytes";

export type ActorType = "human" | "agent" | "system";
export type Outcome =
  | "requested"
  | "executed"
  | "failed"
  | "denied"
  | "approved"
  | "rejected";
export type ReporterType = "code" | "agent";

export type ReportedBy = {
  key_id: string;
  name: string;
  reporter_type: ReporterType;
};

export type EventDetails = Record<string, string | boolean | number> | null;

export type HashableEvent = {
  log: string;
  seq: number;
  event_id: string;
  actor_type: ActorType;
  actor_id: string;
  on_behalf_of: string | null;
  action: string;
  resource: string;
  outcome: Outcome;
  occurred_at: string | null;
  recorded_at: string;
  input_hash: string | null;
  output_hash: string | null;
  correlation_id: string | null;
  details: EventDetails;
  reported_by: ReportedBy;
  prev_hash: string;
};

export type StoredEvent = HashableEvent & { hash: string };

export async function genesisPrevHash(publicLogId: string): Promise<string> {
  return toHex(await sha256(`lognes:log:v1\n${publicLogId}`));
}

export async function hashEvent(event: HashableEvent): Promise<string> {
  const canonical = canonicalize(event as unknown as JsonValue);
  return toHex(await sha256(`lognes:event:v1\n${canonical}`));
}

export function eventPayload(event: StoredEvent): HashableEvent {
  return {
    log: event.log,
    seq: event.seq,
    event_id: event.event_id,
    actor_type: event.actor_type,
    actor_id: event.actor_id,
    on_behalf_of: event.on_behalf_of ?? null,
    action: event.action,
    resource: event.resource,
    outcome: event.outcome,
    occurred_at: event.occurred_at ?? null,
    recorded_at: event.recorded_at,
    input_hash: event.input_hash ?? null,
    output_hash: event.output_hash ?? null,
    correlation_id: event.correlation_id ?? null,
    details: event.details ?? null,
    reported_by: event.reported_by,
    prev_hash: event.prev_hash,
  };
}
