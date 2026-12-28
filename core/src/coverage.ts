import { hashSeal, lateSealWarning, verifySealSignature, type SealBody } from "./seal";
import { verifyInclusion, type ProofStep } from "./merkle";

export type SealRecord = SealBody & {
  hash: string;
  signature: string;
  timestamp_token: string;
};

export type SealProofRecord = {
  log_id: string;
  to_seq: number;
  head_hash: string;
  proof: ProofStep[];
};

export type CoverageInput = {
  logId: string;
  headSeq: number;
  eventHashAt: (seq: number) => string | null;
  lastRecordedAtAt: (seq: number) => string | null;
  proofs: Array<SealProofRecord & { seal: SealRecord }>;
  publicKeys: string[];
  anchorSeq?: number;
  anchorHash?: string | null;
};

export type CoverageReport = {
  sealed_through: number;
  unsealed: number;
  warning: string | null;
  seal_intact: boolean;
};

export async function verifySealRecord(
  seal: SealRecord,
  publicKeys: string[],
): Promise<boolean> {
  const expected = await hashSeal({
    seal_number: seal.seal_number,
    sealed_at: seal.sealed_at,
    merkle_root: seal.merkle_root,
    entry_count: seal.entry_count,
    prev_seal_hash: seal.prev_seal_hash,
  });
  if (expected !== seal.hash) return false;
  for (const key of publicKeys) {
    if (await verifySealSignature(seal.hash, seal.signature, key)) return true;
  }
  return false;
}

export async function coverageFromProofs(input: CoverageInput): Promise<CoverageReport> {
  const ordered = [...input.proofs].sort((a, b) => b.to_seq - a.to_seq || b.seal.seal_number - a.seal.seal_number);
  for (const item of ordered) {
    const sealOk = await verifySealRecord(item.seal, input.publicKeys);
    if (!sealOk) continue;
    const leafOk = await verifyInclusion(
      { log: input.logId, to_seq: item.to_seq, head_hash: item.head_hash },
      item.proof,
      item.seal.merkle_root,
    );
    if (!leafOk) continue;
    const currentHash =
      input.eventHashAt(item.to_seq) ??
      (input.anchorSeq && item.to_seq <= input.anchorSeq
        ? item.to_seq === input.anchorSeq
          ? (input.anchorHash ?? item.head_hash)
          : item.head_hash
        : null);
    if (!currentHash || currentHash !== item.head_hash) continue;
    const warning = lateSealWarning(item.seal.sealed_at, input.lastRecordedAtAt(item.to_seq))
      ? "This seal was made more than two hours after the last event it covers."
      : null;
    return {
      sealed_through: item.to_seq,
      unsealed: Math.max(0, input.headSeq - item.to_seq),
      warning,
      seal_intact: true,
    };
  }
  return {
    sealed_through: 0,
    unsealed: input.headSeq,
    warning: input.proofs.length > 0 ? "No valid seal covers this log." : null,
    seal_intact: input.proofs.length === 0,
  };
}
