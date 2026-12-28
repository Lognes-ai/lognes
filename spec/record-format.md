# Lognes record format

This document is the contract for hashing, chaining, sealing, and verification. Implement it exactly. The OpenAPI file describes the HTTP surface. This file describes the bytes a customer can recompute.

Everyone can build software with AI. Lognes is the layer that keeps the record and lets a customer check it. See who did what. Human or AI agent. You run the agents. We keep the record. Lognes is an independent, EU-hosted, tamper-evident audit log for software and AI agents.

## 1. Canonical JSON

Every hashed object is serialized with the JSON Canonicalization Scheme, RFC 8785.

Rules used here:

- Object keys are sorted by UTF-16 code units.
- No insignificant whitespace.
- Strings use JSON escaping.
- `null`, `true`, and `false` are written as those literals.
- Numbers in this contract are integers. Write them without a decimal point or exponent.
- Arrays keep their order.

## 2. Event object

Every field below is always present. A missing optional value is `null`.

| Field | Type |
| --- | --- |
| `log` | string. The public log id, which is the builder's `log` name. |
| `seq` | integer, starting at 1 |
| `event_id` | string |
| `actor_type` | `human`, `agent`, or `system` |
| `actor_id` | string |
| `on_behalf_of` | string or null |
| `action` | string |
| `resource` | string |
| `outcome` | `requested`, `executed`, `failed`, `denied`, `approved`, or `rejected` |
| `occurred_at` | UTC timestamp string or null |
| `recorded_at` | UTC timestamp string set by Lognes |
| `input_hash` | lowercase hex SHA-256 or null |
| `output_hash` | lowercase hex SHA-256 or null |
| `correlation_id` | string or null |
| `details` | object or null. Values are strings, booleans, or integers. Max 2 KB. |
| string ids | `log`, `event_id`, `actor_id`, `on_behalf_of`, `action`, `resource`, and `correlation_id` are at most 256 characters. |
| `reported_by` | object: `key_id`, `name`, `reporter_type` (`code` or `agent`) |
| `prev_hash` | lowercase hex SHA-256 |

A timestamp is hashed in one form: UTC with milliseconds, for example `2026-01-31T12:00:00.000Z`. Lognes converts an `occurred_at` sent in another form, such as `2026-01-31T13:00:00+01:00`, to that form before it hashes the line. Precision finer than a millisecond is dropped.

Lognes rejects text that holds a NUL character or an unpaired surrogate. It cannot store that text as it was sent.

The event `hash` is not part of the hashed object.

## 3. Event hash

```
hash = lowercase_hex(SHA-256("lognes:event:v1\n" + canonical_bytes))
```

The first event of a log uses:

```
prev_hash = lowercase_hex(SHA-256("lognes:log:v1\n" + public_log_id))
```

Each later event uses the previous event's `hash` as `prev_hash`.

`seq` starts at 1 and has no gaps.

## 4. Chain check

Recompute every event from the start, or from the retention anchor, to the head.

- If a stored `prev_hash` does not match the previous hash, that `seq` is the break.
- If a recomputed `hash` does not match the stored `hash`, that `seq` is the break.
- Report the first `seq` that does not match.

## 5. Merkle tree

Seals use the RFC 6962 hashing rules.

- Empty tree: `SHA-256("")`.
- Leaf: `SHA-256(0x00 || leaf_bytes)`.
- Node: `SHA-256(0x01 || left || right)`.
- If a level has an odd number of nodes, the last node is promoted unchanged.

A leaf is the canonical JSON of:

```
{ "head_hash": "<hex>", "log": "<internal log id>", "to_seq": <integer> }
```

`log` here is the internal log id, not the builder's log name. Two projects can both have a log named `default`, and the seal must tell those chains apart.

Leaves are ordered by that log id, UTF-16 code units.

An inclusion proof is the list of sibling hashes from the leaf to the root, each with `side` `left` or `right`. A holder of one log's proof learns nothing about other logs.

## 6. Seal

A seal object without `hash`, `signature`, and `timestamp_token`:

| Field | Type |
| --- | --- |
| `seal_number` | integer, starting at 1 |
| `sealed_at` | UTC timestamp |
| `merkle_root` | lowercase hex |
| `entry_count` | integer |
| `prev_seal_hash` | lowercase hex. The first seal uses 64 zero hex digits. |

```
seal_hash = lowercase_hex(SHA-256("lognes:seal:v1\n" + canonical_bytes))
```

The worker signs the 32 bytes of `seal_hash` with ES256: ECDSA on the P-256 curve with SHA-256.

- `signature` is `r || s`, each 32 bytes big-endian, as 128 lowercase hex digits.
- The public key is the uncompressed curve point, `04 || X || Y`, as 130 lowercase hex digits. It is published at `/.well-known/lognes-keys.json` with `alg` set to `ES256`.

The timestamp is an RFC 3161 token over `seal_hash`.

A seal is written every hour, even when no log changed. Each seal stores the hash of the previous seal. Production timestamps stay off until the first real customer. Until then the production worker writes no new seal. Existing seals stay verifiable.

## 7. Recorded and sealed

An event is `recorded` when written. It is `sealed` when a valid seal covers its log at a `to_seq` greater than or equal to the event `seq`, and the inclusion proof, signature, and Merkle root all verify.

## 8. Verification report

`verify_chain` and the read-only page report:

- whether every hash matches, and the first `seq` that does not
- the highest `seq` covered by a valid seal
- how many lines are recorded but not yet sealed
- a warning when a seal timestamp is more than two hours after the last event it covers

The browser checks the chain, the inclusion proof, and the signature. The `lognes verify` command also checks the timestamp token, offline, from an exported proof bundle.

An auditor can check a timestamp with `openssl ts`, without Lognes code:

```
echo "$TIMESTAMP_TOKEN" | base64 -d > seal.tsr
openssl ts -verify -digest "$SEAL_HASH" -in seal.tsr -CAfile tsa-ca.crt
```

After retention, verification starts at the log anchor. The first remaining event's `prev_hash` must equal `anchor_hash`.

## 9. What not to send

Send ids and hashes. Do not send personal data or document contents. Put a SHA-256 of content you keep yourself in `input_hash` or `output_hash`.
