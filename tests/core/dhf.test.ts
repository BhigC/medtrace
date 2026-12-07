import { describe, expect, it } from "vitest";
import { escapeHtml, renderDhfHtml } from "../../src/core/dhf";
import type {
  JiraIssueSummary,
  ReleaseReadinessReport,
  SignatureRecord,
} from "../../src/types";

function makeIssue(
  overrides: Partial<JiraIssueSummary> & Pick<JiraIssueSummary, "key">
): JiraIssueSummary {
  return {
    id: overrides.id ?? `id-${overrides.key}`,
    summary: overrides.summary ?? `Summary for ${overrides.key}`,
    description: overrides.description ?? "",
    status: overrides.status ?? "Approved",
    issueType: overrides.issueType ?? "Task",
    labels: overrides.labels ?? [],
    role: overrides.role ?? "req",
    linkedKeys: overrides.linkedKeys ?? [],
    reporterAccountId: overrides.reporterAccountId ?? "acc-author",
    ...overrides,
  };
}

function makeSampleReport(
  overrides?: Partial<ReleaseReadinessReport>
): ReleaseReadinessReport {
  const need = makeIssue({
    key: "MED-1",
    role: "need",
    summary: "User need: accurate basal rate",
  });
  const req = makeIssue({
    key: "MED-2",
    role: "req",
    summary: "Req: +/- 2% delivery accuracy",
  });
  const risk = makeIssue({
    key: "MED-3",
    role: "risk",
    summary: "Risk: over-delivery hazard",
  });
  const test = makeIssue({
    key: "MED-4",
    role: "test",
    summary: "Test: bench flow verification",
  });

  return {
    projectKey: "MED",
    generatedAt: "2026-12-07T16:00:00.000Z",
    score: 75,
    readyToShip: false,
    status: "BLOCKED",
    totalArtifacts: 4,
    compliantArtifacts: 3,
    countsByRole: {
      need: 1,
      req: 1,
      risk: 1,
      test: 1,
      unclassified: 0,
    },
    rows: [
      {
        issue: req,
        role: "req",
        linkedNeeds: [need],
        linkedRequirements: [],
        linkedRisks: [risk],
        linkedTests: [test],
        signatureStatus: "VALID",
        gaps: [],
        compliant: true,
      },
      {
        issue: test,
        role: "test",
        linkedNeeds: [],
        linkedRequirements: [req],
        linkedRisks: [],
        linkedTests: [],
        signatureStatus: "UNSIGNED",
        gaps: [
          {
            id: "MED-4:UNSIGNED_ARTIFACT",
            issueKey: "MED-4",
            issueSummary: test.summary,
            role: "test",
            type: "UNSIGNED_ARTIFACT",
            severity: "HIGH",
            message: "MED-4 has no valid electronic signature.",
            recommendation: "Sign MED-4.",
          },
        ],
        compliant: false,
      },
    ],
    gaps: [
      {
        id: "MED-4:UNSIGNED_ARTIFACT",
        issueKey: "MED-4",
        issueSummary: test.summary,
        role: "test",
        type: "UNSIGNED_ARTIFACT",
        severity: "HIGH",
        message: "MED-4 has no valid electronic signature.",
        recommendation: "Sign MED-4.",
      },
    ],
    criticalGapCount: 0,
    ...overrides,
  };
}

function makeSampleChain(): SignatureRecord[] {
  return [
    {
      id: "sig-1",
      issueKey: "MED-2",
      projectKey: "MED",
      accountId: "acc-qa",
      displayName: "Dr. Elena Vance",
      meaning: "Design Approval",
      reason: "Verified against IEC 62304 Class C specs",
      timestamp: "2026-12-07T15:30:00.000Z",
      contentHash: "a".repeat(64),
      prevChainHash: "GENESIS",
      chainHash: "b".repeat(64),
      sodWarning: false,
    },
    {
      id: "sig-2",
      issueKey: "MED-3",
      projectKey: "MED",
      accountId: "acc-author",
      displayName: "Sam Author",
      meaning: "Risk Assessment",
      reason: "Self-approved under emergency hotfix",
      timestamp: "2026-12-07T15:45:00.000Z",
      contentHash: "c".repeat(64),
      prevChainHash: "b".repeat(64),
      chainHash: "d".repeat(64),
      sodWarning: true,
    },
  ];
}

describe("escapeHtml", () => {
  it("escapes &, <, >, double quotes, and single quotes without double escaping", () => {
    const raw = `<script>alert("xss" & 'test')</script>`;
    expect(escapeHtml(raw)).toBe(
      "&lt;script&gt;alert(&quot;xss&quot; &amp; &#39;test&#39;)&lt;/script&gt;"
    );
  });

  it("returns empty string and plain text intact", () => {
    expect(escapeHtml("")).toBe("");
    expect(escapeHtml("IEC 62304 Class C")).toBe("IEC 62304 Class C");
  });
});

describe("renderDhfHtml", () => {
  it("renders DHF header with regulatory title, score, READY TO SHIP, and VERIFIED chain", () => {
    const report = makeSampleReport({
      score: 100,
      readyToShip: true,
      status: "READY_TO_SHIP",
      compliantArtifacts: 4,
      gaps: [],
    });

    const html = renderDhfHtml({
      projectKey: "MED",
      report,
      auditChain: makeSampleChain(),
      chainValid: true,
      generatedAt: "2026-12-07T16:15:00.000Z",
    });

    expect(html).toContain(
      "FDA 21 CFR Part 11 / IEC 62304 Design History File (DHF)"
    );
    expect(html).toContain("MED");
    expect(html).toContain("2026-12-07T16:15:00.000Z");
    expect(html).toContain("READY TO SHIP");
    expect(html).toContain("100%");
    expect(html).toContain("VERIFIED");
  });

  it("renders RELEASE BLOCKED and BROKEN chain status when blocked and chain is invalid", () => {
    const report = makeSampleReport({
      score: 50,
      readyToShip: false,
      status: "BLOCKED",
    });

    const html = renderDhfHtml({
      projectKey: "MED",
      report,
      auditChain: makeSampleChain(),
      chainValid: false,
    });

    expect(html).toContain("RELEASE BLOCKED");
    expect(html).toContain("50%");
    expect(html).toContain("BROKEN");
    expect(html).toContain("2026-12-07T16:00:00.000Z");
  });

  it("renders Traceability Matrix, Compliance Gaps, and Electronic Signature Audit Ledger tables", () => {
    const report = makeSampleReport();
    const chain = makeSampleChain();

    const html = renderDhfHtml({
      projectKey: "MED",
      report,
      auditChain: chain,
      chainValid: true,
    });

    // Traceability table columns & row data
    expect(html).toContain("User Needs");
    expect(html).toContain("Requirement");
    expect(html).toContain("Risks/FMEA");
    expect(html).toContain("Verification Tests");
    expect(html).toContain("Signature Status");
    expect(html).toContain("Gaps");
    expect(html).toContain("MED-1");
    expect(html).toContain("MED-2");
    expect(html).toContain("MED-3");
    expect(html).toContain("MED-4");
    expect(html).toContain("VALID");
    expect(html).toContain("UNSIGNED");

    // Compliance Gaps summary table
    expect(html).toContain("Severity");
    expect(html).toContain("Issue Key");
    expect(html).toContain("Code");
    expect(html).toContain("Message");
    expect(html).toContain("HIGH");
    expect(html).toContain("UNSIGNED_ARTIFACT");
    expect(html).toContain("MED-4 has no valid electronic signature.");

    // Electronic Signature Audit Ledger table
    expect(html).toContain("Timestamp");
    expect(html).toContain("Signer");
    expect(html).toContain("Meaning");
    expect(html).toContain("Reason");
    expect(html).toContain("SoD Flag");
    expect(html).toContain("Content Hash");
    expect(html).toContain("Chain Hash");
    expect(html).toContain("Dr. Elena Vance");
    expect(html).toContain("Design Approval");
    expect(html).toContain("Verified against IEC 62304 Class C specs");
    expect(html).toContain("a".repeat(64));
    expect(html).toContain("b".repeat(64));
    expect(html).toContain("d".repeat(64));
    expect(html).toContain("SOD WARNING");
  });

  it("escapes untrusted HTML across summaries, reasons, signer names, keys, and gap messages", () => {
    const xssPayload = `<img src=x onerror="alert('xss')" /> & "quote"`;
    const evilIssue = makeIssue({
      key: `MED-<99>`,
      role: "req",
      summary: `Summary ${xssPayload}`,
    });

    const report = makeSampleReport({
      projectKey: `MED"<x>`,
      rows: [
        {
          issue: evilIssue,
          role: "req",
          linkedNeeds: [],
          linkedRequirements: [],
          linkedRisks: [],
          linkedTests: [],
          signatureStatus: "TAMPERED",
          gaps: [
            {
              id: "g1",
              issueKey: evilIssue.key,
              issueSummary: evilIssue.summary,
              role: "req",
              type: "SIGNATURE_TAMPERED",
              severity: "CRITICAL",
              message: `Gap ${xssPayload}`,
              recommendation: "Fix it",
            },
          ],
          compliant: false,
        },
      ],
      gaps: [
        {
          id: "g1",
          issueKey: evilIssue.key,
          issueSummary: evilIssue.summary,
          role: "req",
          type: "SIGNATURE_TAMPERED",
          severity: "CRITICAL",
          message: `Gap ${xssPayload}`,
          recommendation: "Fix it",
        },
      ],
    });

    const chain: SignatureRecord[] = [
      {
        id: "sig-evil",
        issueKey: evilIssue.key,
        projectKey: `MED"<x>`,
        accountId: "acc-1",
        displayName: `<b>Attacker</b>`,
        meaning: "Design Approval",
        reason: `<script>steal()</script>`,
        timestamp: "2026-12-07T16:00:00.000Z",
        contentHash: "e".repeat(64),
        prevChainHash: "GENESIS",
        chainHash: "f".repeat(64),
        sodWarning: false,
      },
    ];

    const html = renderDhfHtml({
      projectKey: `MED"<x>`,
      report,
      auditChain: chain,
      chainValid: true,
    });

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img ");
    expect(html).not.toContain("<b>Attacker</b>");
    expect(html).not.toContain("MED-<99>");
    expect(html).toContain("&lt;script&gt;steal()&lt;/script&gt;");
    expect(html).toContain("&lt;b&gt;Attacker&lt;/b&gt;");
    expect(html).toContain("MED-&lt;99&gt;");
    expect(html).toContain("MED&quot;&lt;x&gt;");
  });

  it("handles empty rows, gaps, and auditChain gracefully and remains Confluence XHTML compatible", () => {
    const emptyReport = makeSampleReport({
      score: 0,
      readyToShip: false,
      totalArtifacts: 0,
      compliantArtifacts: 0,
      rows: [],
      gaps: [],
    });

    const html = renderDhfHtml({
      projectKey: "EMPTY",
      report: emptyReport,
      auditChain: [],
      chainValid: true,
    });

    expect(html).toContain("No regulated artifacts");
    expect(html).toContain("No compliance gaps");
    expect(html).toContain("No electronic signatures");
    // Confluence storage format should not contain <!DOCTYPE> or <script>
    expect(html).not.toMatch(/<!DOCTYPE/i);
    expect(html).not.toMatch(/<script/i);
  });
});
