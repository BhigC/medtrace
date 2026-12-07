import { createHash } from "crypto";
import { describe, expect, it } from "vitest";
import {
  computeIssueContentHash,
  createSignatureRecord,
  verifyAuditChain,
  verifySignatureIntegrity,
} from "../../src/core/crypto";
import type { JiraIssueSummary, SignatureRecord } from "../../src/types";

function makeIssue(
  overrides: Partial<JiraIssueSummary> = {}
): JiraIssueSummary {
  return {
    key: "MED-10",
    id: "10010",
    summary: "Infusion pump alarm latency <= 500ms",
    description: "System shall trigger audible alarm within 500ms of occlusion.",
    status: "In Review",
    issueType: "Story",
    labels: ["medtrace-req"],
    role: "req",
    linkedKeys: ["MED-1", "MED-20"],
    reporterAccountId: "acct-author-1",
    reporterDisplayName: "Alice Author",
    ...overrides,
  };
}

describe("computeIssueContentHash", () => {
  it("produces a deterministic 64-char SHA-256 hex hash", () => {
    const issue = makeIssue();
    const hash1 = computeIssueContentHash(issue);
    const hash2 = computeIssueContentHash({ ...issue });

    expect(hash1).toMatch(/^[a-f0-9]{64}$/);
    expect(hash1).toBe(hash2);
  });

  it("matches the canonical JSON SHA-256 formula and ignores linkedKeys order", () => {
    const issueA = makeIssue({ linkedKeys: ["MED-30", "MED-10", "MED-20"] });
    const issueB = makeIssue({ linkedKeys: ["MED-20", "MED-30", "MED-10"] });
    const originalOrder = [...issueA.linkedKeys];

    const hashA = computeIssueContentHash(issueA);
    const hashB = computeIssueContentHash(issueB);

    const expectedCanonical = JSON.stringify({
      key: issueA.key,
      summary: issueA.summary,
      description: issueA.description,
      status: issueA.status,
      linkedKeys: ["MED-10", "MED-20", "MED-30"],
    });
    const expectedHash = createHash("sha256")
      .update(expectedCanonical, "utf8")
      .digest("hex");

    expect(hashA).toBe(expectedHash);
    expect(hashB).toBe(hashA);
    expect(issueA.linkedKeys).toEqual(originalOrder);
  });

  it("changes hash when key, summary, description, status, or linkedKeys change", () => {
    const base = makeIssue();
    const baseHash = computeIssueContentHash(base);

    expect(computeIssueContentHash(makeIssue({ key: "MED-11" }))).not.toBe(baseHash);
    expect(
      computeIssueContentHash(makeIssue({ summary: "Updated summary" }))
    ).not.toBe(baseHash);
    expect(
      computeIssueContentHash(makeIssue({ description: "Updated description" }))
    ).not.toBe(baseHash);
    expect(computeIssueContentHash(makeIssue({ status: "Approved" }))).not.toBe(
      baseHash
    );
    expect(
      computeIssueContentHash(makeIssue({ linkedKeys: ["MED-1"] }))
    ).not.toBe(baseHash);
  });
});

describe("createSignatureRecord", () => {
  it("uses GENESIS when prevChainHash is empty and computes exact chainHash", () => {
    const issue = makeIssue();
    const timestamp = "2026-12-07T16:00:00.000Z";
    const record = createSignatureRecord({
      issue,
      accountId: "acct-reviewer-2",
      displayName: "Bob Reviewer",
      meaning: "Design Approval",
      reason: "Meets IEC 62304 SRS criteria",
      prevChainHash: "",
      timestamp,
    });

    const expectedContentHash = computeIssueContentHash(issue);
    const expectedChainHash = createHash("sha256")
      .update(
        `GENESIS:${expectedContentHash}:acct-reviewer-2:Design Approval:${timestamp}`,
        "utf8"
      )
      .digest("hex");

    expect(record.id).toBeTruthy();
    expect(record.issueKey).toBe("MED-10");
    expect(record.projectKey).toBe("MED");
    expect(record.prevChainHash).toBe("GENESIS");
    expect(record.contentHash).toBe(expectedContentHash);
    expect(record.chainHash).toBe(expectedChainHash);
    expect(record.timestamp).toBe(timestamp);
    expect(record.sodWarning).toBe(false);
  });

  it("chains onto a non-empty prevChainHash", () => {
    const issue = makeIssue();
    const prevHash = "a".repeat(64);
    const timestamp = "2026-12-07T16:05:00.000Z";

    const record = createSignatureRecord({
      issue,
      accountId: "acct-reviewer-2",
      displayName: "Bob Reviewer",
      meaning: "QA Release",
      reason: "Verified",
      prevChainHash: prevHash,
      timestamp,
    });

    const expectedChainHash = createHash("sha256")
      .update(
        `${prevHash}:${record.contentHash}:acct-reviewer-2:QA Release:${timestamp}`,
        "utf8"
      )
      .digest("hex");

    expect(record.prevChainHash).toBe(prevHash);
    expect(record.chainHash).toBe(expectedChainHash);
  });

  it("sets sodWarning to true when signer accountId matches non-empty reporterAccountId", () => {
    const issue = makeIssue({ reporterAccountId: "acct-same-user" });

    const selfSigned = createSignatureRecord({
      issue,
      accountId: "acct-same-user",
      displayName: "Alice Author",
      meaning: "Design Approval",
      reason: "Self-approved",
      prevChainHash: "",
      timestamp: "2026-12-07T16:10:00.000Z",
    });

    const independent = createSignatureRecord({
      issue,
      accountId: "acct-other-user",
      displayName: "Bob Reviewer",
      meaning: "Design Approval",
      reason: "Independent approval",
      prevChainHash: selfSigned.chainHash,
      timestamp: "2026-12-07T16:11:00.000Z",
    });

    expect(selfSigned.sodWarning).toBe(true);
    expect(independent.sodWarning).toBe(false);
  });

  it("does not trigger sodWarning when reporterAccountId and accountId are both empty", () => {
    const issue = makeIssue({ reporterAccountId: "" });
    const record = createSignatureRecord({
      issue,
      accountId: "",
      displayName: "Unknown",
      meaning: "Design Approval",
      reason: "Test",
      prevChainHash: "",
      timestamp: "2026-12-07T16:12:00.000Z",
    });

    expect(record.sodWarning).toBe(false);
  });
});

describe("verifySignatureIntegrity", () => {
  it("returns UNSIGNED when latestSignature is null", () => {
    const issue = makeIssue();
    const result = verifySignatureIntegrity(issue, null);

    expect(result.status).toBe("UNSIGNED");
    expect(result.latestSignature).toBeNull();
    expect(result.currentContentHash).toBe(computeIssueContentHash(issue));
    expect(result.sodWarning).toBe(false);
  });

  it("returns VALID when issue is unmodified after signing", () => {
    const issue = makeIssue({ reporterAccountId: "acct-1" });
    const sig = createSignatureRecord({
      issue,
      accountId: "acct-1",
      displayName: "Alice",
      meaning: "Design Approval",
      reason: "Approved",
      prevChainHash: "",
      timestamp: "2026-12-07T16:15:00.000Z",
    });

    // Reordering linkedKeys should still verify as VALID
    const reorderedIssue = makeIssue({
      reporterAccountId: "acct-1",
      linkedKeys: ["MED-20", "MED-1"],
    });
    const result = verifySignatureIntegrity(reorderedIssue, sig);

    expect(result.status).toBe("VALID");
    expect(result.currentContentHash).toBe(sig.contentHash);
    expect(result.latestSignature).toBe(sig);
    expect(result.sodWarning).toBe(true);
  });

  it.each<{
    field: string;
    mutate: (issue: JiraIssueSummary) => JiraIssueSummary;
  }>([
    {
      field: "summary",
      mutate: (i) => ({ ...i, summary: "Modified alarm latency <= 5000ms" }),
    },
    {
      field: "description",
      mutate: (i) => ({ ...i, description: "Weakened requirement text." }),
    },
    {
      field: "status",
      mutate: (i) => ({ ...i, status: "Done" }),
    },
    {
      field: "linkedKeys",
      mutate: (i) => ({ ...i, linkedKeys: ["MED-1"] }),
    },
  ])(
    "returns TAMPERED with expected vs actual hashes when $field is modified post-signature",
    ({ mutate }) => {
      const original = makeIssue();
      const sig = createSignatureRecord({
        issue: original,
        accountId: "acct-reviewer",
        displayName: "Bob",
        meaning: "Verification Pass",
        reason: "All tests pass",
        prevChainHash: "",
        timestamp: "2026-12-07T16:20:00.000Z",
      });

      const tamperedIssue = mutate(original);
      const result = verifySignatureIntegrity(tamperedIssue, sig);

      expect(result.status).toBe("TAMPERED");
      expect(result.currentContentHash).toBe(
        computeIssueContentHash(tamperedIssue)
      );
      expect(result.currentContentHash).not.toBe(sig.contentHash);
      expect(result.reason).toContain(sig.contentHash);
      expect(result.reason).toContain(result.currentContentHash);
    }
  );

  it("returns TAMPERED if the signature record chainHash itself was altered", () => {
    const issue = makeIssue();
    const sig = createSignatureRecord({
      issue,
      accountId: "acct-reviewer",
      displayName: "Bob",
      meaning: "Design Approval",
      reason: "Approved",
      prevChainHash: "",
      timestamp: "2026-12-07T16:21:00.000Z",
    });

    const alteredSig: SignatureRecord = {
      ...sig,
      chainHash: "0".repeat(64),
    };

    const result = verifySignatureIntegrity(issue, alteredSig);
    expect(result.status).toBe("TAMPERED");
  });
});

describe("verifyAuditChain", () => {
  it("returns valid: true for an empty chain", () => {
    expect(verifyAuditChain([])).toEqual({ valid: true });
  });

  it("returns valid: true for an intact multi-record chain", () => {
    const issue1 = makeIssue({ key: "MED-1", role: "need" });
    const issue2 = makeIssue({ key: "MED-2", role: "req" });
    const issue3 = makeIssue({ key: "MED-3", role: "test" });

    const r1 = createSignatureRecord({
      issue: issue1,
      accountId: "acct-2",
      displayName: "Bob",
      meaning: "Design Approval",
      reason: "Need approved",
      prevChainHash: "",
      timestamp: "2026-12-07T16:00:00.000Z",
    });
    const r2 = createSignatureRecord({
      issue: issue2,
      accountId: "acct-3",
      displayName: "Carol",
      meaning: "Risk Assessment",
      reason: "Req approved",
      prevChainHash: r1.chainHash,
      timestamp: "2026-12-07T16:01:00.000Z",
    });
    const r3 = createSignatureRecord({
      issue: issue3,
      accountId: "acct-4",
      displayName: "Dave",
      meaning: "Verification Pass",
      reason: "Tests pass",
      prevChainHash: r2.chainHash,
      timestamp: "2026-12-07T16:02:00.000Z",
    });

    expect(verifyAuditChain([r1, r2, r3])).toEqual({ valid: true });
  });

  it("detects a tampered field inside a record", () => {
    const issue1 = makeIssue({ key: "MED-1" });
    const issue2 = makeIssue({ key: "MED-2" });

    const r1 = createSignatureRecord({
      issue: issue1,
      accountId: "acct-2",
      displayName: "Bob",
      meaning: "Design Approval",
      reason: "Approved",
      prevChainHash: "",
      timestamp: "2026-12-07T16:00:00.000Z",
    });
    const r2 = createSignatureRecord({
      issue: issue2,
      accountId: "acct-3",
      displayName: "Carol",
      meaning: "QA Release",
      reason: "Released",
      prevChainHash: r1.chainHash,
      timestamp: "2026-12-07T16:01:00.000Z",
    });

    const tamperedR2: SignatureRecord = {
      ...r2,
      meaning: "Design Approval",
    };

    expect(verifyAuditChain([r1, tamperedR2])).toEqual({
      valid: false,
      brokenAtId: r2.id,
    });
  });

  it("detects broken prevChainHash linkage between records", () => {
    const issue1 = makeIssue({ key: "MED-1" });
    const issue2 = makeIssue({ key: "MED-2" });

    const r1 = createSignatureRecord({
      issue: issue1,
      accountId: "acct-2",
      displayName: "Bob",
      meaning: "Design Approval",
      reason: "Approved",
      prevChainHash: "",
      timestamp: "2026-12-07T16:00:00.000Z",
    });
    const r2 = createSignatureRecord({
      issue: issue2,
      accountId: "acct-3",
      displayName: "Carol",
      meaning: "QA Release",
      reason: "Released",
      prevChainHash: "bad-prev-hash",
      timestamp: "2026-12-07T16:01:00.000Z",
    });

    expect(verifyAuditChain([r1, r2])).toEqual({
      valid: false,
      brokenAtId: r2.id,
    });
  });

  it("detects invalid genesis prevChainHash on the first record", () => {
    const issue1 = makeIssue({ key: "MED-1" });
    const r1 = createSignatureRecord({
      issue: issue1,
      accountId: "acct-2",
      displayName: "Bob",
      meaning: "Design Approval",
      reason: "Approved",
      prevChainHash: "non-genesis-hash",
      timestamp: "2026-12-07T16:00:00.000Z",
    });

    expect(verifyAuditChain([r1])).toEqual({
      valid: false,
      brokenAtId: r1.id,
    });
  });
});
