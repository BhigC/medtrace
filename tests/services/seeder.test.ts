import { describe, expect, it, vi } from "vitest";
import { DEMO_LABEL, SAMPLE_MEDTECH_DATASET } from "../../src/core/sampleData";
import { buildTraceabilityMatrix } from "../../src/core/traceability";
import {
  seedSampleMedTechProject,
  type SeederJiraClient,
} from "../../src/services/seeder";
import { ROLE_LABELS, type JiraIssueSummary } from "../../src/types";

function makeIssueSummary(
  overrides: Partial<JiraIssueSummary> & Pick<JiraIssueSummary, "key">
): JiraIssueSummary {
  return {
    id: overrides.id ?? `id-${overrides.key}`,
    summary: overrides.summary ?? `Summary for ${overrides.key}`,
    description: overrides.description ?? "",
    status: overrides.status ?? "To Do",
    issueType: overrides.issueType ?? "Task",
    labels: overrides.labels ?? [],
    role: overrides.role ?? "unclassified",
    linkedKeys: overrides.linkedKeys ?? [],
    reporterAccountId: overrides.reporterAccountId ?? "user-1",
    ...overrides,
  };
}

describe("SAMPLE_MEDTECH_DATASET", () => {
  it("defines 12 Smart Insulin Pump Firmware v2.4 artifacts across 4 roles", () => {
    expect(DEMO_LABEL).toBe("medtrace-demo");
    expect(SAMPLE_MEDTECH_DATASET.projectName).toContain("Smart Insulin Pump");
    expect(SAMPLE_MEDTECH_DATASET.safetyClass).toContain("IEC 62304 Class C");

    const artifacts = SAMPLE_MEDTECH_DATASET.artifacts;
    expect(artifacts).toHaveLength(12);

    const byRole = {
      need: artifacts.filter((a) => a.role === "need"),
      req: artifacts.filter((a) => a.role === "req"),
      risk: artifacts.filter((a) => a.role === "risk"),
      test: artifacts.filter((a) => a.role === "test"),
    };

    expect(byRole.need.map((a) => a.id)).toEqual(["UN-1", "UN-2"]);
    expect(byRole.req.map((a) => a.id)).toEqual([
      "REQ-1",
      "REQ-2",
      "REQ-3",
      "REQ-4",
    ]);
    expect(byRole.risk.map((a) => a.id)).toEqual([
      "RISK-1",
      "RISK-2",
      "RISK-3",
    ]);
    expect(byRole.test.map((a) => a.id)).toEqual([
      "TEST-1",
      "TEST-2",
      "TEST-3",
    ]);
  });

  it("produces exactly the 3 intentional compliance gaps out-of-the-box", () => {
    const linkedById = new Map<string, Set<string>>();
    for (const artifact of SAMPLE_MEDTECH_DATASET.artifacts) {
      linkedById.set(artifact.id, new Set<string>());
    }
    for (const link of SAMPLE_MEDTECH_DATASET.links) {
      linkedById.get(link.fromId)?.add(link.toId);
      linkedById.get(link.toId)?.add(link.fromId);
    }

    const issues: JiraIssueSummary[] = SAMPLE_MEDTECH_DATASET.artifacts.map(
      (artifact) => ({
        key: artifact.id,
        id: artifact.id,
        summary: artifact.summary,
        description: artifact.description,
        status: "To Do",
        issueType: "Task",
        labels: [DEMO_LABEL, ROLE_LABELS[artifact.role]],
        role: artifact.role,
        linkedKeys: Array.from(linkedById.get(artifact.id) ?? []),
        reporterAccountId: "seeder",
      })
    );

    const report = buildTraceabilityMatrix(issues, {});

    const structuralGaps = report.gaps.filter(
      (gap) => gap.type !== "UNSIGNED_ARTIFACT"
    );
    expect(structuralGaps.map((g) => `${g.issueKey}:${g.type}`).sort()).toEqual([
      "REQ-3:MISSING_RISK",
      "REQ-4:MISSING_TEST",
    ]);

    const unsignedGaps = report.gaps.filter(
      (gap) => gap.type === "UNSIGNED_ARTIFACT"
    );
    expect(unsignedGaps).toHaveLength(12);
    expect(report.readyToShip).toBe(false);
    expect(report.status).toBe("BLOCKED");
  });
});

describe("seedSampleMedTechProject", () => {
  it("creates 12 issues with role + demo labels and links them via mapped Jira keys", async () => {
    let counter = 0;
    const createdCalls: Array<{
      projectKey: string;
      summary: string;
      description: string;
      labels: string[];
    }> = [];
    const linkCalls: Array<{
      inwardKey: string;
      outwardKey: string;
      typeName?: string;
    }> = [];

    const mockJira: SeederJiraClient = {
      getProjectIssues: vi.fn(async () => [
        makeIssueSummary({
          key: "MED-99",
          labels: ["unrelated"],
        }),
      ]),
      createIssue: vi.fn(async (params) => {
        counter += 1;
        createdCalls.push(params);
        return `MED-${counter}`;
      }),
      linkIssues: vi.fn(async (inwardKey, outwardKey, typeName) => {
        linkCalls.push({ inwardKey, outwardKey, typeName });
      }),
    };

    const result = await seedSampleMedTechProject("MED", mockJira);

    expect(mockJira.getProjectIssues).toHaveBeenCalledTimes(1);
    expect(mockJira.getProjectIssues).toHaveBeenCalledWith("MED");
    expect(result).toEqual({
      alreadySeeded: false,
      createdKeys: Array.from({ length: 12 }, (_, idx) => `MED-${idx + 1}`),
      existingCount: 0,
    });

    expect(createdCalls).toHaveLength(12);
    for (let i = 0; i < SAMPLE_MEDTECH_DATASET.artifacts.length; i += 1) {
      const artifact = SAMPLE_MEDTECH_DATASET.artifacts[i];
      expect(createdCalls[i]).toEqual({
        projectKey: "MED",
        summary: artifact.summary,
        description: artifact.description,
        labels: [DEMO_LABEL, ROLE_LABELS[artifact.role]],
      });
    }

    expect(linkCalls).toHaveLength(SAMPLE_MEDTECH_DATASET.links.length);

    // Map template IDs -> MED-1..MED-12 to verify every link used created Jira keys
    const idToKey = new Map(
      SAMPLE_MEDTECH_DATASET.artifacts.map((a, idx) => [a.id, `MED-${idx + 1}`])
    );
    const expectedLinks = SAMPLE_MEDTECH_DATASET.links.map((link) => ({
      inwardKey: idToKey.get(link.fromId)!,
      outwardKey: idToKey.get(link.toId)!,
      typeName: link.typeName ?? "Relates",
    }));
    expect(linkCalls).toEqual(expectedLinks);
  });

  it("is idempotent and skips creation/linking when medtrace-demo issues already exist", async () => {
    const mockJira: SeederJiraClient = {
      getProjectIssues: vi.fn(async () => [
        makeIssueSummary({
          key: "MED-1",
          labels: ["medtrace-demo", "medtrace-need"],
          role: "need",
        }),
        makeIssueSummary({
          key: "MED-2",
          labels: ["MedTrace-Demo", "medtrace-req"],
          role: "req",
        }),
        makeIssueSummary({
          key: "MED-3",
          labels: ["other-label"],
        }),
      ]),
      createIssue: vi.fn(async () => "MED-100"),
      linkIssues: vi.fn(async () => undefined),
    };

    const result = await seedSampleMedTechProject("MED", mockJira);

    expect(mockJira.getProjectIssues).toHaveBeenCalledTimes(1);
    expect(mockJira.createIssue).not.toHaveBeenCalled();
    expect(mockJira.linkIssues).not.toHaveBeenCalled();
    expect(result).toEqual({
      alreadySeeded: true,
      createdKeys: [],
      existingCount: 2,
    });
  });

  it("rejects an empty projectKey before querying Jira", async () => {
    const mockJira: SeederJiraClient = {
      getProjectIssues: vi.fn(async () => []),
      createIssue: vi.fn(async () => "MED-1"),
      linkIssues: vi.fn(async () => undefined),
    };

    await expect(seedSampleMedTechProject("   ", mockJira)).rejects.toThrow(
      /project key/i
    );
    expect(mockJira.getProjectIssues).not.toHaveBeenCalled();
  });
});
