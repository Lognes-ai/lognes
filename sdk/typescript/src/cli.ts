#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  coverageFromProofs,
  verifyEvents,
  type StoredEvent,
} from "@lognes/core";
import { parseInitArgs, runInit, runInstructions } from "./init/run";

const execFileAsync = promisify(execFile);

async function verifyTimestamp(hash: string, token: string, caFile?: string) {
  if (!caFile) return { checked: false, ok: true };
  const dir = await mkdtemp(join(tmpdir(), "lognes-ts-"));
  const reply = join(dir, "token.tsr");
  await writeFile(reply, Buffer.from(token, "base64"));
  try {
    await execFileAsync("openssl", ["ts", "-verify", "-digest", hash, "-in", reply, "-CAfile", caFile]);
    return { checked: true, ok: true };
  } catch {
    return { checked: true, ok: false };
  }
}

async function verifyBundle(file: string, caFile?: string) {
  const bundle = JSON.parse(await readFile(file, "utf8")) as {
    log: string;
    log_id: string;
    anchor_seq?: number;
    anchor_hash?: string | null;
    head_seq?: number;
    events: StoredEvent[];
    proofs: Array<{
      log_id: string;
      to_seq: number;
      head_hash: string;
      proof: Array<{ side: "left" | "right"; hash: string }>;
      seal: {
        seal_number: number;
        sealed_at: string;
        merkle_root: string;
        entry_count: number;
        prev_seal_hash: string;
        hash: string;
        signature: string;
        timestamp_token: string;
      };
    }>;
    public_keys: string[];
  };
  const anchorSeq = bundle.anchor_seq ?? 0;
  const remaining = bundle.events.filter((event) => event.seq > anchorSeq);
  const startPrev = remaining[0] && remaining[0].seq > 1 ? remaining[0].prev_hash : undefined;
  const chain = await verifyEvents(bundle.log, remaining, startPrev);
  if (!chain.intact) {
    console.error(`Chain breaks at seq ${chain.broken_at}.`);
    process.exit(1);
  }
  if (anchorSeq > 0 && bundle.anchor_hash && remaining[0] && remaining[0].prev_hash !== bundle.anchor_hash) {
    console.error(`Chain breaks at seq ${remaining[0].seq}.`);
    process.exit(1);
  }
  const bySeq = new Map(bundle.events.map((event) => [event.seq, event]));
  const coverage = await coverageFromProofs({
    logId: bundle.log_id,
    headSeq: bundle.head_seq ?? bundle.events.at(-1)?.seq ?? anchorSeq,
    eventHashAt: (seq) => bySeq.get(seq)?.hash ?? null,
    lastRecordedAtAt: (seq) => bySeq.get(seq)?.recorded_at ?? null,
    proofs: bundle.proofs,
    publicKeys: bundle.public_keys,
    anchorSeq,
    anchorHash: bundle.anchor_hash ?? null,
  });
  if (!coverage.seal_intact) {
    console.error("A seal, proof, or sealed line no longer matches.");
    process.exit(1);
  }
  for (const proof of bundle.proofs) {
    const ts = await verifyTimestamp(proof.seal.hash, proof.seal.timestamp_token, caFile);
    if (ts.checked && !ts.ok) {
      console.error(`Timestamp check failed for seal ${proof.seal.seal_number}.`);
      process.exit(1);
    }
  }
  console.log(
    JSON.stringify(
      {
        intact: true,
        sealed_through: coverage.sealed_through,
        unsealed: coverage.unsealed,
        warning: coverage.warning,
      },
      null,
      2,
    ),
  );
}

async function main() {
  const [, , command, file, caFile] = process.argv;
  if (command === "init") {
    await runInit(parseInitArgs(process.argv.slice(3)));
    return;
  }
  if (command === "instructions") {
    await runInstructions({ dir: parseInitArgs(process.argv.slice(3)).dir });
    return;
  }
  if (command !== "verify" || !file) {
    console.error("Usage: lognes verify <bundle.json> [tsa-ca.crt]");
    console.error("Usage: lognes-ai init [--dir path] [--api-url url] [--framework name] [--yes] [--skip-install]");
    console.error("Usage: lognes-ai instructions [--dir path]");
    process.exit(2);
  }
  await verifyBundle(file, caFile);
}

await main();
