import type {
  DhfExportResult,
  ReleaseReadinessReport,
  SeedSampleProjectResult,
} from "../types";

export interface ReleaseGateBannerProps {
  projectKey: string;
  report: ReleaseReadinessReport;
  hasDemoData: boolean;
  confluenceAvailable: boolean;
  seeding: boolean;
  exporting: boolean;
  refreshing: boolean;
  seedResult: SeedSampleProjectResult | null;
  seedError: string | null;
  exportResult: DhfExportResult | null;
  exportError: string | null;
  onSeedSample: () => void;
  onExportDhf: () => void;
  onDownloadHtmlFallback: (result: Extract<DhfExportResult, { mode: "html_fallback" }>) => void;
  onRefresh: () => void;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function ReleaseGateBanner({
  projectKey,
  report,
  hasDemoData,
  confluenceAvailable,
  seeding,
  exporting,
  refreshing,
  seedResult,
  seedError,
  exportResult,
  exportError,
  onSeedSample,
  onExportDhf,
  onDownloadHtmlFallback,
  onRefresh,
}: ReleaseGateBannerProps) {
  const clampedScore = Math.max(0, Math.min(100, Math.round(report.score)));
  const isReady = report.readyToShip && report.totalArtifacts > 0;
  const gapCount = report.gaps.length;
  const gapLabel = gapCount === 1 ? "1 GAP" : `${gapCount} GAPS`;

  // Circular progress gauge geometry
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (clampedScore / 100) * circumference;

  const statusHeadline =
    report.totalArtifacts === 0
      ? "AWAITING ARTIFACTS"
      : isReady
        ? "READY TO SHIP"
        : `RELEASE BLOCKED — ${gapLabel}`;

  const statusTone =
    report.totalArtifacts === 0
      ? "neutral"
      : isReady
        ? "ready"
        : "blocked";

  return (
    <section
      className={`release-gate release-gate--${statusTone}`}
      aria-label="Release Readiness Gate"
    >
      <div className="release-gate__top">
        <div className="release-gate__status-block">
          <div className="release-gate__eyebrow">
            <span className="eyebrow-tag">FDA 21 CFR PART 11 · IEC 62304</span>
            <span className="eyebrow-sep" aria-hidden="true">
              /
            </span>
            <span className="eyebrow-project">PROJECT {projectKey}</span>
            <span className="eyebrow-sep" aria-hidden="true">
              ·
            </span>
            <span className="eyebrow-updated">
              Evaluated {formatTimestamp(report.generatedAt)}
            </span>
          </div>

          <div className="release-gate__headline-row">
            <span className={`gate-pill gate-pill--${statusTone}`}>
              <span className="gate-pill__dot" aria-hidden="true" />
              {statusHeadline}
            </span>
            {report.criticalGapCount > 0 && (
              <span className="gate-subpill gate-subpill--critical">
                {report.criticalGapCount} Critical{" "}
                {report.criticalGapCount === 1 ? "Finding" : "Findings"}
              </span>
            )}
          </div>

          <p className="release-gate__summary">
            {report.totalArtifacts === 0
              ? "No classified MedTrace artifacts detected in this project yet. Load the 12-artifact Smart Insulin Pump Firmware v2.4 dataset or classify Jira issues to activate the release gate."
              : isReady
                ? `All ${report.totalArtifacts} classified design-control artifacts have complete end-to-end traceability and valid SHA-256 electronic sign-offs.`
                : `${report.compliantArtifacts} of ${report.totalArtifacts} classified artifacts pass all traceability and 21 CFR Part 11 e-signature checks. Resolve open gaps before QA release.`}
          </p>

          <div className="score-bar-wrap" aria-hidden="true">
            <div className="score-bar-track">
              <div
                className={`score-bar-fill score-bar-fill--${statusTone}`}
                style={{ width: `${clampedScore}%` }}
              />
            </div>
            <span className="score-bar-caption">
              Compliance Score: <strong>{clampedScore}%</strong> (
              {report.compliantArtifacts}/{report.totalArtifacts} compliant)
            </span>
          </div>
        </div>

        <div className="release-gate__gauge-panel">
          <div
            className="score-ring"
            role="img"
            aria-label={`Compliance score ${clampedScore} percent`}
          >
            <svg viewBox="0 0 84 84" className="score-ring__svg">
              <circle
                className="score-ring__track"
                cx="42"
                cy="42"
                r={radius}
              />
              <circle
                className={`score-ring__progress score-ring__progress--${statusTone}`}
                cx="42"
                cy="42"
                r={radius}
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
              />
            </svg>
            <div className="score-ring__label">
              <span className="score-ring__value">{clampedScore}%</span>
              <span className="score-ring__unit">SCORE</span>
            </div>
          </div>

          <div className="release-gate__actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={onExportDhf}
              disabled={exporting || seeding}
            >
              {exporting
                ? "Generating DHF..."
                : confluenceAvailable
                  ? "Export DHF Report"
                  : "Export DHF Report (HTML)"}
            </button>

            <button
              type="button"
              className="btn btn--secondary"
              onClick={onSeedSample}
              disabled={seeding || exporting}
              title={
                hasDemoData
                  ? "Sample MedTech dataset is already present in this project"
                  : "Create 12 linked Smart Insulin Pump Firmware v2.4 artifacts"
              }
            >
              {seeding
                ? "Loading Sample Project..."
                : hasDemoData
                  ? "Sample Project Loaded"
                  : "Load Sample MedTech Project"}
            </button>

            <button
              type="button"
              className="btn btn--ghost"
              onClick={onRefresh}
              disabled={refreshing || seeding || exporting}
              aria-label="Refresh compliance data"
            >
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>
      </div>

      <div className="artifact-counters" aria-label="Artifact breakdown">
        <div className="counter-card">
          <span className="counter-card__label">User Needs</span>
          <span className="counter-card__value">{report.countsByRole.need}</span>
          <span className="counter-card__tag">medtrace-need</span>
        </div>
        <div className="counter-card">
          <span className="counter-card__label">Requirements</span>
          <span className="counter-card__value">{report.countsByRole.req}</span>
          <span className="counter-card__tag">medtrace-req</span>
        </div>
        <div className="counter-card">
          <span className="counter-card__label">Risks / FMEA</span>
          <span className="counter-card__value">{report.countsByRole.risk}</span>
          <span className="counter-card__tag">medtrace-risk</span>
        </div>
        <div className="counter-card">
          <span className="counter-card__label">Verification Tests</span>
          <span className="counter-card__value">{report.countsByRole.test}</span>
          <span className="counter-card__tag">medtrace-test</span>
        </div>
      </div>

      {seedResult && (
        <div
          className={`inline-notice ${
            seedResult.alreadySeeded
              ? "inline-notice--info"
              : "inline-notice--success"
          }`}
          role="status"
        >
          {seedResult.alreadySeeded ? (
            <span>
              <strong>Sample dataset already present:</strong>{" "}
              {seedResult.existingCount} MedTrace demo artifacts are already
              loaded in project <code>{projectKey}</code>.
            </span>
          ) : (
            <span>
              <strong>Sample MedTech project loaded:</strong> Created{" "}
              {seedResult.createdKeys.length} linked Smart Insulin Pump
              artifacts (<code>{seedResult.createdKeys[0]}</code> –{" "}
              <code>
                {seedResult.createdKeys[seedResult.createdKeys.length - 1]}
              </code>
              ). Matrix refreshed automatically.
            </span>
          )}
        </div>
      )}

      {seedError && (
        <div className="inline-notice inline-notice--error" role="alert">
          <strong>Sample load failed:</strong> {seedError}
        </div>
      )}

      {exportResult && exportResult.mode === "confluence" && (
        <div className="inline-notice inline-notice--success" role="status">
          <div>
            <strong>DHF published to Confluence:</strong>{" "}
            <span>
              {exportResult.title ?? `Design History File (${projectKey})`} in
              space <code>{exportResult.spaceKey}</code>.
            </span>
          </div>
          <a
            className="inline-notice__link"
            href={exportResult.pageUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open Confluence Page ↗
          </a>
        </div>
      )}

      {exportResult && exportResult.mode === "html_fallback" && (
        <div className="inline-notice inline-notice--success" role="status">
          <div>
            <strong>DHF HTML package downloaded:</strong>{" "}
            <code>{exportResult.filename}</code>
            {exportResult.fallbackReason ? (
              <span className="inline-notice__muted">
                {" "}
                — {exportResult.fallbackReason}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            className="inline-notice__action"
            onClick={() => onDownloadHtmlFallback(exportResult)}
          >
            Download Again
          </button>
        </div>
      )}

      {exportError && (
        <div className="inline-notice inline-notice--error" role="alert">
          <strong>DHF export failed:</strong> {exportError}
        </div>
      )}
    </section>
  );
}
