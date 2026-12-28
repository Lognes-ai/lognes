import { createServer, type Server } from "node:http";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Lognes, LognesError } from "./index";

type Seen = { path: string; body: Record<string, unknown> };

// A stand-in for the API. `answer` decides what each request gets.
async function fakeApi(answer: (seen: Seen) => { status: number; body: unknown } | "hang") {
  const seen: Seen[] = [];
  const server: Server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const entry = { path: request.url ?? "", body: raw ? JSON.parse(raw) : {} };
      seen.push(entry);
      const result = answer(entry);
      if (result === "hang") return;
      response.writeHead(result.status, { "content-type": "application/json" });
      response.end(JSON.stringify(result.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

const line = {
  log: "customer_184",
  actor_type: "agent" as const,
  actor_id: "refund-agent",
  action: "refund.approve",
  resource: "refund_1",
  outcome: "approved" as const,
};

const receipt = (event_id: string) => ({ event_id, log: "customer_184", seq: 1, recorded_at: "now", hash: "h", sealed: false });

let close: (() => Promise<unknown>) | null = null;
afterEach(async () => {
  await close?.();
  close = null;
});

describe("lognes-ai TypeScript SDK", () => {
  it("gives up quickly when Lognes does not answer, and keeps the line", async () => {
    const api = await fakeApi(() => "hang");
    close = api.close;
    const lognes = new Lognes({ key: "lg_test_x", baseUrl: api.url, timeoutMs: 200, retries: 1, unsentFile: null });
    const started = Date.now();
    const error = await lognes.log_action(line).catch((caught: LognesError) => caught);
    expect(error).toBeInstanceOf(LognesError);
    expect((error as LognesError).code).toBe("network");
    expect((error as LognesError).event_id).toBeTruthy();
    // Two tries of 200 ms, well under the old 30 seconds.
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(await lognes.unsent_count()).toBe(1);
  });

  it("keeps a line when Lognes asks to wait, and sends it again with the same event_id", async () => {
    let busy = true;
    const api = await fakeApi(({ body }) =>
      busy
        ? { status: 429, body: { code: "rate_limited", message: "wait" } }
        : { status: 200, body: receipt(String(body.event_id)) },
    );
    close = api.close;
    const lognes = new Lognes({ key: "lg_test_x", baseUrl: api.url, unsentFile: null });
    const failed = (await lognes.log_action(line).catch((caught: LognesError) => caught)) as LognesError;
    expect(failed.code).toBe("rate_limited");
    expect(await lognes.unsent_count()).toBe(1);

    busy = false;
    api.seen.length = 0;
    // The kept line goes first, then the new line.
    await lognes.log_action({ ...line, resource: "refund_2" });
    const sent = api.seen.filter((entry) => entry.path === "/v1/actions");
    expect(sent[0]?.body.event_id).toBe(failed.event_id);
    expect(sent[1]?.body.resource).toBe("refund_2");
    expect(await lognes.unsent_count()).toBe(0);
  });

  it("keeps unsent lines in a file, so a restart still sends them", async () => {
    const folder = await mkdtemp(join(tmpdir(), "lognes-"));
    const file = join(folder, "unsent.jsonl");
    const hanging = await fakeApi(() => "hang");
    const before = new Lognes({ key: "lg_test_x", baseUrl: hanging.url, timeoutMs: 100, retries: 0, unsentFile: file });
    const failed = (await before.log_action(line).catch((caught: LognesError) => caught)) as LognesError;
    await hanging.close();
    expect((await readFile(file, "utf8")).trim().split("\n")).toHaveLength(1);

    const api = await fakeApi(({ body }) => ({ status: 200, body: receipt(String(body.event_id)) }));
    close = api.close;
    const after = new Lognes({ key: "lg_test_x", baseUrl: api.url, unsentFile: file });
    await after.flush();
    expect(api.seen[0]?.body.event_id).toBe(failed.event_id);
    expect(await readFile(file, "utf8")).toBe("");
  });

  it("does not keep a line that Lognes refused", async () => {
    const api = await fakeApi(() => ({ status: 403, body: { code: "event_limit", message: "limit" } }));
    close = api.close;
    const lognes = new Lognes({ key: "lg_test_x", baseUrl: api.url, unsentFile: null });
    await expect(lognes.log_action(line)).rejects.toMatchObject({ code: "event_limit" });
    expect(await lognes.unsent_count()).toBe(0);
  });

  it("makes a read-only link for one log", async () => {
    const api = await fakeApi(({ body }) => ({
      status: 200,
      body: { id: "l1", log: body.log, url: "https://lognes.ai/r/t", token: "t", expires_at: null },
    }));
    close = api.close;
    const lognes = new Lognes({ key: "lg_test_x", baseUrl: api.url, unsentFile: null });
    const link = await lognes.read_link({ log: "customer_184" });
    expect(link.log).toBe("customer_184");
    expect(api.seen[0]).toMatchObject({ path: "/v1/read-links", body: { log: "customer_184" } });
  });
});
