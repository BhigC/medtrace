import { invoke } from "@forge/bridge";
import { useCallback, useEffect, useState } from "react";
import { AuditLedger } from "./components/AuditLedger";
import { ReleaseGateBanner } from "./components/ReleaseGateBanner";
import { TraceabilityMatrix } from "./components/TraceabilityMatrix";
import type {
  DhfExportResult,
  HubDataResponse,
  SeedSampleProjectResult,
} from "./types";

type ActiveTab = "matrix" | "ledger";

const ROVO_PROMPTS = [
  "Audit this project for FDA 21 CFR Part 11 and IEC 62304 compliance gaps",
  "Create missing Risk and Test compliance stubs for uncovered requirements",
  "Export the Design History File (DHF) report to Confluence",
] as const;

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === "string" && error.trim()) {
    return error;
  }
  return "An unexpected error occurred while communicating with Forge.";
}

function triggerHtmlDownload(filename: string, html: string): void {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyPrompt(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export default function App() {
  const [data, setData] = useState<HubDataResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>("matrix");

  const [seeding, setSeeding] = useState(false);
  const [seedResult, setSeedResult] = useState<SeedSampleProjectResult | null>(
    null
  );
  const [seedError, setSeedError] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<DhfExportResult | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [copiedPromptIndex, setCopiedPromptIndex] = useState<number | null>(
    null
  );

  const fetchHubData = useCallback(async (isInitial: boolean) => {
    if (isInitial) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    setLoadError(null);

    try {
      const response = await invoke<HubDataResponse>("getHubData");
      setData(response);
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchHubData(true);
  }, [fetchHubData]);

  const handleSeedSample = useCallback(async () => {
    setSeeding(true);
    setSeedError(null);
    setSeedResult(null);

    try {
      const result = await invoke<SeedSampleProjectResult>("seedSampleProject");
      setSeedResult(result);
      await fetchHubData(false);
    } catch (error) {
      setSeedError(getErrorMessage(error));
    } finally {
      setSeeding(false);
    }
  }, [fetchHubData]);

  const handleDownloadHtmlFallback = useCallback(
    (result: Extract<DhfExportResult, { mode: "html_fallback" }>) => {
      const fallbackFilename =
        result.filename ||
        `MedTrace-DHF-${data?.projectKey ?? "PROJECT"}.html`;
      triggerHtmlDownload(fallbackFilename, result.html);
    },
    [data?.projectKey]
  );

  const handleExportDhf = useCallback(async () => {
    setExporting(true);
    setExportError(null);
    setExportResult(null);

    try {
      const result = await invoke<DhfExportResult>("exportDhf");
      setExportResult(result);
      if (result.mode === "html_fallback") {
        const filename =
          result.filename ||
          `MedTrace-DHF-${data?.projectKey ?? "PROJECT"}.html`;
        triggerHtmlDownload(filename, result.html);
      }
    } catch (error) {
      setExportError(getErrorMessage(error));
    } finally {
      setExporting(false);
    }
  }, [data?.projectKey]);

  const handleCopyPrompt = useCallback(async (index: number, prompt: string) => {
    const ok = await copyPrompt(prompt);
    if (ok) {
      setCopiedPromptIndex(index);
      window.setTimeout(() => {
        setCopiedPromptIndex((current) => (current === index ? null : current));
      }, 1500);
    }
  }, []);

  return (
    <div className="hub-shell">
      <header className="hub-header">
        <div className="hub-brand">
          <div className="hub-brand__mark" aria-hidden="true">
            MT
          </div>
          <div>
            <h1 className="hub-brand__title">MedTrace Compliance Hub</h1>
            <p className="hub-brand__subtitle">
              Live Design History File (DHF) Traceability &amp; 21 CFR Part 11
              Cryptographic Sign-Off Ledger
            </p>
          </div>
        </div>

        {data && (
          <div className="hub-header__badges">
            <span className="meta-pill">Project: {data.projectKey}</span>
            <span
              className={`meta-pill ${
                data.chainIntegrity.valid
                  ? "meta-pill--ok"
                  : "meta-pill--danger"
              }`}
            >
              {data.chainIntegrity.valid
                ? "SHA-256 Chain Verified"
                : "SHA-256 Chain Broken"}
            </span>
          </div>
        )}
      </header>

      {loading && !data ? (
        <div className="loading-panel" role="status" aria-live="polite">
          <div className="spinner" aria-hidden="true" />
          <p className="loading-panel__text">
            Evaluating project traceability matrix and verifying SHA-256 audit
            chain...
          </p>
        </div>
      ) : loadError && !data ? (
        <div className="error-panel" role="alert">
          <h2 className="error-panel__title">
            Unable to load MedTrace Compliance Hub
          </h2>
          <p className="error-panel__message">{loadError}</p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void fetchHubData(true)}
          >
            Retry
          </button>
        </div>
      ) : data ? (
        <main className="hub-main">
          {loadError && (
            <div className="inline-notice inline-notice--error" role="alert">
              <strong>Refresh failed:</strong> {loadError}
            </div>
          )}

          <ReleaseGateBanner
            projectKey={data.projectKey}
            report={data.report}
            hasDemoData={data.hasDemoData}
            confluenceAvailable={data.confluenceAvailable}
            seeding={seeding}
            exporting={exporting}
            refreshing={refreshing}
            seedResult={seedResult}
            seedError={seedError}
            exportResult={exportResult}
            exportError={exportError}
            onSeedSample={() => void handleSeedSample()}
            onExportDhf={() => void handleExportDhf()}
            onDownloadHtmlFallback={handleDownloadHtmlFallback}
            onRefresh={() => void fetchHubData(false)}
          />

          <aside className="rovo-tip" aria-label="Rovo Auditor quick prompts">
            <div className="rovo-tip__header">
              <span className="rovo-tip__badge">ROVO AUDITOR AGENT</span>
              <span className="rovo-tip__caption">
                Ask <strong>MedTrace Auditor</strong> in Rovo Chat to audit
                gaps, generate stub Risks/Tests, or export DHF reports:
              </span>
            </div>
            <div className="rovo-tip__prompts">
              {ROVO_PROMPTS.map((prompt, index) => (
                <button
                  key={prompt}
                  type="button"
                  className="rovo-prompt-chip"
                  onClick={() => void handleCopyPrompt(index, prompt)}
                  title="Click to copy prompt for Rovo Chat"
                >
                  <span className="rovo-prompt-chip__text">“{prompt}”</span>
                  <span className="rovo-prompt-chip__action">
                    {copiedPromptIndex === index ? "Copied" : "Copy"}
                  </span>
                </button>
              ))}
            </div>
          </aside>

          <section className="workspace-card">
            <div className="tabs" role="tablist" aria-label="Compliance views">
              <button
                type="button"
                role="tab"
                id="tab-matrix"
                aria-selected={activeTab === "matrix"}
                aria-controls="panel-matrix"
                className={`tab-btn ${
                  activeTab === "matrix" ? "tab-btn--active" : ""
                }`}
                onClick={() => setActiveTab("matrix")}
              >
                <span>Traceability Matrix</span>
                <span className="tab-btn__count">{data.report.rows.length}</span>
                {data.report.gaps.length > 0 && (
                  <span className="tab-btn__alert">
                    {data.report.gaps.length} gaps
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                id="tab-ledger"
                aria-selected={activeTab === "ledger"}
                aria-controls="panel-ledger"
                className={`tab-btn ${
                  activeTab === "ledger" ? "tab-btn--active" : ""
                }`}
                onClick={() => setActiveTab("ledger")}
              >
                <span>21 CFR Part 11 Audit Ledger</span>
                <span className="tab-btn__count">{data.auditChain.length}</span>
                <span
                  className={`tab-btn__dot ${
                    data.chainIntegrity.valid
                      ? "tab-btn__dot--ok"
                      : "tab-btn__dot--broken"
                  }`}
                  title={
                    data.chainIntegrity.valid
                      ? "Hash chain verified"
                      : "Hash chain broken"
                  }
                />
              </button>
            </div>

            <div
              id="panel-matrix"
              role="tabpanel"
              aria-labelledby="tab-matrix"
              hidden={activeTab !== "matrix"}
            >
              {activeTab === "matrix" && (
                <TraceabilityMatrix
                  rows={data.report.rows}
                  seeding={seeding}
                  onSeedSample={() => void handleSeedSample()}
                />
              )}
            </div>

            <div
              id="panel-ledger"
              role="tabpanel"
              aria-labelledby="tab-ledger"
              hidden={activeTab !== "ledger"}
            >
              {activeTab === "ledger" && (
                <AuditLedger
                  auditChain={data.auditChain}
                  chainIntegrity={data.chainIntegrity}
                />
              )}
            </div>
          </section>
        </main>
      ) : null}
    </div>
  );
}
