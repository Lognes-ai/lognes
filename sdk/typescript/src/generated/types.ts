/* Generated from spec/openapi.yaml. Do not edit. */
export type ActorType = "human" | "agent" | "system";
export type Outcome = "requested" | "executed" | "failed" | "denied" | "approved" | "rejected";
export type ReporterType = "code" | "agent";

export type LogActionRequest = {
  log?: string;
  event_id?: string;
  actor_type: ActorType;
  actor_id: string;
  on_behalf_of?: string;
  action: string;
  resource: string;
  outcome: Outcome;
  occurred_at?: string;
  input_hash?: string;
  output_hash?: string;
  correlation_id?: string;
  details?: Record<string, string | boolean | number>;
};

export type Receipt = {
  event_id: string;
  log: string;
  seq: number;
  recorded_at: string;
  hash: string;
  sealed: boolean;
};

export type ApiError = { code: string; message: string };
