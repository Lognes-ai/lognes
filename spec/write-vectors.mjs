import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  genesisPrevHash,
  hashEvent,
  merkleRoot,
  inclusionProof,
  emptyTreeHash,
  hashSeal,
  verifySealSignature,
  ZERO_HASH,
} from "../core/src/index.ts";

const root = dirname(fileURLToPath(import.meta.url));
const reported = { key_id: "key_demo", name: "local", reporter_type: "code" };

async function event(partial, prev) {
  const body = {
    log: "customer_184",
    seq: partial.seq,
    event_id: partial.event_id,
    actor_type: partial.actor_type,
    actor_id: partial.actor_id,
    on_behalf_of: partial.on_behalf_of ?? null,
    action: partial.action,
    resource: partial.resource,
    outcome: partial.outcome,
    occurred_at: null,
    recorded_at: partial.recorded_at,
    input_hash: null,
    output_hash: null,
    correlation_id: "pol_2291",
    details: partial.details ?? null,
    reported_by: reported,
    prev_hash: prev,
  };
  const hash = await hashEvent(body);
  return { ...body, hash };
}

const firstPrev = await genesisPrevHash("customer_184");
const e1 = await event(
  {
    seq: 1,
    event_id: "evt_1",
    actor_type: "human",
    actor_id: "m.devries",
    action: "policy.request",
    resource: "policy_2291",
    outcome: "requested",
    recorded_at: "2026-12-23T09:14:02.000Z",
  },
  firstPrev,
);
const e2 = await event(
  {
    seq: 2,
    event_id: "evt_2",
    actor_type: "agent",
    actor_id: "policy-agent",
    on_behalf_of: "m.devries",
    action: "policy.bind",
    resource: "policy_2291",
    outcome: "requested",
    recorded_at: "2026-12-23T09:14:03.000Z",
    details: { amount_eur: 740 },
  },
  e1.hash,
);
const e3 = await event(
  {
    seq: 3,
    event_id: "evt_3",
    actor_type: "human",
    actor_id: "s.bakker",
    action: "policy.approve",
    resource: "policy_2291",
    outcome: "approved",
    recorded_at: "2026-12-23T09:16:40.000Z",
  },
  e2.hash,
);

const tampered = { ...e2, details: { amount_eur: 470 } };

const leaves = [
  { log: "customer_184", to_seq: 3, head_hash: e3.hash },
  { log: "customer_200", to_seq: 1, head_hash: e1.hash },
];

const vectors = {
  genesis_prev_hash: firstPrev,
  events: [e1, e2, e3],
  tampered_chain: {
    events: [e1, tampered, e3],
    broken_at: 2,
  },
  merkle: {
    empty_root: await emptyTreeHash(),
    leaves,
    root: await merkleRoot(leaves),
    proof_customer_184: await inclusionProof(leaves, "customer_184"),
  },
  seal: {
    body: {
      seal_number: 1,
      sealed_at: "2026-12-23T10:00:00.000Z",
      merkle_root: await merkleRoot(leaves),
      entry_count: 2,
      prev_seal_hash: ZERO_HASH,
    },
  },
};
vectors.seal.hash = await hashSeal(vectors.seal.body);

// ECDSA signatures differ on every run, so this one was made once with a throwaway key.
vectors.seal.public_key =
  "0435e9a42b95d549d98352ba82d17d11ce5340bcf818467157817c4d70594d019ffb58a085d34fcd8fd84d43ea832a50c619254b7ad27ad8a9e312f55ae2c4ce74";
vectors.seal.signature =
  "8dbe0d99b0789d2faa7808e6bf53cdd899a648d9a82ae6324a71f4bc5564773c970db05866c07d11361cf5a726b067e6d6e2ca3bddc4a4383e841c20ccbf844a";
if (!(await verifySealSignature(vectors.seal.hash, vectors.seal.signature, vectors.seal.public_key))) {
  throw new Error("The seal signature vector does not match the seal hash. Sign the new hash and update it.");
}

await mkdir(join(root, "vectors"), { recursive: true });
await writeFile(join(root, "vectors", "core.json"), `${JSON.stringify(vectors, null, 2)}\n`);
console.log("wrote spec/vectors/core.json");
