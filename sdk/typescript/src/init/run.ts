import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { Lognes } from "../index";
import { detectProject } from "./detect";
import { ensureLine, readEnvValue, readText, upsertEnv, writeText } from "./files";
import { writeProjectInstructions } from "./instructions";
import { wireProject } from "./wire";

export type InitOptions = {
  dir?: string;
  apiUrl?: string;
  framework?: string;
  skipInstall?: boolean;
  yes?: boolean;
};

const DEMO_A = "customer_demo_a";
const DEMO_B = "customer_demo_b";

function argValue(args: string[], name: string) {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  return args[index + 1];
}

export function parseInitArgs(args: string[]): InitOptions {
  return {
    dir: argValue(args, "--dir"),
    apiUrl: argValue(args, "--api-url"),
    framework: argValue(args, "--framework"),
    skipInstall: args.includes("--skip-install"),
    yes: args.includes("--yes") || args.includes("-y"),
  };
}

async function run(command: string, args: string[], cwd: string) {
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${command} ${args.join(" ")} failed`));
    });
  });
}

async function installSdk(dir: string, detection: Awaited<ReturnType<typeof detectProject>>) {
  const spec = process.env.LOGNES_INIT_PACKAGE?.trim() || (detection.language === "python" ? "lognes-ai" : "lognes-ai");
  if (detection.language === "python") {
    await run("python3", ["-m", "pip", "install", spec], dir);
    return;
  }
  if (detection.packageManager === "pnpm") await run("pnpm", ["add", spec], dir);
  else if (detection.packageManager === "yarn") await run("yarn", ["add", spec], dir);
  else if (detection.packageManager === "bun") await run("bun", ["add", spec], dir);
  else await run("npm", ["install", spec], dir);
}

async function createSandbox(apiUrl: string) {
  const response = await fetch(`${apiUrl.replace(/\/$/, "")}/v1/sandbox`, { method: "POST" });
  const body = (await response.json()) as { key?: string; claim_url?: string; message?: string };
  if (!response.ok || !body.key || !body.claim_url) {
    throw new Error(body.message ?? "The sandbox key was not issued.");
  }
  return { key: body.key, claimUrl: body.claim_url };
}

async function searchLog(apiUrl: string, key: string, log: string) {
  const response = await fetch(`${apiUrl.replace(/\/$/, "")}/v1/events?log=${encodeURIComponent(log)}`, {
    headers: { authorization: `Bearer ${key}` },
  });
  const body = (await response.json()) as { events?: Array<{ log: string; resource: string }> };
  if (!response.ok) throw new Error("The log could not be read.");
  return body.events ?? [];
}

export async function runInit(options: InitOptions = {}) {
  const dir = resolve(options.dir ?? process.cwd());
  const apiUrl = (options.apiUrl ?? process.env.LOGNES_API_URL ?? "https://api.lognes.ai").replace(/\/$/, "");
  const detection = await detectProject(dir, options.framework);
  const envFile = detection.framework === "next" ? join(dir, ".env.local") : join(dir, ".env");
  const existingKey = readEnvValue(await readText(envFile), "LOGNES_API_KEY") ?? process.env.LOGNES_API_KEY ?? null;

  console.log(`Framework: ${detection.framework}`);

  let claimUrl: string | null = null;
  if (existingKey) {
    try {
      claimUrl = (JSON.parse((await readText(join(dir, ".lognes", "init.json"))) ?? "{}") as { claim_url?: string }).claim_url ?? null;
    } catch {
      claimUrl = null;
    }
  }
  const sandbox = existingKey ? { key: existingKey, claimUrl } : await createSandbox(apiUrl);

  if (!options.skipInstall) await installSdk(dir, detection);

  await writeText(
    envFile,
    upsertEnv((await readText(envFile)) ?? "", {
      LOGNES_API_KEY: sandbox.key,
      LOGNES_API_URL: apiUrl,
    }),
  );
  await writeText(
    join(dir, ".env.example"),
    upsertEnv((await readText(join(dir, ".env.example"))) ?? "", {
      LOGNES_API_KEY: "",
      LOGNES_API_URL: apiUrl,
    }),
  );
  await ensureLine(join(dir, ".gitignore"), ".env");
  await ensureLine(join(dir, ".gitignore"), ".env.local");
  await ensureLine(join(dir, ".gitignore"), ".lognes-unsent.jsonl");
  await ensureLine(join(dir, ".gitignore"), ".lognes/");

  const wired = await wireProject({ dir, detection, apiUrl });
  const instructions = await writeProjectInstructions(dir);

  const lognes = new Lognes({ key: sandbox.key, baseUrl: apiUrl, unsentFile: null });
  await lognes.log_action({
    log: DEMO_A,
    actor_type: "human",
    actor_id: "demo-user-a",
    action: "demo.refund",
    resource: "refund_demo_a",
    outcome: "executed",
  });
  await lognes.log_action({
    log: DEMO_B,
    actor_type: "agent",
    actor_id: "demo-agent-b",
    on_behalf_of: "demo-user-b",
    action: "demo.refund",
    resource: "refund_demo_b",
    outcome: "executed",
  });

  const verifyA = (await lognes.verify_chain({ log: DEMO_A })) as { intact?: boolean };
  const verifyB = (await lognes.verify_chain({ log: DEMO_B })) as { intact?: boolean };
  if (!verifyA.intact || !verifyB.intact) throw new Error("A demo log did not verify.");

  const eventsA = await searchLog(apiUrl, sandbox.key, DEMO_A);
  const eventsB = await searchLog(apiUrl, sandbox.key, DEMO_B);
  if (eventsA.some((event) => event.resource === "refund_demo_b") || eventsB.some((event) => event.resource === "refund_demo_a")) {
    throw new Error("The two customer logs were not kept apart.");
  }

  const linkA = await lognes.read_link({ log: DEMO_A });
  const linkB = await lognes.read_link({ log: DEMO_B });

  await writeText(
    join(dir, ".lognes", "init.json"),
    JSON.stringify(
      {
        framework: detection.framework,
        claim_url: sandbox.claimUrl,
        read_links: [
          { log: DEMO_A, url: linkA.url },
          { log: DEMO_B, url: linkB.url },
        ],
      },
      null,
      2,
    ),
  );

  console.log(`Helper: ${wired.helperPath}`);
  console.log(`Instructions: ${instructions.agents}, ${instructions.claude}, ${instructions.cursor}`);
  if (wired.wired.length) console.log(`Wired: ${wired.wired.join(", ")}`);
  if (wired.needsReview.length) {
    console.log(`Review these files and pass the customer id as log: ${wired.needsReview.join(", ")}`);
  }
  console.log(`${DEMO_A} intact: true`);
  console.log(`Read-only: ${linkA.url}`);
  console.log(`${DEMO_B} intact: true`);
  console.log(`Read-only: ${linkB.url}`);
  if (sandbox.claimUrl) console.log(`Claim the project: ${sandbox.claimUrl}`);
  console.log("Review the change. The key is in the env file and was not printed.");
  console.log("After you claim the project, the software keeps logging without an agent.");

  return {
    detection,
    wired,
    instructions,
    claimUrl: sandbox.claimUrl,
    links: [linkA, linkB],
  };
}

export async function runInstructions(options: { dir?: string } = {}) {
  const dir = resolve(options.dir ?? process.cwd());
  const instructions = await writeProjectInstructions(dir);
  console.log(`Instructions: ${instructions.agents}, ${instructions.claude}, ${instructions.cursor}`);
  console.log("New payments, deletions, access-right changes, and AI agent actions must write a Lognes line.");
  return instructions;
}
