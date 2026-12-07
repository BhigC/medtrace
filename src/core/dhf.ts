import { confluenceClient } from "../services/confluenceClient";
import type {
  ArtifactRole,
  ComplianceGap,
  DhfExportResult,
  GapSeverity,
  JiraIssueSummary,
  ReleaseReadinessReport,
  SignatureRecord,
  SignatureStatus,
  TraceabilityRow,
} from "../types";

export interface RenderDhfHtmlParams {
  projectKey: string;
  report: ReleaseReadinessReport;
  auditChain: SignatureRecord[];
  chainValid: boolean;
  generatedAt?: string;
}

export type DhfConfluenceClient = Pick<
  typeof confluenceClient,
  "listSpaces" | "createDhfPage"
>;

export interface ExportDhfReportParams extends RenderDhfHtmlParams {
  confluence?: DhfConfluenceClient;
}

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const ROLE_DISPLAY: Record<ArtifactRole, string> = {
  need: "User Need",
  req: "Requirement",
  risk: "Risk / FMEA",
  test: "Verification Test",
  unclassified: "Unclassified",
};

const TABLE_STYLE =
  "width:100%;border-collapse:collapse;margin-top:8px;margin-bottom:24px;font-size:12px;";
const TH_STYLE =
  "text-align:left;padding:8px 10px;border:1px solid #d0d7de;background-color:#f6f8fa;font-weight:600;color:#1f2328;";
const TD_STYLE =
  "padding:8px 10px;border:1px solid #d0d7de;vertical-align:top;color:#1f2328;";
const CODE_STYLE =
  "font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:11px;word-break:break-all;";

/**
 * Escapes &, <, >, ", and ' for safe embedding in XHTML and Confluence storage format.
 */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char]);
}

function renderBadge(label: string, bg: string, fg: string): string {
  return `<span style="display:inline-block;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:600;background-color:${bg};color:${fg};">${escapeHtml(label)}</span>`;
}

function renderSignatureBadge(status: SignatureStatus): string {
  if (status === "VALID") {
    return renderBadge("VALID", "#dafbe1", "#1a7f37");
  }
  if (status === "TAMPERED") {
    return renderBadge("TAMPERED", "#ffebe9", "#cf222e");
  }
  return renderBadge("UNSIGNED", "#fff8c5", "#9a6700");
}

function renderSeverityBadge(severity: GapSeverity): string {
  if (severity === "CRITICAL") {
    return renderBadge(severity, "#ffebe9", "#cf222e");
  }
  if (severity === "HIGH") {
    return renderBadge(severity, "#fff1e5", "#bc4c00");
  }
  if (severity === "MEDIUM") {
    return renderBadge(severity, "#fff8c5", "#9a6700");
  }
  return renderBadge(severity, "#eaeef2", "#57606a");
}

function formatLinkedIssues(issues: JiraIssueSummary[]): string {
  if (issues.length === 0) {
    return `<span style="color:#6e7781;">-</span>`;
  }
  return issues
    .map(
      (issue) =>
        `<div><strong>${escapeHtml(issue.key)}</strong>: ${escapeHtml(issue.summary)}</div>`
    )
    .join("");
}

function formatRowGaps(gaps: ComplianceGap[]): string {
  if (gaps.length === 0) {
    return renderBadge("NONE", "#dafbe1", "#1a7f37");
  }
  return gaps
    .map(
      (gap) =>
        `<div style="margin-bottom:4px;">${renderSeverityBadge(gap.severity)} <span>${escapeHtml(gap.type)}: ${escapeHtml(gap.message)}</span></div>`
    )
    .join("");
}

function renderTraceabilityRows(rows: TraceabilityRow[]): string {
  if (rows.length === 0) {
    return `<tr><td colspan="8" style="${TD_STYLE}text-align:center;color:#6e7781;">No regulated artifacts found.</td></tr>`;
  }

  return rows
    .map((row) => {
      const artifactCell = `<strong>${escapeHtml(row.issue.key)}</strong><div>${escapeHtml(row.issue.summary)}</div>`;
      return `<tr>
<td style="${TD_STYLE}">${artifactCell}</td>
<td style="${TD_STYLE}">${escapeHtml(ROLE_DISPLAY[row.role])}</td>
<td style="${TD_STYLE}">${formatLinkedIssues(row.linkedNeeds)}</td>
<td style="${TD_STYLE}">${formatLinkedIssues(row.linkedRequirements)}</td>
<td style="${TD_STYLE}">${formatLinkedIssues(row.linkedRisks)}</td>
<td style="${TD_STYLE}">${formatLinkedIssues(row.linkedTests)}</td>
<td style="${TD_STYLE}">${renderSignatureBadge(row.signatureStatus)}</td>
<td style="${TD_STYLE}">${formatRowGaps(row.gaps)}</td>
</tr>`;
    })
    .join("");
}

function renderGapRows(gaps: ComplianceGap[]): string {
  if (gaps.length === 0) {
    return `<tr><td colspan="4" style="${TD_STYLE}text-align:center;color:#1a7f37;">No compliance gaps detected.</td></tr>`;
  }

  return gaps
    .map(
      (gap) => `<tr>
<td style="${TD_STYLE}">${renderSeverityBadge(gap.severity)}</td>
<td style="${TD_STYLE}"><strong>${escapeHtml(gap.issueKey)}</strong></td>
<td style="${TD_STYLE}"><code>${escapeHtml(gap.type)}</code></td>
<td style="${TD_STYLE}">${escapeHtml(gap.message)}</td>
</tr>`
    )
    .join("");
}

function renderAuditChainRows(auditChain: SignatureRecord[]): string {
  if (auditChain.length === 0) {
    return `<tr><td colspan="8" style="${TD_STYLE}text-align:center;color:#6e7781;">No electronic signatures recorded.</td></tr>`;
  }

  return auditChain
    .map((record) => {
      const sodBadge = record.sodWarning
        ? renderBadge("SOD WARNING", "#fff8c5", "#9a6700")
        : renderBadge("CLEAR", "#dafbe1", "#1a7f37");
      const signer = `${escapeHtml(record.displayName)} (<code style="${CODE_STYLE}">${escapeHtml(record.accountId)}</code>)`;

      return `<tr>
<td style="${TD_STYLE}">${escapeHtml(record.timestamp)}</td>
<td style="${TD_STYLE}"><strong>${escapeHtml(record.issueKey)}</strong></td>
<td style="${TD_STYLE}">${signer}</td>
<td style="${TD_STYLE}">${escapeHtml(record.meaning)}</td>
<td style="${TD_STYLE}">${escapeHtml(record.reason)}</td>
<td style="${TD_STYLE}">${sodBadge}</td>
<td style="${TD_STYLE}"><code style="${CODE_STYLE}">${escapeHtml(record.contentHash)}</code></td>
<td style="${TD_STYLE}"><code style="${CODE_STYLE}">${escapeHtml(record.chainHash)}</code></td>
</tr>`;
    })
    .join("");
}

/**
 * Renders an auditor-ready Design History File (DHF) as clean XHTML compatible
 * with both standalone printable HTML documents and Confluence storage format.
 */
export function renderDhfHtml(params: RenderDhfHtmlParams): string {
  const timestamp = params.generatedAt ?? params.report.generatedAt;
  const readinessLabel = params.report.readyToShip
    ? "READY TO SHIP"
    : "RELEASE BLOCKED";
  const readinessBadge = params.report.readyToShip
    ? renderBadge(readinessLabel, "#dafbe1", "#1a7f37")
    : renderBadge(readinessLabel, "#ffebe9", "#cf222e");
  const chainLabel = params.chainValid ? "VERIFIED" : "BROKEN";
  const chainBadge = params.chainValid
    ? renderBadge(chainLabel, "#dafbe1", "#1a7f37")
    : renderBadge(chainLabel, "#ffebe9", "#cf222e");

  return `<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif;color:#1f2328;line-height:1.5;max-width:1200px;margin:0 auto;padding:16px;">
<div style="border-bottom:2px solid #0969da;padding-bottom:12px;margin-bottom:20px;">
<h1 style="margin:0 0 8px 0;font-size:20px;color:#0a3069;">FDA 21 CFR Part 11 / IEC 62304 Design History File (DHF)</h1>
<table style="width:100%;border-collapse:collapse;font-size:13px;">
<tbody>
<tr>
<td style="padding:4px 12px 4px 0;"><strong>Project Key:</strong> ${escapeHtml(params.projectKey)}</td>
<td style="padding:4px 12px 4px 0;"><strong>Generated Timestamp:</strong> ${escapeHtml(timestamp)}</td>
<td style="padding:4px 0;"><strong>Compliance Score:</strong> ${escapeHtml(String(params.report.score))}% (${escapeHtml(String(params.report.compliantArtifacts))}/${escapeHtml(String(params.report.totalArtifacts))} compliant)</td>
</tr>
<tr>
<td style="padding:4px 12px 4px 0;"><strong>Release Readiness:</strong> ${readinessBadge}</td>
<td style="padding:4px 12px 4px 0;" colspan="2"><strong>Audit Chain Integrity:</strong> ${chainBadge}</td>
</tr>
</tbody>
</table>
</div>

<h2 style="font-size:16px;margin:16px 0 8px 0;color:#1f2328;">1. Traceability Matrix</h2>
<table style="${TABLE_STYLE}">
<thead>
<tr>
<th style="${TH_STYLE}">Artifact</th>
<th style="${TH_STYLE}">Role</th>
<th style="${TH_STYLE}">User Needs</th>
<th style="${TH_STYLE}">Requirement</th>
<th style="${TH_STYLE}">Risks/FMEA</th>
<th style="${TH_STYLE}">Verification Tests</th>
<th style="${TH_STYLE}">Signature Status</th>
<th style="${TH_STYLE}">Gaps</th>
</tr>
</thead>
<tbody>
${renderTraceabilityRows(params.report.rows)}
</tbody>
</table>

<h2 style="font-size:16px;margin:16px 0 8px 0;color:#1f2328;">2. Compliance Gaps Summary</h2>
<table style="${TABLE_STYLE}">
<thead>
<tr>
<th style="${TH_STYLE}">Severity</th>
<th style="${TH_STYLE}">Issue Key</th>
<th style="${TH_STYLE}">Code</th>
<th style="${TH_STYLE}">Message</th>
</tr>
</thead>
<tbody>
${renderGapRows(params.report.gaps)}
</tbody>
</table>

<h2 style="font-size:16px;margin:16px 0 8px 0;color:#1f2328;">3. Electronic Signature Audit Ledger</h2>
<table style="${TABLE_STYLE}">
<thead>
<tr>
<th style="${TH_STYLE}">Timestamp</th>
<th style="${TH_STYLE}">Issue Key</th>
<th style="${TH_STYLE}">Signer</th>
<th style="${TH_STYLE}">Meaning</th>
<th style="${TH_STYLE}">Reason</th>
<th style="${TH_STYLE}">SoD Flag</th>
<th style="${TH_STYLE}">Content Hash</th>
<th style="${TH_STYLE}">Chain Hash</th>
</tr>
</thead>
<tbody>
${renderAuditChainRows(params.auditChain)}
</tbody>
</table>
</div>`;
}

/**
 * Exports the Design History File (DHF) to Confluence when an accessible space
 * exists, or gracefully falls back to a downloadable standalone HTML export.
 */
export async function exportDhfReport(
  params: ExportDhfReportParams
): Promise<DhfExportResult> {
  const exportedAt = params.generatedAt ?? new Date().toISOString();
  const title = `MedTrace DHF - ${params.projectKey} (${params.generatedAt ?? params.report.generatedAt})`;
  const html = renderDhfHtml({
    projectKey: params.projectKey,
    report: params.report,
    auditChain: params.auditChain,
    chainValid: params.chainValid,
    generatedAt: params.generatedAt,
  });

  const confluence = params.confluence ?? confluenceClient;
  const fallback = (fallbackReason: string): DhfExportResult => ({
    mode: "html_fallback",
    html,
    filename: `MedTrace-DHF-${params.projectKey}.html`,
    title,
    fallbackReason,
    exportedAt,
  });

  try {
    const spaces = await confluence.listSpaces();
    const targetSpace = spaces[0];
    if (!targetSpace || !targetSpace.id) {
      return fallback("No accessible Confluence spaces found.");
    }

    const page = await confluence.createDhfPage(targetSpace.id, title, html);
    return {
      mode: "confluence",
      pageId: page.id,
      pageUrl: page.url,
      spaceKey: targetSpace.key || targetSpace.id,
      title,
      exportedAt,
    };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : String(error || "Confluence export unavailable");
    return fallback(message);
  }
}
