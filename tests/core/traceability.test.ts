import { describe, expect, it } from "vitest";
import {
  buildTraceabilityMatrix,
  classifyIssueRole,
} from "../../src/core/traceability";
import type { JiraIssueSummary, SignatureStatus } from "../../src/types";

function makeIssue(
  overrides: Partial<JiraIssueSummary> & Pick<JiraIssueSummary, "key" | "role">
): JiraIssueSummary {
  const roleLabelMap: Record<string, string[]> = {
    need: ["medtrace-need"],
    req: ["medtrace-req"],
    risk: ["medtrace-risk"],
    test: ["medtrace-test"],
    unclassified: [],
  };

  return {
    id: overrides.id ?? `id-${overrides.key}`,
    summary: overrides.summary ?? `Summary for ${overrides.key}`,
    description: overrides.description ?? `Description for ${overrides.key}`,
    status: overrides.status ?? "In Review",
    issueType: overrides.issueType ?? "Story",
    labels: overrides.labels ?? roleLabelMap[overrides.role] ?? [],
    linkedKeys: overrides.linkedKeys ?? [],
    reporterAccountId: overrides.reporterAccountId ?? "user-reporter",
    ...overrides,
  };
}

describe("classifyIssueRole", () => {
  it("classifies standard medtrace role labels", () => {
    expect(classifyIssueRole(["medtrace-need"])).toBe("need");
    expect(classifyIssueRole(["medtrace-req"])).toBe("req");
    expect(classifyIssueRole(["medtrace-risk"])).toBe("risk");
    expect(classifyIssueRole(["medtrace-test"])).toBe("test");
  });

  it("ignores unrelated labels and extracts the medtrace role label", () => {
    expect(classifyIssueRole(["medtrace-demo", "firmware-v2", "medtrace-req"])).toBe(
      "req"
    );
    expect(classifyIssueRole(["  MEDTRACE-RISK  "])).toBe("risk");
  });

  it("returns unclassified when no medtrace role label is present", () => {
    expect(classifyIssueRole([])).toBe("unclassified");
    expect(classifyIssueRole(["medtrace-demo", "bug", "security"])).toBe(
      "unclassified"
    );
  });
});

describe("buildTraceabilityMatrix", () => {
  it("scores 100 and marks READY_TO_SHIP for a complete signed chain", () => {
    const issues: JiraIssueSummary[] = [
      makeIssue({ key: "MED-1", role: "need", linkedKeys: ["MED-2"] }),
      makeIssue({
        key: "MED-2",
        role: "req",
        linkedKeys: ["MED-1", "MED-3", "MED-4"],
      }),
      makeIssue({ key: "MED-3", role: "risk", linkedKeys: ["MED-2"] }),
      makeIssue({ key: "MED-4", role: "test", linkedKeys: ["MED-2"] }),
    ];

    const signatures: Record<string, SignatureStatus> = {
      "MED-1": "VALID",
      "MED-2": "VALID",
      "MED-3": "VALID",
      "MED-4": "VALID",
    };

    const report = buildTraceabilityMatrix(issues, signatures);

    expect(report.projectKey).toBe("MED");
    expect(report.score).toBe(100);
    expect(report.readyToShip).toBe(true);
    expect(report.status).toBe("READY_TO_SHIP");
    expect(report.totalArtifacts).toBe(4);
    expect(report.compliantArtifacts).toBe(4);
    expect(report.gaps).toEqual([]);
    expect(report.criticalGapCount).toBe(0);
    expect(report.countsByRole).toEqual({
      need: 1,
      req: 1,
      risk: 1,
      test: 1,
      unclassified: 0,
    });

    const reqRow = report.rows.find((r) => r.issue.key === "MED-2");
    expect(reqRow).toBeDefined();
    expect(reqRow?.compliant).toBe(true);
    expect(reqRow?.linkedNeeds.map((i) => i.key)).toEqual(["MED-1"]);
    expect(reqRow?.linkedRisks.map((i) => i.key)).toEqual(["MED-3"]);
    expect(reqRow?.linkedTests.map((i) => i.key)).toEqual(["MED-4"]);
  });

  it("detects MISSING_RISK, MISSING_TEST, MISSING_USER_NEED, and UNSIGNED_ARTIFACT on an orphan requirement", () => {
    const issues: JiraIssueSummary[] = [
      makeIssue({ key: "MED-10", role: "req", linkedKeys: [] }),
    ];

    const report = buildTraceabilityMatrix(issues, {});

    expect(report.score).toBe(0);
    expect(report.readyToShip).toBe(false);
    expect(report.status).toBe("BLOCKED");
    expect(report.totalArtifacts).toBe(1);
    expect(report.compliantArtifacts).toBe(0);

    const gapTypes = report.gaps.map((g) => g.type);
    expect(gapTypes).toContain("MISSING_RISK");
    expect(gapTypes).toContain("MISSING_TEST");
    expect(gapTypes).toContain("MISSING_USER_NEED");
    expect(gapTypes).toContain("UNSIGNED_ARTIFACT");
  });

  it("does not allow a sibling requirement's risk/test to mask an orphan requirement linked to the same user need", () => {
    const issues: JiraIssueSummary[] = [
      makeIssue({
        key: "MED-1",
        role: "need",
        linkedKeys: ["MED-2", "MED-3"],
      }),
      makeIssue({
        key: "MED-2",
        role: "req",
        linkedKeys: ["MED-1", "MED-4", "MED-5"],
      }),
      makeIssue({ key: "MED-3", role: "req", linkedKeys: ["MED-1"] }),
      makeIssue({ key: "MED-4", role: "risk", linkedKeys: ["MED-2"] }),
      makeIssue({ key: "MED-5", role: "test", linkedKeys: ["MED-2"] }),
    ];

    const signatures: Record<string, SignatureStatus> = {
      "MED-1": "VALID",
      "MED-2": "VALID",
      "MED-3": "UNSIGNED",
      "MED-4": "VALID",
      "MED-5": "VALID",
    };

    const report = buildTraceabilityMatrix(issues, signatures);

    expect(report.readyToShip).toBe(false);
    expect(report.status).toBe("BLOCKED");

    const orphanRow = report.rows.find((r) => r.issue.key === "MED-3");
    expect(orphanRow?.compliant).toBe(false);
    expect(orphanRow?.linkedNeeds.map((i) => i.key)).toEqual(["MED-1"]);
    expect(orphanRow?.linkedRisks).toEqual([]);
    expect(orphanRow?.linkedTests).toEqual([]);
    expect(orphanRow?.gaps.map((g) => g.type)).toEqual(
      expect.arrayContaining([
        "MISSING_RISK",
        "MISSING_TEST",
        "UNSIGNED_ARTIFACT",
      ])
    );
    expect(orphanRow?.gaps.map((g) => g.type)).not.toContain(
      "MISSING_USER_NEED"
    );
  });

  it("flags TAMPERED signatures as CRITICAL SIGNATURE_TAMPERED and blocks release", () => {
    const issues: JiraIssueSummary[] = [
      makeIssue({ key: "MED-1", role: "need", linkedKeys: ["MED-2"] }),
      makeIssue({
        key: "MED-2",
        role: "req",
        linkedKeys: ["MED-1", "MED-3", "MED-4"],
      }),
      makeIssue({ key: "MED-3", role: "risk", linkedKeys: ["MED-2"] }),
      makeIssue({ key: "MED-4", role: "test", linkedKeys: ["MED-2"] }),
    ];

    const signatures: Record<string, SignatureStatus> = {
      "MED-1": "VALID",
      "MED-2": "TAMPERED",
      "MED-3": "VALID",
      "MED-4": "VALID",
    };

    const report = buildTraceabilityMatrix(issues, signatures);

    expect(report.readyToShip).toBe(false);
    expect(report.status).toBe("BLOCKED");
    expect(report.criticalGapCount).toBe(1);
    expect(report.score).toBe(75);
    expect(report.gaps).toHaveLength(1);
    expect(report.gaps[0]).toMatchObject({
      issueKey: "MED-2",
      type: "SIGNATURE_TAMPERED",
      severity: "CRITICAL",
    });

    const reqRow = report.rows.find((r) => r.issue.key === "MED-2");
    expect(reqRow?.compliant).toBe(false);
    expect(reqRow?.signatureStatus).toBe("TAMPERED");
  });

  it("terminates cleanly on cyclic Jira issue links with no duplicate rows or gaps", () => {
    const issues: JiraIssueSummary[] = [
      makeIssue({ key: "NEED-1", role: "need", linkedKeys: ["REQ-1"] }),
      makeIssue({
        key: "REQ-1",
        role: "req",
        linkedKeys: ["NEED-1", "RISK-1", "REQ-1"],
      }),
      makeIssue({ key: "RISK-1", role: "risk", linkedKeys: ["REQ-1", "NEED-1"] }),
    ];

    const signatures: Record<string, SignatureStatus> = {
      "NEED-1": "VALID",
      "REQ-1": "VALID",
      "RISK-1": "VALID",
    };

    const report = buildTraceabilityMatrix(issues, signatures);

    expect(report.rows).toHaveLength(3);
    expect(report.rows.map((r) => r.issue.key)).toEqual([
      "NEED-1",
      "REQ-1",
      "RISK-1",
    ]);

    const reqRow = report.rows.find((r) => r.issue.key === "REQ-1");
    expect(reqRow?.linkedNeeds.map((i) => i.key)).toEqual(["NEED-1"]);
    expect(reqRow?.linkedRisks.map((i) => i.key)).toEqual(["RISK-1"]);
    expect(reqRow?.linkedTests).toEqual([]);
    expect(reqRow?.gaps.map((g) => g.type)).toEqual(["MISSING_TEST"]);

    // Ensure no duplicate gap entries across the report
    const gapIds = report.gaps.map((g) => g.id);
    expect(new Set(gapIds).size).toBe(gapIds.length);
  });

  it("handles empty projects and unclassified Jira issues safely", () => {
    const emptyReport = buildTraceabilityMatrix([], {});
    expect(emptyReport.score).toBe(0);
    expect(emptyReport.readyToShip).toBe(false);
    expect(emptyReport.status).toBe("BLOCKED");
    expect(emptyReport.totalArtifacts).toBe(0);

    const unclassifiedOnly = buildTraceabilityMatrix(
      [makeIssue({ key: "MED-99", role: "unclassified", labels: ["chore"] })],
      {}
    );
    expect(unclassifiedOnly.totalArtifacts).toBe(0);
    expect(unclassifiedOnly.rows).toEqual([]);
    expect(unclassifiedOnly.countsByRole.unclassified).toBe(1);
    expect(unclassifiedOnly.readyToShip).toBe(false);
  });

  it("reports MISSING_REQUIREMENT for orphan need, risk, and test issues", () => {
    const issues: JiraIssueSummary[] = [
      makeIssue({ key: "MED-1", role: "need", linkedKeys: [] }),
      makeIssue({ key: "MED-2", role: "risk", linkedKeys: [] }),
      makeIssue({ key: "MED-3", role: "test", linkedKeys: [] }),
    ];
    const signatures: Record<string, SignatureStatus> = {
      "MED-1": "VALID",
      "MED-2": "VALID",
      "MED-3": "VALID",
    };

    const report = buildTraceabilityMatrix(issues, signatures);

    expect(report.readyToShip).toBe(false);
    expect(report.gaps).toHaveLength(3);
    expect(report.gaps.every((g) => g.type === "MISSING_REQUIREMENT")).toBe(
      true
    );
  });

  it("resolves unidirectional links symmetrically and sorts gaps by severity", () => {
    const issues: JiraIssueSummary[] = [
      makeIssue({ key: "MED-1", role: "need", linkedKeys: ["MED-2"] }),
      makeIssue({ key: "MED-2", role: "req", linkedKeys: ["MED-3"] }),
      makeIssue({ key: "MED-3", role: "risk", linkedKeys: ["MED-4"] }),
      makeIssue({ key: "MED-4", role: "test", linkedKeys: [] }),
    ];

    const signatures: Record<string, SignatureStatus> = {
      "MED-1": "VALID",
      "MED-2": "VALID",
      "MED-3": "VALID",
      "MED-4": "VALID",
    };

    const passingReport = buildTraceabilityMatrix(issues, signatures);
    expect(passingReport.score).toBe(100);
    expect(passingReport.readyToShip).toBe(true);

    const mixedReport = buildTraceabilityMatrix(
      [
        makeIssue({ key: "MED-1", role: "need", linkedKeys: [] }),
        makeIssue({ key: "MED-2", role: "req", linkedKeys: ["MED-1"] }),
        makeIssue({ key: "MED-3", role: "risk", linkedKeys: [] }),
      ],
      { "MED-1": "TAMPERED", "MED-2": "UNSIGNED", "MED-3": "VALID" }
    );

    expect(mixedReport.gaps[0].severity).toBe("CRITICAL");
    expect(mixedReport.gaps[0].type).toBe("SIGNATURE_TAMPERED");
    const severities = mixedReport.gaps.map((g) => g.severity);
    expect(severities).toEqual(["CRITICAL", "HIGH", "HIGH", "HIGH", "MEDIUM"]);
  });
});
