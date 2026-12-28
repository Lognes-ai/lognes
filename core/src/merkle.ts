import { canonicalize, type JsonValue } from "./canonicalize";
import { concat, fromHex, sha256, toHex } from "./bytes";

export type MerkleLeaf = {
  log: string;
  to_seq: number;
  head_hash: string;
};

export type ProofStep = {
  side: "left" | "right";
  hash: string;
};

export async function emptyTreeHash(): Promise<string> {
  return toHex(await sha256(new Uint8Array()));
}

export async function leafHash(leaf: MerkleLeaf): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalize(leaf as unknown as JsonValue));
  return toHex(await sha256(concat([new Uint8Array([0x00]), bytes])));
}

export async function nodeHash(left: string, right: string): Promise<string> {
  return toHex(
    await sha256(concat([new Uint8Array([0x01]), fromHex(left), fromHex(right)])),
  );
}

export function sortLeaves(leaves: MerkleLeaf[]): MerkleLeaf[] {
  return [...leaves].sort((a, b) => (a.log < b.log ? -1 : a.log > b.log ? 1 : 0));
}

export async function merkleRoot(leaves: MerkleLeaf[]): Promise<string> {
  if (leaves.length === 0) return emptyTreeHash();
  let level = await Promise.all(sortLeaves(leaves).map((leaf) => leafHash(leaf)));
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 === level.length) next.push(level[i]);
      else next.push(await nodeHash(level[i], level[i + 1]));
    }
    level = next;
  }
  return level[0];
}

export async function inclusionProof(
  leaves: MerkleLeaf[],
  publicLogId: string,
): Promise<ProofStep[]> {
  const sorted = sortLeaves(leaves);
  let index = sorted.findIndex((leaf) => leaf.log === publicLogId);
  if (index < 0) throw new Error(`No Merkle leaf for log ${publicLogId}.`);

  let level = await Promise.all(sorted.map((leaf) => leafHash(leaf)));
  const proof: ProofStep[] = [];

  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 === level.length) {
        next.push(level[i]);
        continue;
      }
      if (index === i) proof.push({ side: "right", hash: level[i + 1] });
      if (index === i + 1) proof.push({ side: "left", hash: level[i] });
      next.push(await nodeHash(level[i], level[i + 1]));
    }
    index = Math.floor(index / 2);
    level = next;
  }

  return proof;
}

export async function verifyInclusion(
  leaf: MerkleLeaf,
  proof: ProofStep[],
  root: string,
): Promise<boolean> {
  let hash = await leafHash(leaf);
  for (const step of proof) {
    hash =
      step.side === "left"
        ? await nodeHash(step.hash, hash)
        : await nodeHash(hash, step.hash);
  }
  return hash === root;
}
