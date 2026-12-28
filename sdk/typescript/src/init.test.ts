import { createServer, type Server } from "node:http";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectProject } from "./init/detect";
import { runInit } from "./init/run";

type Event = { log: string; resource: string; event_id: string };

async function fakeApi() {
  const events: Event[] = [];
  const server: Server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const body = raw ? JSON.parse(raw) : {};
      const send = (status: number, payload: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(payload));
      };
      if (request.method === "POST" && url.pathname === "/v1/sandbox") {
        send(200, { key: "lg_test_init", claim_url: "https://lognes.ai/claim/demo" });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v1/actions") {
        events.push({ log: body.log, resource: body.resource, event_id: body.event_id });
        send(200, { event_id: body.event_id, log: body.log, seq: 1, recorded_at: "now", hash: "h", sealed: false });
        return;
      }
      if (request.method === "GET" && url.pathname === "/v1/chain/verify") {
        send(200, { intact: true, log: url.searchParams.get("log") });
        return;
      }
      if (request.method === "GET" && url.pathname === "/v1/events") {
        const log = url.searchParams.get("log");
        send(200, { events: events.filter((event) => event.log === log), next_cursor: null });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v1/read-links") {
        send(200, {
          id: `link_${body.log}`,
          log: body.log,
          url: `https://lognes.ai/r/${body.log}`,
          token: body.log,
          expires_at: null,
        });
        return;
      }
      send(404, { code: "not_found", message: "missing" });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    events,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

let close: (() => Promise<unknown>) | null = null;
afterEach(async () => {
  await close?.();
  close = null;
});

describe("lognes-ai init", () => {
  it("detects Next.js and a FastAPI project", async () => {
    const nextDir = await mkdtemp(join(tmpdir(), "lognes-next-"));
    await writeFile(join(nextDir, "package.json"), JSON.stringify({ dependencies: { next: "16.0.0" } }));
    await writeFile(join(nextDir, "tsconfig.json"), "{}");
    expect(await detectProject(nextDir)).toMatchObject({ framework: "next", language: "typescript" });

    const pyDir = await mkdtemp(join(tmpdir(), "lognes-py-"));
    await writeFile(join(pyDir, "requirements.txt"), "fastapi\n");
    expect(await detectProject(pyDir)).toMatchObject({ framework: "fastapi", language: "python" });
  });

  it("wires a Next.js route, keeps two customer logs apart, and does not print the key", async () => {
    const api = await fakeApi();
    close = api.close;
    const dir = await mkdtemp(join(tmpdir(), "lognes-init-"));
    await writeFile(join(dir, "package.json"), JSON.stringify({ name: "demo", dependencies: { next: "16.0.0" } }));
    await writeFile(join(dir, "tsconfig.json"), "{}");
    await mkdir(join(dir, "app", "api", "refund"), { recursive: true });
    await writeFile(
      join(dir, "app", "api", "refund", "route.ts"),
      `export async function POST() {
  const customerId = "customer_184";
  return Response.json({ ok: true });
}
`,
    );

    const lines: string[] = [];
    const original = console.log;
    console.log = (message?: unknown) => {
      lines.push(String(message ?? ""));
    };
    try {
      await runInit({ dir, apiUrl: api.url, skipInstall: true, yes: true });
    } finally {
      console.log = original;
    }

    const output = lines.join("\n");
    expect(output).toContain("Framework: next");
    expect(output).toContain("customer_demo_a intact: true");
    expect(output).toContain("https://lognes.ai/r/customer_demo_a");
    expect(output).toContain("https://lognes.ai/r/customer_demo_b");
    expect(output).toContain("https://lognes.ai/claim/demo");
    expect(output).not.toContain("lg_test_init");

    const env = await readFile(join(dir, ".env.local"), "utf8");
    expect(env).toContain("LOGNES_API_KEY=lg_test_init");
    const route = await readFile(join(dir, "app", "api", "refund", "route.ts"), "utf8");
    expect(route).toContain("logCustomerAction");
    expect(route).toContain("String(customerId)");
    const helper = await readFile(join(dir, "lib", "lognes.ts"), "utf8");
    expect(helper).toContain("One log per customer");
    expect(api.events.map((event) => event.log).sort()).toEqual(["customer_demo_a", "customer_demo_b"]);

    const agents = await readFile(join(dir, "AGENTS.md"), "utf8");
    const claude = await readFile(join(dir, "CLAUDE.md"), "utf8");
    const rule = await readFile(join(dir, ".cursor", "rules", "lognes.mdc"), "utf8");
    for (const text of [agents, claude, rule]) {
      expect(text).toContain("payments, deletions, changes to access rights, and actions by AI agents");
      expect(text).toContain("one log per customer");
      expect(text).toContain("Any later change is detectable");
      expect(text).not.toContain("nobody can change");
    }
    expect(rule).toContain("alwaysApply: true");
  });

  it("keeps existing agent instructions and does not duplicate the Lognes block", async () => {
    const { writeProjectInstructions } = await import("./init/instructions");
    const dir = await mkdtemp(join(tmpdir(), "lognes-instructions-"));
    await writeFile(join(dir, "AGENTS.md"), "# Existing rules\n\nKeep the public API stable.\n");
    await writeProjectInstructions(dir);
    await writeProjectInstructions(dir);
    const agents = await readFile(join(dir, "AGENTS.md"), "utf8");
    expect(agents).toContain("Keep the public API stable.");
    expect(agents.split("lognes-project-instructions:start")).toHaveLength(2);
  });
});
