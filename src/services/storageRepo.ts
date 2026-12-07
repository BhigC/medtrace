import { storage } from "@forge/api";
import { SignatureRecord } from "../types";

function issueSigKey(issueKey: string): string {
  return `sig:${issueKey}`;
}

function projectChainKey(projectKey: string): string {
  return `chain:${projectKey}`;
}

function normalizeRecords(value: unknown): SignatureRecord[] {
  return Array.isArray(value) ? (value as SignatureRecord[]) : [];
}

/**
 * Retrieves all electronic signature records stored for a specific Jira issue.
 */
export async function getIssueSignatures(
  issueKey: string
): Promise<SignatureRecord[]> {
  const stored = await storage.get(issueSigKey(issueKey));
  return normalizeRecords(stored);
}

/**
 * Retrieves the append-only project audit chain of electronic signatures.
 */
export async function getProjectAuditChain(
  projectKey: string
): Promise<SignatureRecord[]> {
  const stored = await storage.get(projectChainKey(projectKey));
  return normalizeRecords(stored);
}

/**
 * Appends a signature record to both the issue ledger and the project audit chain.
 */
export async function appendSignature(
  projectKey: string,
  record: SignatureRecord
): Promise<void> {
  const [issueSignatures, projectChain] = await Promise.all([
    getIssueSignatures(record.issueKey),
    getProjectAuditChain(projectKey),
  ]);

  await Promise.all([
    storage.set(issueSigKey(record.issueKey), [...issueSignatures, record]),
    storage.set(projectChainKey(projectKey), [...projectChain, record]),
  ]);
}

export const storageRepo = {
  getIssueSignatures,
  getProjectAuditChain,
  appendSignature,
};
