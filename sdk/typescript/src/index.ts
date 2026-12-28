import type { LogActionRequest, Receipt } from "./generated/types";

export type LognesOptions = {
  key: string;
  baseUrl?: string;
  timeoutMs?: number;
  retries?: number;
};

export class LognesError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export class Lognes {
  private key: string;
  private baseUrl: string;
  private timeoutMs: number;
  private retries: number;

  constructor(options: LognesOptions) {
    this.key = options.key;
    this.baseUrl = options.baseUrl ?? "http://localhost:8787";
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.retries = options.retries ?? 2;
  }

  async log_action(input: LogActionRequest): Promise<Receipt> {
    const event_id = input.event_id ?? crypto.randomUUID();
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        return await this.request<Receipt>("/v1/actions", {
          method: "POST",
          body: JSON.stringify({ ...input, event_id }),
        });
      } catch (error) {
        lastError = error;
        if (error instanceof LognesError && error.code !== "network") throw error;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new LognesError("write_failed", "The line was not written. Retry with the same event_id.");
  }

  async verify_chain(input: { log?: string; from_seq?: number; to_seq?: number } = {}) {
    const query = new URLSearchParams();
    if (input.log) query.set("log", input.log);
    if (input.from_seq) query.set("from_seq", String(input.from_seq));
    if (input.to_seq) query.set("to_seq", String(input.to_seq));
    return this.request(`/v1/chain/verify?${query.toString()}`);
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          authorization: `Bearer ${this.key}`,
          "content-type": "application/json",
          ...(init.headers ?? {}),
        },
      });
      const body = await response.json();
      if (!response.ok) {
        throw new LognesError(body.code ?? "request_failed", body.message ?? "The request failed.");
      }
      return body as T;
    } catch (error) {
      if (error instanceof LognesError) throw error;
      throw new LognesError("network", "The write did not succeed. Retry with the same event_id.");
    } finally {
      clearTimeout(timer);
    }
  }
}

export type { LogActionRequest, Receipt };
