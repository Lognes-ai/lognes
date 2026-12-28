import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  emptyTreeHash,
  genesisPrevHash,
  hashEvent,
  hashSeal,
  inclusionProof,
  merkleRoot,
  verifyEvents,
  verifyInclusion,
  verifySealSignature,
  eventPayload,
  type StoredEvent,
} from "./src/index";

const vectors = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../spec/vectors/core.json"), "utf8"),
);

describe("spec vectors", () => {
  it("matches the genesis hash and every event hash", async () => {
    expect(await genesisPrevHash("customer_184")).toBe(vectors.genesis_prev_hash);
    for (const event of vectors.events as StoredEvent[]) {
      expect(await hashEvent(eventPayload(event))).toBe(event.hash);
    }
  });

  it("accepts the intact chain and reports the tampered seq", async () => {
    const intact = await verifyEvents("customer_184", vectors.events);
    expect(intact).toEqual({ intact: true, broken_at: null, checked: 3 });

    const broken = await verifyEvents("customer_184", vectors.tampered_chain.events);
    expect(broken.intact).toBe(false);
    expect(broken.broken_at).toBe(2);
  });

  it("matches Merkle roots, the empty tree, and an inclusion proof", async () => {
    expect(await emptyTreeHash()).toBe(vectors.merkle.empty_root);
    expect(await merkleRoot(vectors.merkle.leaves)).toBe(vectors.merkle.root);
    expect(await inclusionProof(vectors.merkle.leaves, "customer_184")).toEqual(
      vectors.merkle.proof_customer_184,
    );
    expect(
      await verifyInclusion(
        vectors.merkle.leaves[0],
        vectors.merkle.proof_customer_184,
        vectors.merkle.root,
      ),
    ).toBe(true);
  });

  it("matches the seal hash", async () => {
    expect(await hashSeal(vectors.seal.body)).toBe(vectors.seal.hash);
  });

  it("accepts the seal signature and rejects it for another hash or key", async () => {
    const { hash, signature, public_key: publicKey } = vectors.seal;
    expect(await verifySealSignature(hash, signature, publicKey)).toBe(true);
    expect(await verifySealSignature(vectors.genesis_prev_hash, signature, publicKey)).toBe(false);
    const flipped = signature.slice(0, -1) + (signature.endsWith("0") ? "1" : "0");
    expect(await verifySealSignature(hash, flipped, publicKey)).toBe(false);
  });
});
