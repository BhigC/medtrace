import { useMemo, useState } from "react";
import type {
  ArtifactRole,
  GapSeverity,
  JiraIssueSummary,
  SignatureStatus,
  TraceabilityRow,
} from "../types";

export interface TraceabilityMatrixProps {
  rows: TraceabilityRow[];
  seeding: boolean;
  onSeedSample: () => void;
}

type MatrixFilter = "all" | "gaps" | "tampered" | "unsigned";

const ROLE_DISPLAY: Record<ArtifactRole, { label: string; badgeClass: string }> =
  {
    need: { label: "User Need", badgeClass: "role-badge--need" },
    req: { label: "Requirement", badgeClass: "role-badge--req" },
    risk: { label: "Risk / FMEA", badgeClass: "role-badge--risk" },
    test: { label: "Verification Test", badgeClass: "role-badge--test" },
    unclassified: {
      label: "Unclassified",
      badgeClass: "role-badge--unclassified",
    },
  };

const SIGNATURE_DISPLAY: Record<
  SignatureStatus,
  { label: string; pillClass: string }
> = {
  VALID: { label: "VALID", pillClass: "status-pill--valid" },
  TAMPERED: { label: "TAMPERED", pillClass: "status-pill--tampered" },
  UNSIGNED: { label: "UNSIGNED", pillClass: "status-pill--unsigned" },
};

const SEVERITY_CLASS: Record<GapSeverity, string> = {
  CRITICAL: "gap-badge--critical",
  HIGH: "gap-badge--high",
  MEDIUM: "gap-badge--medium",
  LOW: "gap-badge--low",
};

function LinkedChipGroup({
  label,
  items,
  expected,
}: {
  label: string;
  items: JiraIssueSummary[];
  expected?: boolean;
}) {
  if (items.length === 0 && !expected) {
    return null;
  }

  return (
    <div className="link-group">
      <span className="link-group__label">{label}</span>
      {items.length > 0 ? (
        <div className="link-group__chips">
          {items.map((item) =>
            item.url ? (
              <a
                key={item.key}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="issue-chip"
                title={`${item.key}: ${item.summary}`}
              >
                {item.key}
              </a>
            ) : (
              <span
                key={item.key}
                className="issue-chip"
                title={`${item.key}: ${item.summary}`}
              >
                {item.key}
              </span>
            )
          )}
        </div>
      ) : (
        <span className="link-group__missing">Missing</span>
      )}
    </div>
  );
}

export function TraceabilityMatrix({
  rows,
  seeding,
  onSeedSample,
}: TraceabilityMatrixProps) {
  const [activeFilter, setActiveFilter] = useState<MatrixFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const filterCounts = useMemo(
    () => ({
      all: rows.length,
      gaps: rows.filter((row) => row.gaps.length > 0).length,
      tampered: rows.filter((row) => row.signatureStatus === "TAMPERED").length,
      unsigned: rows.filter((row) => row.signatureStatus === "UNSIGNED").length,
    }),
    [rows]
  );

  const filteredRows = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return rows.filter((row) => {
      if (activeFilter === "gaps" && row.gaps.length === 0) {
        return false;
      }
      if (activeFilter === "tampered" && row.signatureStatus !== "TAMPERED") {
        return false;
      }
      if (activeFilter === "unsigned" && row.signatureStatus !== "UNSIGNED") {
        return false;
      }

      if (!query) {
        return true;
      }

      const roleLabel = ROLE_DISPLAY[row.role].label.toLowerCase();
      const linkedKeys = [
        ...row.linkedNeeds,
        ...row.linkedRequirements,
        ...row.linkedRisks,
        ...row.linkedTests,
      ]
        .map((item) => `${item.key} ${item.summary}`.toLowerCase())
        .join(" ");
      const gapText = row.gaps
        .map((gap) => `${gap.severity} ${gap.type} ${gap.message}`.toLowerCase())
        .join(" ");

      return (
        row.issue.key.toLowerCase().includes(query) ||
        row.issue.summary.toLowerCase().includes(query) ||
        row.issue.status.toLowerCase().includes(query) ||
        roleLabel.includes(query) ||
        row.signatureStatus.toLowerCase().includes(query) ||
        linkedKeys.includes(query) ||
        gapText.includes(query)
      );
    });
  }, [rows, activeFilter, searchQuery]);

  if (rows.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-state__badge">TRACEABILITY MATRIX EMPTY</div>
        <h3 className="empty-state__title">
          No MedTrace design-control artifacts found yet
        </h3>
        <p className="empty-state__text">
          Get started immediately by loading the 12-artifact{" "}
          <strong>Smart Insulin Pump Firmware v2.4</strong> sample dataset, or
          classify existing Jira issues with <code>medtrace-need</code>,{" "}
          <code>medtrace-req</code>, <code>medtrace-risk</code>, or{" "}
          <code>medtrace-test</code> via the MedTrace Issue Panel.
        </p>
        <button
          type="button"
          className="btn btn--primary"
          onClick={onSeedSample}
          disabled={seeding}
        >
          {seeding
            ? "Loading Sample MedTech Project..."
            : "Load Sample MedTech Project"}
        </button>
      </div>
    );
  }

  return (
    <div className="panel-section">
      <div className="toolbar">
        <div className="filter-pills" role="group" aria-label="Filter artifacts">
          {(
            [
              { id: "all", label: "All", count: filterCounts.all },
              { id: "gaps", label: "Gaps Only", count: filterCounts.gaps },
              { id: "tampered", label: "Tampered", count: filterCounts.tampered },
              { id: "unsigned", label: "Unsigned", count: filterCounts.unsigned },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              className={`filter-pill ${
                activeFilter === pill.id ? "filter-pill--active" : ""
              } ${
                pill.id === "tampered" && pill.count > 0
                  ? "filter-pill--danger"
                  : ""
              }`}
              onClick={() => setActiveFilter(pill.id)}
            >
              <span>{pill.label}</span>
              <span className="filter-pill__count">{pill.count}</span>
            </button>
          ))}
        </div>

        <div className="search-box">
          <input
            type="search"
            className="search-input"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search key, summary, linked artifact, or gap..."
            aria-label="Search traceability matrix"
          />
        </div>
      </div>

      {filteredRows.length === 0 ? (
        <div className="empty-state empty-state--compact">
          <p className="empty-state__text">
            No artifacts match the current filter or search query.
          </p>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => {
              setActiveFilter("all");
              setSearchQuery("");
            }}
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Artifact</th>
                <th scope="col">Role</th>
                <th scope="col">Linked Traceability Context</th>
                <th scope="col">E-Signature</th>
                <th scope="col">Compliance Gaps</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row) => {
                const roleMeta = ROLE_DISPLAY[row.role];
                const sigMeta = SIGNATURE_DISPLAY[row.signatureStatus];
                const hasLinkedAny =
                  row.linkedNeeds.length > 0 ||
                  row.linkedRequirements.length > 0 ||
                  row.linkedRisks.length > 0 ||
                  row.linkedTests.length > 0;

                return (
                  <tr
                    key={row.issue.key}
                    className={
                      row.signatureStatus === "TAMPERED"
                        ? "data-table__row--tampered"
                        : row.gaps.length > 0
                          ? "data-table__row--gap"
                          : ""
                    }
                  >
                    <td className="cell-artifact">
                      <div className="artifact-header">
                        {row.issue.url ? (
                          <a
                            href={row.issue.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="artifact-key"
                          >
                            {row.issue.key}
                          </a>
                        ) : (
                          <span className="artifact-key">{row.issue.key}</span>
                        )}
                        <span className="jira-status-pill">
                          {row.issue.status}
                        </span>
                      </div>
                      <div className="artifact-summary">
                        {row.issue.summary}
                      </div>
                    </td>

                    <td className="cell-role">
                      <span className={`role-badge ${roleMeta.badgeClass}`}>
                        {roleMeta.label}
                      </span>
                    </td>

                    <td className="cell-links">
                      <div className="link-groups">
                        <LinkedChipGroup
                          label="Needs"
                          items={row.linkedNeeds}
                          expected={row.role === "req"}
                        />
                        <LinkedChipGroup
                          label="Reqs"
                          items={row.linkedRequirements}
                          expected={
                            row.role === "need" ||
                            row.role === "risk" ||
                            row.role === "test"
                          }
                        />
                        <LinkedChipGroup
                          label="Risks"
                          items={row.linkedRisks}
                          expected={row.role === "req"}
                        />
                        <LinkedChipGroup
                          label="Tests"
                          items={row.linkedTests}
                          expected={row.role === "req"}
                        />
                        {!hasLinkedAny && row.role === "unclassified" && (
                          <span className="muted-dash">—</span>
                        )}
                      </div>
                    </td>

                    <td className="cell-signature">
                      <span className={`status-pill ${sigMeta.pillClass}`}>
                        {sigMeta.label}
                      </span>
                    </td>

                    <td className="cell-gaps">
                      {row.gaps.length === 0 ? (
                        <span className="status-pill status-pill--valid">
                          COMPLIANT
                        </span>
                      ) : (
                        <div className="gap-list">
                          {row.gaps.map((gap) => (
                            <div
                              key={gap.id}
                              className={`gap-badge ${SEVERITY_CLASS[gap.severity]}`}
                              title={gap.recommendation}
                            >
                              <span className="gap-badge__severity">
                                {gap.severity}
                              </span>
                              <span className="gap-badge__message">
                                {gap.message}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
