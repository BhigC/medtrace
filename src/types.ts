export type ArtifactRole = "need" | "req" | "risk" | "test" | "unclassified";

export const ROLE_LABELS: Record<Exclude<ArtifactRole, "unclassified">, string> = {
  need: "medtrace-need",
  req: "medtrace-req",
  risk: "medtrace-risk",
  test: "medtrace-test",
};

export const SIGNATURE_MEANINGS = [
  "Design Approval",
  "Risk Assessment",
  "Verification Pass",
  "QA Release",
] as const;

export type SignatureStatus = "VALID" | "TAMPERED" | "UNSIGNED";

export interface JiraIssueSummary {
  key: string;
  id: string;
  summary: string;
  description: string;
  status: string;
  issueType: string;
  labels: string[];
  role: ArtifactRole;
  linkedKeys: string[];
  reporterAccountId: string;
  reporterDisplayName?: string;
  assigneeAccountId?: string;
  assigneeDisplayName?: string;
  updatedAt?: string;
  url?: string;
}

export interface SignatureRecord {
  id: string;
  issueKey: string;
  projectKey: string;
  accountId: string;
  displayName: string;
  meaning: string;
  reason: string;
  timestamp: string;
  contentHash: string;
  prevChainHash: string;
  chainHash: string;
  sodWarning: boolean;
}

export interface SignatureVerificationResult {
  status: SignatureStatus;
  currentContentHash: string;
  latestSignature: SignatureRecord | null;
  reason?: string;
  sodWarning: boolean;
}

export type ComplianceGapType =
  | "MISSING_RISK"
  | "MISSING_TEST"
  | "MISSING_REQUIREMENT"
  | "MISSING_USER_NEED"
  | "UNSIGNED_ARTIFACT"
  | "SIGNATURE_TAMPERED"
  | "SOD_WARNING";

export type GapSeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export interface ComplianceGap {
  id: string;
  issueKey: string;
  issueSummary: string;
  role: ArtifactRole;
  type: ComplianceGapType;
  severity: GapSeverity;
  message: string;
  recommendation: string;
}

export interface TraceabilityRow {
  issue: JiraIssueSummary;
  role: ArtifactRole;
  linkedNeeds: JiraIssueSummary[];
  linkedRequirements: JiraIssueSummary[];
  linkedRisks: JiraIssueSummary[];
  linkedTests: JiraIssueSummary[];
  signatureStatus: SignatureStatus;
  gaps: ComplianceGap[];
  compliant: boolean;
}

export interface ReleaseReadinessReport {
  projectKey: string;
  generatedAt: string;
  score: number;
  readyToShip: boolean;
  status: "READY_TO_SHIP" | "BLOCKED";
  totalArtifacts: number;
  compliantArtifacts: number;
  countsByRole: Record<ArtifactRole, number>;
  rows: TraceabilityRow[];
  gaps: ComplianceGap[];
  criticalGapCount: number;
}

export type DhfExportResult =
  | {
      mode: "confluence";
      pageId: string;
      pageUrl: string;
      spaceKey: string;
      title?: string;
      exportedAt?: string;
    }
  | {
      mode: "html_fallback";
      html: string;
      filename: string;
      title?: string;
      fallbackReason?: string;
      exportedAt?: string;
    };

export interface HubDataResponse {
  projectKey: string;
  report: ReleaseReadinessReport;
  auditChain: SignatureRecord[];
  chainIntegrity: {
    valid: boolean;
    brokenAtId?: string;
  };
  hasDemoData: boolean;
  confluenceAvailable: boolean;
}

export interface IssueContextResponse {
  issue: JiraIssueSummary;
  role: ArtifactRole;
  linkedIssues: JiraIssueSummary[];
  verification: SignatureVerificationResult;
  signatures: SignatureRecord[];
  gaps: ComplianceGap[];
  currentUser: {
    accountId: string;
    displayName: string;
  };
  sodWouldTrigger: boolean;
}
