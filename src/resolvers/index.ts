import Resolver from "@forge/resolver";
import {
  createSignatureRecord,
  verifyAuditChain,
  verifySignatureIntegrity,
} from "../core/crypto";
import { exportDhfReport, type DhfConfluenceClient } from "../core/dhf";
import { DEMO_LABEL } from "../core/sampleData";
import { buildTraceabilityMatrix } from "../core/traceability";
import { confluenceClient } from "../services/confluenceClient";
import { jiraClient } from "../services/jiraClient";
import {
  seedSampleMedTechProject,
  type SeedSampleProjectResult,
} from "../services/seeder";
import { storageRepo } from "../services/storageRepo";
import type {
  ArtifactRole,
  DhfExportResult,
  HubDataResponse,
  IssueContextResponse,
  JiraIssueSummary,
  ReleaseReadinessReport,
  SignatureRecord,
  SignatureStatus,
} from "../types";

const VALID_ROLES = new Set<ArtifactRole>([
  "need",
  "req",
  "risk",
  "test",
  "unclassified",
]);

interface ForgeExtensionContext {
  extension?: {
    project?: {
      key?: string;
    };
    issue?: {
      key?: string;
    };
  };
}

export interface ProjectComplianceSnapshot {
  projectKey: string;
  issues: JiraIssueSummary[];
  auditChain: SignatureRecord[];
  report: ReleaseReadinessReport;
  chainIntegrity: {
    valid: boolean;
    brokenAtId?: string;
  };
  hasDemoData: boolean;
}

function extractProjectKeyFromIssueKey(issueKey: string): string {
  const dashIndex = issueKey.indexOf("-");
  return dashIndex > 0 ? issueKey.slice(0, dashIndex) : issueKey;
}

function resolveProjectKey(
  payload?: { projectKey?: string },
  context?: ForgeExtensionContext
): string {
  const candidate =
    payload?.projectKey ??
    context?.extension?.project?.key ??
    (context?.extension?.issue?.key
      ? extractProjectKeyFromIssueKey(context.extension.issue.key)
      : undefined);

  const normalized = typeof candidate === "string" ? candidate.trim() : "";
  if (!normalized) {
    throw new Error("A Jira project key is required.");
  }
  return normalized;
}

function resolveIssueKey(
  payload?: { issueKey?: string },
  context?: ForgeExtensionContext
): string {
  const candidate = payload?.issueKey ?? context?.extension?.issue?.key;
  const normalized = typeof candidate === "string" ? candidate.trim() : "";
  if (!normalized) {
    throw new Error("A Jira issue key is required.");
  }
  return normalized;
}

function getLatestSignaturesByIssue(
  auditChain: SignatureRecord[]
): Map<string, SignatureRecord> {
  const latestByIssue = new Map<string, SignatureRecord>();
  for (const record of auditChain) {
    latestByIssue.set(record.issueKey, record);
  }
  return latestByIssue;
}

async function checkConfluenceAvailable(): Promise<boolean> {
  try {
    const spaces = await confluenceClient.listSpaces();
    return spaces.length > 0;
  } catch {
    return false;
  }
}

export function createConfluenceClientForSpace(
  spaceKey?: string
): DhfConfluenceClient {
  const normalized = typeof spaceKey === "string" ? spaceKey.trim() : "";
  if (!normalized) {
    return confluenceClient;
  }

  return {
    async listSpaces() {
      const spaces = await confluenceClient.listSpaces();
      const targetLower = normalized.toLowerCase();
      const matched = spaces.find(
        (space) =>
          space.key.toLowerCase() === targetLower ||
          space.id.toLowerCase() === targetLower
      );
      if (!matched) {
        return spaces;
      }
      return [matched, ...spaces.filter((space) => space.id !== matched.id)];
    },
    createDhfPage: confluenceClient.createDhfPage,
  };
}

/**
 * Loads all Jira issues and the project audit chain, verifies per-issue
 * signature integrity, builds the traceability matrix, and checks chain validity.
 */
export async function evaluateProjectCompliance(
  projectKey: string
): Promise<ProjectComplianceSnapshot> {
  const [issues, auditChain] = await Promise.all([
    jiraClient.getProjectIssues(projectKey),
    storageRepo.getProjectAuditChain(projectKey),
  ]);

  const latestByIssue = getLatestSignaturesByIssue(auditChain);
  const signatureStatuses: Record<string, SignatureStatus> = {};

  for (const issue of issues) {
    const latest = latestByIssue.get(issue.key) ?? null;
    signatureStatuses[issue.key] = verifySignatureIntegrity(issue, latest).status;
  }

  const report = buildTraceabilityMatrix(issues, signatureStatuses, {
    projectKey,
  });
  const chainIntegrity = verifyAuditChain(auditChain);
  const hasDemoData = issues.some((issue) =>
    issue.labels.some((label) => label.trim().toLowerCase() === DEMO_LABEL)
  );

  return {
    projectKey,
    issues,
    auditChain,
    report,
    chainIntegrity,
    hasDemoData,
  };
}

async function fetchLinkedIssues(
  linkedKeys: string[]
): Promise<JiraIssueSummary[]> {
  if (linkedKeys.length === 0) {
    return [];
  }
  const results = await Promise.allSettled(
    linkedKeys.map((key) => jiraClient.getIssue(key))
  );
  const issues: JiraIssueSummary[] = [];
  for (const result of results) {
    if (result.status === "fulfilled") {
      issues.push(result.value);
    }
  }
  return issues;
}

async function buildIssueContext(
  issueKey: string
): Promise<IssueContextResponse> {
  const [issue, signatures, currentUser] = await Promise.all([
    jiraClient.getIssue(issueKey),
    storageRepo.getIssueSignatures(issueKey),
    jiraClient.getCurrentUser(),
  ]);

  const latestSignature =
    signatures.length > 0 ? signatures[signatures.length - 1] : null;
  const verification = verifySignatureIntegrity(issue, latestSignature);
  const linkedIssues = await fetchLinkedIssues(issue.linkedKeys);

  const projectKey = extractProjectKeyFromIssueKey(issue.key);
  const localReport = buildTraceabilityMatrix(
    [issue, ...linkedIssues],
    { [issue.key]: verification.status },
    { projectKey }
  );
  const issueRow = localReport.rows.find((row) => row.issue.key === issue.key);

  const sodWouldTrigger = Boolean(
    currentUser.accountId &&
      issue.reporterAccountId &&
      currentUser.accountId === issue.reporterAccountId
  );

  return {
    issue,
    role: issue.role,
    linkedIssues,
    verification,
    signatures,
    gaps: issueRow?.gaps ?? [],
    currentUser,
    sodWouldTrigger,
  };
}

const resolver = new Resolver();

resolver.define<{ projectKey?: string }, HubDataResponse>(
  "getHubData",
  async ({ payload, context }) => {
    const projectKey = resolveProjectKey(
      payload,
      context as ForgeExtensionContext
    );

    const [snapshot, confluenceAvailable] = await Promise.all([
      evaluateProjectCompliance(projectKey),
      checkConfluenceAvailable(),
    ]);

    return {
      projectKey: snapshot.projectKey,
      report: snapshot.report,
      auditChain: snapshot.auditChain,
      chainIntegrity: snapshot.chainIntegrity,
      hasDemoData: snapshot.hasDemoData,
      confluenceAvailable,
    };
  }
);

resolver.define<{ issueKey?: string }, IssueContextResponse>(
  "getIssueContext",
  async ({ payload, context }) => {
    const issueKey = resolveIssueKey(payload, context as ForgeExtensionContext);
    return buildIssueContext(issueKey);
  }
);

resolver.define<
  { issueKey?: string; role: ArtifactRole },
  IssueContextResponse
>("setArtifactRole", async ({ payload, context }) => {
  const issueKey = resolveIssueKey(payload, context as ForgeExtensionContext);
  const role = payload?.role;

  if (!role || !VALID_ROLES.has(role)) {
    throw new Error(`Invalid MedTrace artifact role: ${String(role)}`);
  }

  await jiraClient.setIssueRoleLabel(issueKey, role);
  return buildIssueContext(issueKey);
});

resolver.define<
  { issueKey?: string; meaning: string; reason: string },
  IssueContextResponse
>("signIssue", async ({ payload, context }) => {
  const extContext = context as ForgeExtensionContext;
  const issueKey = resolveIssueKey(payload, extContext);
  const meaning = typeof payload?.meaning === "string" ? payload.meaning.trim() : "";
  const reason = typeof payload?.reason === "string" ? payload.reason.trim() : "";

  if (!meaning) {
    throw new Error("A signature meaning is required for 21 CFR Part 11 sign-off.");
  }
  if (!reason) {
    throw new Error("A signature reason is required for 21 CFR Part 11 sign-off.");
  }

  const projectKey =
    extContext?.extension?.project?.key ??
    extractProjectKeyFromIssueKey(issueKey);

  const [issue, currentUser, chain] = await Promise.all([
    jiraClient.getIssue(issueKey),
    jiraClient.getCurrentUser(),
    storageRepo.getProjectAuditChain(projectKey),
  ]);

  const prevChainHash = chain.at(-1)?.chainHash ?? "GENESIS";
  const record = createSignatureRecord({
    issue,
    accountId: currentUser.accountId,
    displayName: currentUser.displayName,
    meaning,
    reason,
    prevChainHash,
  });

  await storageRepo.appendSignature(projectKey, record);
  return buildIssueContext(issueKey);
});

resolver.define<{ projectKey?: string }, SeedSampleProjectResult>(
  "seedSampleProject",
  async ({ payload, context }) => {
    const projectKey = resolveProjectKey(
      payload,
      context as ForgeExtensionContext
    );
    return seedSampleMedTechProject(projectKey);
  }
);

resolver.define<{ projectKey?: string; spaceKey?: string }, DhfExportResult>(
  "exportDhf",
  async ({ payload, context }) => {
    const projectKey = resolveProjectKey(
      payload,
      context as ForgeExtensionContext
    );
    const snapshot = await evaluateProjectCompliance(projectKey);

    return exportDhfReport({
      projectKey: snapshot.projectKey,
      report: snapshot.report,
      auditChain: snapshot.auditChain,
      chainValid: snapshot.chainIntegrity.valid,
      confluence: createConfluenceClientForSpace(payload?.spaceKey),
    });
  }
);

export const handler = resolver.getDefinitions();
