import { createHash, randomUUID } from "crypto";
import type {
  JiraIssueSummary,
  SignatureRecord,
  SignatureVerificationResult,
} from "../types";

const GENESIS_HASH = "GENESIS";

export interface CreateSignatureRecordParams {
  issue: JiraIssueSummary;
  accountId: string;
  displayName: string;
  meaning: string;
  reason: string;
  prevChainHash: string;
  timestamp?: string;
}

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function normalizePrevChainHash(prevChainHash: string): string {
  const trimmed = prevChainHash.trim();
  return trimmed.length > 0 ? trimmed : GENESIS_HASH;
}

function computeChainHash(
  prevChainHash: string,
  contentHash: string,
  accountId: string,
  meaning: string,
  timestamp: string
): string {
  const normalizedPrev = normalizePrevChainHash(prevChainHash);
  return sha256Hex(
    `${normalizedPrev}:${contentHash}:${accountId}:${meaning}:${timestamp}`
  );
}

function extractProjectKey(issueKey: string): string {
  const dashIndex = issueKey.indexOf("-");
  return dashIndex > 0 ? issueKey.slice(0, dashIndex) : issueKey;
}

/**
 * Computes a deterministic SHA-256 hex digest over an issue's regulatory content.
 */
export function computeIssueContentHash(issue: JiraIssueSummary): string {
  const canonical = JSON.stringify({
    key: issue.key,
    summary: issue.summary,
    description: issue.description,
    status: issue.status,
    linkedKeys: [...issue.linkedKeys].sort(),
  });
  return sha256Hex(canonical);
}

/**
 * Creates an immutable 21 CFR Part 11 signature record chained onto prevChainHash
 * and evaluates Segregation of Duties against the issue reporter.
 */
export function createSignatureRecord(
  params: CreateSignatureRecordParams
): SignatureRecord {
  const timestamp = params.timestamp ?? new Date().toISOString();
  const contentHash = computeIssueContentHash(params.issue);
  const prevChainHash = normalizePrevChainHash(params.prevChainHash);
  const chainHash = computeChainHash(
    prevChainHash,
    contentHash,
    params.accountId,
    params.meaning,
    timestamp
  );
  const sodWarning = Boolean(
    params.accountId &&
      params.issue.reporterAccountId &&
      params.accountId === params.issue.reporterAccountId
  );

  return {
    id: randomUUID(),
    issueKey: params.issue.key,
    projectKey: extractProjectKey(params.issue.key),
    accountId: params.accountId,
    displayName: params.displayName,
    meaning: params.meaning,
    reason: params.reason,
    timestamp,
    contentHash,
    prevChainHash,
    chainHash,
    sodWarning,
  };
}

/**
 * Verifies an issue's current content hash and signature chain integrity
 * against its latest stored signature record.
 */
export function verifySignatureIntegrity(
  issue: JiraIssueSummary,
  latestSignature: SignatureRecord | null
): SignatureVerificationResult {
  const currentContentHash = computeIssueContentHash(issue);

  if (!latestSignature) {
    return {
      status: "UNSIGNED",
      currentContentHash,
      latestSignature: null,
      reason: "Artifact has no electronic signature.",
      sodWarning: false,
    };
  }

  if (currentContentHash !== latestSignature.contentHash) {
    return {
      status: "TAMPERED",
      currentContentHash,
      latestSignature,
      reason: `Content hash mismatch (expected ${latestSignature.contentHash}, actual ${currentContentHash}): artifact modified after signing.`,
      sodWarning: latestSignature.sodWarning,
    };
  }

  const expectedChainHash = computeChainHash(
    latestSignature.prevChainHash,
    latestSignature.contentHash,
    latestSignature.accountId,
    latestSignature.meaning,
    latestSignature.timestamp
  );

  if (latestSignature.chainHash !== expectedChainHash) {
    return {
      status: "TAMPERED",
      currentContentHash,
      latestSignature,
      reason: `Signature chain hash mismatch (expected ${expectedChainHash}, actual ${latestSignature.chainHash}).`,
      sodWarning: latestSignature.sodWarning,
    };
  }

  return {
    status: "VALID",
    currentContentHash,
    latestSignature,
    sodWarning: latestSignature.sodWarning,
  };
}

/**
 * Verifies the cryptographic integrity and sequential linkage of an ordered
 * audit trail of signature records from genesis onward.
 */
export function verifyAuditChain(records: SignatureRecord[]): {
  valid: boolean;
  brokenAtId?: string;
} {
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    const expectedPrev = i === 0 ? GENESIS_HASH : records[i - 1].chainHash;

    if (normalizePrevChainHash(record.prevChainHash) !== expectedPrev) {
      return { valid: false, brokenAtId: record.id };
    }

    const expectedChainHash = computeChainHash(
      record.prevChainHash,
      record.contentHash,
      record.accountId,
      record.meaning,
      record.timestamp
    );

    if (record.chainHash !== expectedChainHash) {
      return { valid: false, brokenAtId: record.id };
    }
  }

  return { valid: true };
}
