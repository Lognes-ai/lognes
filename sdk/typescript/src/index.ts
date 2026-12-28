import type { LogActionRequest, Receipt } from "./generated/types";

export type LognesOptions = {
  key: string;
  baseUrl?: string;
  timeoutMs?: number;
  retries?: number;
  // Lines that could not be sent are kept here and sent again on the next call.
  // Pass null to keep nothing. Default: memory, plus the file .lognes-unsent.jsonl
  // when the process can write files.
  unsentFile?: string | null;
};

export type ReadLink = {
  id: string;
  log: string;
  url: string;
  token: string;
  expires_at: string | null;
};

export class LognesError extends Error {
  code: string;
  // Set on a failed write, so the same line can be sent again with this id.
  event_id?: string;
  constructor(code: string, message: string, event_id?: string) {
    super(message);
    this.code = code;
    this.event_id = event_id;
  }
}

type Line = LogActionRequest & { event_id: string };

// A line is kept only when Lognes did not answer or asked to wait. A line that
// Lognes refused, such as a bad field or a used-up limit, is never kept.
const KEEP = new Set(["network", "rate_limited"]);
const MAX_UNSENT = 10_000;

export class Lognes {
  private key: string;
  private baseUrl: string;
  private timeoutMs: number;
  private retries: number;
  private unsentFile: string | null;
  private unsent: Line[] = [];
  private loaded = false;
  private flushing: Promise<void> | null = null;

  constructor(options: LognesOptions) {
    this.key = options.key;
    this.baseUrl = options.baseUrl ?? "http://localhost:8787";
    this.timeoutMs = options.timeoutMs ?? 3_000;
    this.retries = options.retries ?? 1;
    this.unsentFile = options.unsentFile === undefined ? defaultUnsentFile() : options.unsentFile;
  }

  // Writes one line. When Lognes cannot be reached, the line is kept and the
  // call throws. The kept lines are sent again, in order, on the next call.
  async log_action(input: LogActionRequest): Promise<Receipt> {
    await this.flush();
    const line: Line = { ...input, event_id: input.event_id ?? crypto.randomUUID() };
    try {
      return await this.send(line);
    } catch (error) {
      if (error instanceof LognesError && KEEP.has(error.code)) await this.keep(line);
      throw error;
    }
  }

  async verify_chain(input: { log?: string; from_seq?: number; to_seq?: number } = {}) {
    await this.flush();
    const query = new URLSearchParams();
    if (input.log) query.set("log", input.log);
    if (input.from_seq) query.set("from_seq", String(input.from_seq));
    if (input.to_seq) query.set("to_seq", String(input.to_seq));
    return this.request(`/v1/chain/verify?${query.toString()}`);
  }

  // A read-only link shows one log. Make one per customer log.
  async read_link(input: { log: string; expires_at?: string }): Promise<ReadLink> {
    return this.request<ReadLink>("/v1/read-links", { method: "POST", body: JSON.stringify(input) });
  }

  // Lines kept after a failed write and not yet sent.
  async unsent_count(): Promise<number> {
    await this.load();
    return this.unsent.length;
  }

  // Sends kept lines again, oldest first. Stops at the first line that still fails.
  async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = this.sendKept().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async sendKept() {
    await this.load();
    while (this.unsent.length) {
      const line = this.unsent[0];
      try {
        await this.send(line);
      } catch (error) {
        // Still unreachable or busy: keep the line for later.
        if (error instanceof LognesError && KEEP.has(error.code)) return;
        // Lognes refused the kept line. Drop it so later lines can go.
      }
      this.unsent.shift();
      await this.save();
    }
  }

  private async send(line: Line): Promise<Receipt> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        return await this.request<Receipt>("/v1/actions", { method: "POST", body: JSON.stringify(line) });
      } catch (error) {
        lastError = error;
        if (!(error instanceof LognesError) || error.code !== "network") break;
      }
    }
    const code = lastError instanceof LognesError ? lastError.code : "write_failed";
    const message = lastError instanceof Error ? lastError.message : "The line was not written.";
    throw new LognesError(code, message, line.event_id);
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    let body: { code?: string; message?: string };
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: {
          authorization: `Bearer ${this.key}`,
          "content-type": "application/json",
          ...(init.headers ?? {}),
        },
      });
      body = await response.json();
    } catch {
      throw new LognesError("network", "Lognes did not answer. The line was not written.");
    }
    if (!response.ok) {
      throw new LognesError(body.code ?? "request_failed", body.message ?? "The request failed.");
    }
    return body as T;
  }

  private async keep(line: Line) {
    await this.load();
    if (this.unsent.length >= MAX_UNSENT) return;
    this.unsent.push(line);
    await this.save();
  }

  private async load() {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.unsentFile) return;
    try {
      const { readFile } = await import("node:fs/promises");
      const text = await readFile(this.unsentFile, "utf8");
      const kept = text
        .split("\n")
        .filter(Boolean)
        .map((row) => JSON.parse(row) as Line);
      const known = new Set(this.unsent.map((line) => line.event_id));
      this.unsent = [...kept.filter((line) => !known.has(line.event_id)), ...this.unsent];
    } catch {
      // No file yet, or it cannot be read. Memory still holds this run's lines.
    }
  }

  private async save() {
    if (!this.unsentFile) return;
    try {
      const { writeFile, rename } = await import("node:fs/promises");
      const temp = `${this.unsentFile}.${process.pid}.tmp`;
      await writeFile(temp, this.unsent.map((line) => JSON.stringify(line)).join("\n") + (this.unsent.length ? "\n" : ""), {
        mode: 0o600,
      });
      await rename(temp, this.unsentFile);
    } catch {
      // The file cannot be written, for example on a read-only disk. Memory keeps the lines.
      this.unsentFile = null;
    }
  }
}

function defaultUnsentFile(): string | null {
  const fromEnv = typeof process !== "undefined" ? process.env?.LOGNES_UNSENT_FILE?.trim() : "";
  if (fromEnv) return fromEnv;
  // Only where files can be written. Other runtimes keep lines in memory.
  if (typeof process === "undefined" || !process.versions?.node) return null;
  return ".lognes-unsent.jsonl";
}

export type { LogActionRequest, Receipt };
