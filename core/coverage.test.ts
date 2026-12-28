import { describe, expect, it } from "vitest";
import { coverageFromProofs } from "./src/coverage";

describe("coverage after retention", () => {
  it("accepts a sealed position that was pruned to the anchor", async () => {
    const report = await coverageFromProofs({
      logId: "log-1",
      headSeq: 3,
      eventHashAt: (seq) => (seq === 3 ? "head-3" : null),
      lastRecordedAtAt: () => null,
      proofs: [],
      publicKeys: [],
      anchorSeq: 2,
      anchorHash: "anchor",
    });
    expect(report.sealed_through).toBe(0);
    expect(report.unsealed).toBe(3);
  });
});
