import { exportDhfReport } from "../core/dhf";
import { jiraClient } from "../services/jiraClient";
import { ROLE_LABELS, type ComplianceGap, type JiraIssueSummary } from "../types";
import {
  createConfluenceClientForSpace,
  evaluateProjectCompliance,
} from "./index";

export interface AuditProjectGapsPayload {
  projectKey?: string;
}

export interface AuditProjectGapsResult {
  projectKey: string;
  readyToShip: boolean;
  status: "READY_TO_SHIP" | "BLOCKED";
  score: number;
  totalArtifacts: number;
  compliantArtifacts: number;
  criticalGapCount: number;
  chainValid: boolean;
  brokenAtId?: string;
  signatureCount: number;
  countsByRole: Record<string, number>;
  gaps: Array<{
    issueKey: string;
    issueSummary: string;
    role: string;
    type: string;
    severity: string;
    message: string;
    recommendation: string;
  }>;
  recommendation: string;
}

export interface CreateComplianceStubsPayload {
  projectKey?: string;
  requirementKey?: string;
  missingRoles?: string;
  createRisk?: boolean;
  createTest?: boolean;
}

export interface CreateComplianceStubsResult {
  projectKey: string;
  requirementKey: string;
  createdKeys: string[];
  created: Array<{
    key: string;
    role: "risk" | "test";
    summary: string;
  }>;
  skipped: string[];
  message: string;
}

export interface ExportDhfActionPayload {
  projectKey?: string;
  spaceKey?: string;
}

export interface ExportDhfActionResult {
  mode: "confluence" | "html_fallback";
  pageUrl: string | null;
  filename: string | null;
  title: string;
  summary: string;
}

function requireNonEmpty(value: unknown, fieldName: string): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) {
    throw new Error(`Missing required parameter: ${fieldName}`);
  }
  return normalized;
}

function buildAuditRecommendation(
  projectKey: string,
  readyToShip: boolean,
  chainValid: boolean,
  totalArtifacts: number,
  gaps: ComplianceGap[]
): string {
  if (!chainValid) {
    return `CRITICAL: Electronic signature audit chain for ${projectKey} failed cryptographic verification. Halt release and investigate tampered records immediately.`;
  }
  if (totalArtifacts === 0) {
    return `No classified MedTrace artifacts found in ${projectKey}. Label issues with medtrace-need, medtrace-req, medtrace-risk, or medtrace-test (or load the sample dataset from the Compliance Hub).`;
  }
  if (readyToShip) {
    return `${projectKey} is READY TO SHIP with 100% traceability coverage and a verified 21 CFR Part 11 signature chain. You can export the Design History File (DHF) now.`;
  }

  const tampered = gaps.filter((g) => g.type === "SIGNATURE_TAMPERED").length;
  const missingRisk = gaps.filter((g) => g.type === "MISSING_RISK").length;
  const missingTest = gaps.filter((g) => g.type === "MISSING_TEST").length;
  const unsigned = gaps.filter((g) => g.type === "UNSIGNED_ARTIFACT").length;

  const actions: string[] = [];
  if (tampered > 0) {
    actions.push(`re-audit and re-sign ${tampered} tampered artifact(s)`);
  }
  if (missingRisk > 0 || missingTest > 0) {
    actions.push(
      `create linked Risk (${missingRisk}) / Verification Test (${missingTest}) stubs for uncovered requirements`
    );
  }
  if (unsigned > 0) {
    actions.push(`capture 21 CFR Part 11 signatures on ${unsigned} unsigned artifact(s)`);
  }
  if (actions.length === 0) {
    actions.push(`resolve ${gaps.length} remaining traceability gap(s)`);
  }

  return `RELEASE BLOCKED for ${projectKey}. Next steps: ${actions.join("; ")}.`;
}

/**
 * Rovo Action: `audit-project-gaps`
 * Evaluates end-to-end traceability and SHA-256 signature chain integrity for a Jira project.
 */
export async function auditProjectGaps(
  payload: AuditProjectGapsPayload
): Promise<AuditProjectGapsResult> {
  const projectKey = requireNonEmpty(payload?.projectKey, "projectKey");
  const snapshot = await evaluateProjectCompliance(projectKey);
  const { report, auditChain, chainIntegrity } = snapshot;

  const readyToShip = report.readyToShip && chainIntegrity.valid;

  return {
    projectKey: snapshot.projectKey,
    readyToShip,
    status: readyToShip ? "READY_TO_SHIP" : "BLOCKED",
    score: report.score,
    totalArtifacts: report.totalArtifacts,
    compliantArtifacts: report.compliantArtifacts,
    criticalGapCount: report.criticalGapCount,
    chainValid: chainIntegrity.valid,
    brokenAtId: chainIntegrity.brokenAtId,
    signatureCount: auditChain.length,
    countsByRole: report.countsByRole,
    gaps: report.gaps.map((gap) => ({
      issueKey: gap.issueKey,
      issueSummary: gap.issueSummary,
      role: gap.role,
      type: gap.type,
      severity: gap.severity,
      message: gap.message,
      recommendation: gap.recommendation,
    })),
    recommendation: buildAuditRecommendation(
      snapshot.projectKey,
      readyToShip,
      chainIntegrity.valid,
      report.totalArtifacts,
      report.gaps
    ),
  };
}

function parseMissingRoles(
  missingRoles?: string
): { risk: boolean; test: boolean } | null {
  if (typeof missingRoles !== "string" || missingRoles.trim().length === 0) {
    return null;
  }
  const tokens = new Set(
    missingRoles
      .split(",")
      .map((token) => token.trim().toLowerCase())
      .filter(Boolean)
  );
  return {
    risk: tokens.has("risk") || tokens.has(ROLE_LABELS.risk),
    test: tokens.has("test") || tokens.has(ROLE_LABELS.test),
  };
}

function buildRiskStubDescription(requirement: JiraIssueSummary): string {
  return [
    `ISO 14971 / IEC 62304 Risk & FMEA Analysis Stub for ${requirement.key}`,
    `Linked Requirement: ${requirement.key} — ${requirement.summary}`,
    "",
    "1. Hazard Identification: [Describe potential clinical/device hazard]",
    "2. Sequence of Events & Hazardous Situation: [Describe failure mode]",
    "3. Potential Harm & Severity (1-5): [TBD]",
    "4. Probability of Occurrence (1-5) & Detectability (1-5): [TBD]",
    "5. Initial RPN: [TBD]",
    "6. Risk Control / Software Mitigation: [Describe design control]",
    "7. Residual Risk Acceptability: [TBD]",
    "",
    "Action Required: Complete FMEA fields and record a 21 CFR Part 11 electronic signature in the MedTrace panel.",
  ].join("\n");
}

function buildTestStubDescription(requirement: JiraIssueSummary): string {
  return [
    `IEC 62304 Software System Verification Protocol Stub for ${requirement.key}`,
    `Linked Requirement: ${requirement.key} — ${requirement.summary}`,
    "",
    "1. Verification Objective: [Confirm requirement acceptance criteria]",
    "2. Test Environment & Preconditions: [Hardware/firmware revision, calibration]",
    "3. Test Procedure Steps:",
    "   - Step 1: [TBD]",
    "   - Step 2: [TBD]",
    "4. Expected Results & Pass/Fail Criteria: [TBD]",
    "5. Execution Evidence / Test Logs: [Attach bench/HIL run results]",
    "",
    "Action Required: Execute protocol, record results, and capture a 21 CFR Part 11 electronic signature in the MedTrace panel.",
  ].join("\n");
}

/**
 * Rovo Action: `create-compliance-stubs`
 * Creates missing linked Risk (FMEA) and/or Verification Test stub issues for a requirement.
 */
export async function createComplianceStubs(
  payload: CreateComplianceStubsPayload
): Promise<CreateComplianceStubsResult> {
  const projectKey = requireNonEmpty(payload?.projectKey, "projectKey");
  const requirementKey = requireNonEmpty(
    payload?.requirementKey,
    "requirementKey"
  );

  const requirement = await jiraClient.getIssue(requirementKey);
  const linkedResults = await Promise.allSettled(
    requirement.linkedKeys.map((key) => jiraClient.getIssue(key))
  );
  const linkedIssues: JiraIssueSummary[] = [];
  for (const res of linkedResults) {
    if (res.status === "fulfilled") {
      linkedIssues.push(res.value);
    }
  }

  const hasRisk = linkedIssues.some((issue) => issue.role === "risk");
  const hasTest = linkedIssues.some((issue) => issue.role === "test");

  const parsedRoles = parseMissingRoles(payload?.missingRoles);
  let shouldCreateRisk: boolean;
  let shouldCreateTest: boolean;

  if (parsedRoles) {
    shouldCreateRisk = parsedRoles.risk;
    shouldCreateTest = parsedRoles.test;
  } else if (
    typeof payload?.createRisk === "boolean" ||
    typeof payload?.createTest === "boolean"
  ) {
    shouldCreateRisk = payload.createRisk ?? !hasRisk;
    shouldCreateTest = payload.createTest ?? !hasTest;
  } else {
    shouldCreateRisk = !hasRisk;
    shouldCreateTest = !hasTest;
  }

  const created: Array<{ key: string; role: "risk" | "test"; summary: string }> =
    [];
  const skipped: string[] = [];

  if (shouldCreateRisk) {
    const summary = `[FMEA] Risk Analysis for ${requirement.key}: ${requirement.summary}`;
    const key = await jiraClient.createIssue({
      projectKey,
      summary,
      description: buildRiskStubDescription(requirement),
      labels: [ROLE_LABELS.risk],
    });
    await jiraClient.linkIssues(key, requirement.key, "Relates");
    created.push({ key, role: "risk", summary });
  } else if (hasRisk) {
    skipped.push("risk (already linked)");
  }

  if (shouldCreateTest) {
    const summary = `[VERIFICATION] Test Protocol for ${requirement.key}: ${requirement.summary}`;
    const key = await jiraClient.createIssue({
      projectKey,
      summary,
      description: buildTestStubDescription(requirement),
      labels: [ROLE_LABELS.test],
    });
    await jiraClient.linkIssues(key, requirement.key, "Relates");
    created.push({ key, role: "test", summary });
  } else if (hasTest) {
    skipped.push("test (already linked)");
  }

  const createdKeys = created.map((item) => item.key);
  const message =
    createdKeys.length > 0
      ? `Created ${createdKeys.length} linked compliance stub(s) for ${requirement.key}: ${createdKeys.join(", ")}. Complete their IEC 62304 templates and record 21 CFR Part 11 signatures.`
      : `${requirement.key} already has Risk and Verification Test coverage; no stubs were created.`;

  return {
    projectKey,
    requirementKey: requirement.key,
    createdKeys,
    created,
    skipped,
    message,
  };
}

/**
 * Rovo Action: `export-dhf-report`
 * Exports the Design History File (DHF) to Confluence or returns a concise HTML fallback summary
 * without leaking raw HTML markup into the Rovo chat transcript.
 */
export async function exportDhfAction(
  payload: ExportDhfActionPayload
): Promise<ExportDhfActionResult> {
  const projectKey = requireNonEmpty(payload?.projectKey, "projectKey");
  const snapshot = await evaluateProjectCompliance(projectKey);

  const result = await exportDhfReport({
    projectKey: snapshot.projectKey,
    report: snapshot.report,
    auditChain: snapshot.auditChain,
    chainValid: snapshot.chainIntegrity.valid,
    confluence: createConfluenceClientForSpace(payload?.spaceKey),
  });

  const title =
    result.title ??
    `MedTrace DHF - ${snapshot.projectKey} (${snapshot.report.generatedAt})`;

  if (result.mode === "confluence") {
    return {
      mode: "confluence",
      pageUrl: result.pageUrl,
      filename: null,
      title,
      summary: `Published Design History File "${title}" to Confluence space ${result.spaceKey} (Score: ${snapshot.report.score}%, Status: ${snapshot.report.status}, Audit Chain: ${snapshot.chainIntegrity.valid ? "VERIFIED" : "BROKEN"}). View at: ${result.pageUrl}`,
    };
  }

  return {
    mode: "html_fallback",
    pageUrl: null,
    filename: result.filename,
    title,
    summary: `Confluence export was unavailable (${result.fallbackReason ?? "no accessible space"}). Generated standalone HTML DHF package "${result.filename}" (Score: ${snapshot.report.score}%, Status: ${snapshot.report.status}, Audit Chain: ${snapshot.chainIntegrity.valid ? "VERIFIED" : "BROKEN"}). Open the MedTrace Compliance Hub in Jira to download the full HTML file.`,
  };
}
