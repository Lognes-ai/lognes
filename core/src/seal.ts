import { canonicalize, type JsonValue } from "./canonicalize";
import { asCryptoBytes, fromHex, sha256, toHex } from "./bytes";

export const ZERO_HASH = "0".repeat(64);

export type SealBody = {
  seal_number: number;
  sealed_at: string;
  merkle_root: string;
  entry_count: number;
  prev_seal_hash: string;
};

export async function hashSeal(body: SealBody): Promise<string> {
  const canonical = canonicalize(body as unknown as JsonValue);
  return toHex(await sha256(`lognes:seal:v1\n${canonical}`));
}

// ES256: ECDSA on P-256 with SHA-256 over the 32 bytes of the seal hash.
// The signature is r || s. The public key is the uncompressed curve point.
export async function verifySealSignature(
  sealHash: string,
  signatureHex: string,
  publicKeyHex: string,
): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    asCryptoBytes(fromHex(publicKeyHex)),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    asCryptoBytes(fromHex(signatureHex)),
    asCryptoBytes(fromHex(sealHash)),
  );
}

export function lateSealWarning(
  sealedAt: string,
  lastEventRecordedAt: string | null,
): boolean {
  if (!lastEventRecordedAt) return false;
  const delta = Date.parse(sealedAt) - Date.parse(lastEventRecordedAt);
  return delta > 2 * 60 * 60 * 1000;
}
