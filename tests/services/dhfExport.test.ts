import { describe, expect, it, vi } from "vitest";
import { exportDhfReport, renderDhfHtml } from "../../src/core/dhf";
import type { ReleaseReadinessReport, SignatureRecord } from "../../src/types";

function makeReport(): ReleaseReadinessReport {
  return {
    projectKey: "MED",
    generatedAt: "2026-12-07T16:10:00.000Z",
    score: 100,
    readyToShip: true,
    status: "READY_TO_SHIP",
    totalArtifacts: 1,
    compliantArtifacts: 1,
    countsByRole: {
      need: 0,
      req: 1,
      risk: 0,
      test: 0,
      unclassified: 0,
    },
    rows: [],
    gaps: [],
    criticalGapCount: 0,
  };
}

function makeChain(): SignatureRecord[] {
  return [
    {
      id: "sig-1",
      issueKey: "MED-1",
      projectKey: "MED",
      accountId: "acc-qa",
      displayName: "QA Lead",
      meaning: "QA Release",
      reason: "All checks passed",
      timestamp: "2026-12-07T16:05:00.000Z",
      contentHash: "1".repeat(64),
      prevChainHash: "GENESIS",
      chainHash: "2".repeat(64),
      sodWarning: false,
    },
  ];
}

describe("exportDhfReport", () => {
  it("publishes DHF page to the first accessible Confluence space when available", async () => {
    const report = makeReport();
    const auditChain = makeChain();
    const generatedAt = "2026-12-07T16:15:00.000Z";

    const listSpaces = vi.fn().mockResolvedValue([
      { id: "space-101", key: "MEDSPACE", name: "MedTrace Quality" },
      { id: "space-202", key: "OTHER", name: "Other" },
    ]);
    const createDhfPage = vi.fn().mockResolvedValue({
      id: "page-999",
      url: "https://example.atlassian.net/wiki/spaces/MEDSPACE/pages/999",
    });

    const result = await exportDhfReport({
      projectKey: "MED",
      report,
      auditChain,
      chainValid: true,
      generatedAt,
      confluence: { listSpaces, createDhfPage },
    });

    expect(listSpaces).toHaveBeenCalledTimes(1);
    expect(createDhfPage).toHaveBeenCalledTimes(1);
    const [spaceId, title, body] = createDhfPage.mock.calls[0];
    expect(spaceId).toBe("space-101");
    expect(title).toContain("MED");
    expect(body).toBe(
      renderDhfHtml({
        projectKey: "MED",
        report,
        auditChain,
        chainValid: true,
        generatedAt,
      })
    );

    expect(result).toEqual({
      mode: "confluence",
      pageId: "page-999",
      pageUrl: "https://example.atlassian.net/wiki/spaces/MEDSPACE/pages/999",
      spaceKey: "MEDSPACE",
      title,
      exportedAt: generatedAt,
    });
  });

  it("falls back to html_fallback when Confluence returns no spaces", async () => {
    const report = makeReport();
    const auditChain = makeChain();
    const generatedAt = "2026-12-07T16:15:00.000Z";

    const listSpaces = vi.fn().mockResolvedValue([]);
    const createDhfPage = vi.fn();

    const result = await exportDhfReport({
      projectKey: "MED",
      report,
      auditChain,
      chainValid: true,
      generatedAt,
      confluence: { listSpaces, createDhfPage },
    });

    expect(listSpaces).toHaveBeenCalledTimes(1);
    expect(createDhfPage).not.toHaveBeenCalled();
    expect(result.mode).toBe("html_fallback");
    if (result.mode === "html_fallback") {
      expect(result.filename).toBe("MedTrace-DHF-MED.html");
      expect(result.html).toContain(
        "FDA 21 CFR Part 11 / IEC 62304 Design History File (DHF)"
      );
      expect(result.fallbackReason).toBeTruthy();
      expect(result.exportedAt).toBe(generatedAt);
    }
  });

  it("falls back gracefully without throwing when listSpaces fails with 403 Forbidden", async () => {
    const listSpaces = vi
      .fn()
      .mockRejectedValue(
        new Error("Confluence listSpaces failed (403 Forbidden)")
      );
    const createDhfPage = vi.fn();

    const result = await exportDhfReport({
      projectKey: "MED",
      report: makeReport(),
      auditChain: makeChain(),
      chainValid: true,
      confluence: { listSpaces, createDhfPage },
    });

    expect(createDhfPage).not.toHaveBeenCalled();
    expect(result.mode).toBe("html_fallback");
    if (result.mode === "html_fallback") {
      expect(result.filename).toBe("MedTrace-DHF-MED.html");
      expect(result.fallbackReason).toContain("403 Forbidden");
      expect(result.html).toContain("READY TO SHIP");
    }
  });

  it("falls back gracefully without throwing when listSpaces fails with 404 Not Found", async () => {
    const listSpaces = vi
      .fn()
      .mockRejectedValue(
        new Error("Confluence listSpaces failed (404 Not Found)")
      );
    const createDhfPage = vi.fn();

    const result = await exportDhfReport({
      projectKey: "MED",
      report: makeReport(),
      auditChain: makeChain(),
      chainValid: false,
      confluence: { listSpaces, createDhfPage },
    });

    expect(result.mode).toBe("html_fallback");
    if (result.mode === "html_fallback") {
      expect(result.filename).toBe("MedTrace-DHF-MED.html");
      expect(result.fallbackReason).toContain("404 Not Found");
      expect(result.html).toContain("BROKEN");
    }
  });

  it("falls back gracefully without throwing when createDhfPage fails", async () => {
    const listSpaces = vi
      .fn()
      .mockResolvedValue([{ id: "space-1", key: "MED", name: "Med" }]);
    const createDhfPage = vi
      .fn()
      .mockRejectedValue(
        new Error("Confluence createDhfPage(space-1) failed (401 Unauthorized)")
      );

    const result = await exportDhfReport({
      projectKey: "MED",
      report: makeReport(),
      auditChain: makeChain(),
      chainValid: true,
      confluence: { listSpaces, createDhfPage },
    });

    expect(result.mode).toBe("html_fallback");
    if (result.mode === "html_fallback") {
      expect(result.filename).toBe("MedTrace-DHF-MED.html");
      expect(result.fallbackReason).toContain("401 Unauthorized");
      expect(result.html).toContain("QA Lead");
    }
  });
});
