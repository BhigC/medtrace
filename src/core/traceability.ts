import {
  ArtifactRole,
  ComplianceGap,
  ComplianceGapType,
  GapSeverity,
  JiraIssueSummary,
  ROLE_LABELS,
  ReleaseReadinessReport,
  SignatureStatus,
  TraceabilityRow,
} from "../types";

const ROLE_ORDER: Array<Exclude<ArtifactRole, "unclassified">> = [
  "need",
  "req",
  "risk",
  "test",
];

const SEVERITY_RANK: Record<GapSeverity, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

interface LinkedArtifacts {
  linkedNeeds: JiraIssueSummary[];
  linkedRequirements: JiraIssueSummary[];
  linkedRisks: JiraIssueSummary[];
  linkedTests: JiraIssueSummary[];
}

export interface TraceabilityOptions {
  projectKey?: string;
  generatedAt?: string;
}

/**
 * Classifies a Jira issue into a MedTrace regulatory artifact role using its labels.
 */
export function classifyIssueRole(labels: string[]): ArtifactRole {
  const normalized = new Set(labels.map((label) => label.trim().toLowerCase()));
  for (const role of ROLE_ORDER) {
    if (normalized.has(ROLE_LABELS[role])) {
      return role;
    }
  }
  return "unclassified";
}

function resolveRole(issue: JiraIssueSummary): ArtifactRole {
  const fromLabels = classifyIssueRole(issue.labels);
  return fromLabels !== "unclassified" ? fromLabels : issue.role;
}

function buildAdjacencyGraph(
  issueByKey: Map<string, JiraIssueSummary>
): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const key of issueByKey.keys()) {
    adj.set(key, new Set<string>());
  }

  for (const issue of issueByKey.values()) {
    for (const targetKey of issue.linkedKeys) {
      if (targetKey === issue.key || !issueByKey.has(targetKey)) {
        continue;
      }
      adj.get(issue.key)!.add(targetKey);
      adj.get(targetKey)!.add(issue.key);
    }
  }

  return adj;
}

function shouldTraverseThrough(
  rootRole: ArtifactRole,
  neighborRole: ArtifactRole
): boolean {
  if (rootRole === "need") {
    return (
      neighborRole === "req" ||
      neighborRole === "risk" ||
      neighborRole === "test"
    );
  }
  if (rootRole === "req" || rootRole === "risk" || rootRole === "test") {
    return neighborRole === "risk" || neighborRole === "test";
  }
  return false;
}

function collectLinkedArtifacts(
  root: JiraIssueSummary,
  issueByKey: Map<string, JiraIssueSummary>,
  adj: Map<string, Set<string>>
): LinkedArtifacts {
  const linkedNeeds: JiraIssueSummary[] = [];
  const linkedRequirements: JiraIssueSummary[] = [];
  const linkedRisks: JiraIssueSummary[] = [];
  const linkedTests: JiraIssueSummary[] = [];

  const visited = new Set<string>([root.key]);
  const queue: string[] = [root.key];

  while (queue.length > 0) {
    const currentKey = queue.shift()!;
    const currentIssue = issueByKey.get(currentKey)!;

    if (currentKey !== root.key) {
      if (currentIssue.role === "need") linkedNeeds.push(currentIssue);
      else if (currentIssue.role === "req")
        linkedRequirements.push(currentIssue);
      else if (currentIssue.role === "risk") linkedRisks.push(currentIssue);
      else if (currentIssue.role === "test") linkedTests.push(currentIssue);
    }

    const canExpand =
      currentKey === root.key ||
      shouldTraverseThrough(root.role, currentIssue.role);
    if (!canExpand) {
      continue;
    }

    for (const neighborKey of adj.get(currentKey) ?? []) {
      if (!visited.has(neighborKey)) {
        visited.add(neighborKey);
        queue.push(neighborKey);
      }
    }
  }

  return { linkedNeeds, linkedRequirements, linkedRisks, linkedTests };
}

function makeGap(
  issue: JiraIssueSummary,
  type: ComplianceGapType,
  severity: GapSeverity,
  message: string,
  recommendation: string
): ComplianceGap {
  return {
    id: `${issue.key}:${type}`,
    issueKey: issue.key,
    issueSummary: issue.summary,
    role: issue.role,
    type,
    severity,
    message,
    recommendation,
  };
}

function evaluateIssueGaps(
  issue: JiraIssueSummary,
  linked: LinkedArtifacts,
  signatureStatus: SignatureStatus
): ComplianceGap[] {
  const gaps: ComplianceGap[] = [];

  if (issue.role === "need" && linked.linkedRequirements.length === 0) {
    gaps.push(
      makeGap(
        issue,
        "MISSING_REQUIREMENT",
        "MEDIUM",
        `User Need ${issue.key} has no linked Software Requirement.`,
        `Link at least one medtrace-req issue to ${issue.key} to establish design input traceability.`
      )
    );
  }

  if (issue.role === "req") {
    if (linked.linkedNeeds.length === 0) {
      gaps.push(
        makeGap(
          issue,
          "MISSING_USER_NEED",
          "MEDIUM",
          `Requirement ${issue.key} is not linked to an upstream User Need.`,
          `Link ${issue.key} to a medtrace-need issue to prove clinical/user origin.`
        )
      );
    }
    if (linked.linkedRisks.length === 0) {
      gaps.push(
        makeGap(
          issue,
          "MISSING_RISK",
          "HIGH",
          `Requirement ${issue.key} lacks a linked Risk / FMEA analysis.`,
          `Create or link a medtrace-risk issue assessing hazards for ${issue.key}.`
        )
      );
    }
    if (linked.linkedTests.length === 0) {
      gaps.push(
        makeGap(
          issue,
          "MISSING_TEST",
          "HIGH",
          `Requirement ${issue.key} has no linked Verification Test.`,
          `Create or link a medtrace-test issue verifying ${issue.key}.`
        )
      );
    }
  }

  if (
    (issue.role === "risk" || issue.role === "test") &&
    linked.linkedRequirements.length === 0
  ) {
    const label = issue.role === "risk" ? "Risk / FMEA" : "Verification Test";
    gaps.push(
      makeGap(
        issue,
        "MISSING_REQUIREMENT",
        "MEDIUM",
        `${label} ${issue.key} is not linked to any Software Requirement.`,
        `Link ${issue.key} to the medtrace-req issue it addresses.`
      )
    );
  }

  if (signatureStatus === "TAMPERED") {
    gaps.push(
      makeGap(
        issue,
        "SIGNATURE_TAMPERED",
        "CRITICAL",
        `Electronic signature for ${issue.key} is invalidated because content or links changed after signing.`,
        `Audit recent changes to ${issue.key} and capture a fresh 21 CFR Part 11 electronic signature.`
      )
    );
  } else if (signatureStatus === "UNSIGNED") {
    gaps.push(
      makeGap(
        issue,
        "UNSIGNED_ARTIFACT",
        "HIGH",
        `${issue.key} has no valid electronic signature.`,
        `Open ${issue.key} and record an electronic sign-off in the MedTrace panel.`
      )
    );
  }

  return gaps;
}

function inferProjectKey(issues: JiraIssueSummary[]): string {
  const firstKey = issues[0]?.key;
  if (!firstKey) return "UNKNOWN";
  const dashIndex = firstKey.indexOf("-");
  return dashIndex > 0 ? firstKey.slice(0, dashIndex) : firstKey;
}

/**
 * Builds the end-to-end traceability matrix and evaluates FDA 21 CFR Part 11 / IEC 62304
 * release readiness across all regulated artifacts in a Jira project.
 */
export function buildTraceabilityMatrix(
  issues: JiraIssueSummary[],
  signatureStatuses: Record<string, SignatureStatus>,
  options?: TraceabilityOptions
): ReleaseReadinessReport {
  const issueByKey = new Map<string, JiraIssueSummary>();
  for (const rawIssue of issues) {
    if (!issueByKey.has(rawIssue.key)) {
      issueByKey.set(rawIssue.key, {
        ...rawIssue,
        role: resolveRole(rawIssue),
      });
    }
  }

  const countsByRole: Record<ArtifactRole, number> = {
    need: 0,
    req: 0,
    risk: 0,
    test: 0,
    unclassified: 0,
  };
  for (const issue of issueByKey.values()) {
    countsByRole[issue.role] += 1;
  }

  const adj = buildAdjacencyGraph(issueByKey);
  const rows: TraceabilityRow[] = [];
  const allGaps: ComplianceGap[] = [];

  for (const issue of issueByKey.values()) {
    if (issue.role === "unclassified") {
      continue;
    }

    const linked = collectLinkedArtifacts(issue, issueByKey, adj);
    const signatureStatus: SignatureStatus =
      signatureStatuses[issue.key] ?? "UNSIGNED";
    const rowGaps = evaluateIssueGaps(issue, linked, signatureStatus);

    rows.push({
      issue,
      role: issue.role,
      linkedNeeds: linked.linkedNeeds,
      linkedRequirements: linked.linkedRequirements,
      linkedRisks: linked.linkedRisks,
      linkedTests: linked.linkedTests,
      signatureStatus,
      gaps: rowGaps,
      compliant: rowGaps.length === 0,
    });

    allGaps.push(...rowGaps);
  }

  allGaps.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  const totalArtifacts = rows.length;
  const compliantArtifacts = rows.filter((row) => row.compliant).length;
  const score =
    totalArtifacts === 0
      ? 0
      : Math.round((compliantArtifacts / totalArtifacts) * 100);
  const criticalGapCount = allGaps.filter(
    (gap) => gap.severity === "CRITICAL"
  ).length;
  const readyToShip = totalArtifacts > 0 && allGaps.length === 0;

  return {
    projectKey: options?.projectKey ?? inferProjectKey(issues),
    generatedAt: options?.generatedAt ?? new Date().toISOString(),
    score,
    readyToShip,
    status: readyToShip ? "READY_TO_SHIP" : "BLOCKED",
    totalArtifacts,
    compliantArtifacts,
    countsByRole,
    rows,
    gaps: allGaps,
    criticalGapCount,
  };
}
