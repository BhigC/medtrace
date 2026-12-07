import { useState } from "react";
import type { SignatureRecord } from "../types";

export interface AuditLedgerProps {
  auditChain: SignatureRecord[];
  chainIntegrity: {
    valid: boolean;
    brokenAtId?: string;
  };
}

function truncateHash(hash: string): string {
  if (!hash || hash === "GENESIS") {
    return hash || "—";
  }
  if (hash.length <= 20) {
    return hash;
  }
  return `${hash.slice(0, 12)}…${hash.slice(-6)}`;
}

function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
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

export function AuditLedger({ auditChain, chainIntegrity }: AuditLedgerProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  async function handleCopy(copyId: string, value: string) {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedKey(copyId);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === copyId ? null : current));
      }, 1600);
    }
  }

  return (
    <div className="panel-section">
      <div className="ledger-header">
        <div className="ledger-header__status">
          <span
            className={`chain-badge ${
              chainIntegrity.valid
                ? "chain-badge--verified"
                : "chain-badge--broken"
            }`}
          >
            <span className="chain-badge__dot" aria-hidden="true" />
            {chainIntegrity.valid
              ? "HASH CHAIN VERIFIED"
              : "CHAIN INTEGRITY BROKEN"}
          </span>

          <span className="ledger-header__meta">
            {auditChain.length}{" "}
            {auditChain.length === 1 ? "immutable record" : "immutable records"}{" "}
            in SHA-256 ledger
            {!chainIntegrity.valid && chainIntegrity.brokenAtId ? (
              <>
                {" "}
                · First discontinuity at{" "}
                <code>{chainIntegrity.brokenAtId}</code>
              </>
            ) : null}
          </span>
        </div>

        <span className="ledger-header__standard">
          21 CFR Part 11 §11.50 / §11.70
        </span>
      </div>

      {auditChain.length === 0 ? (
        <div className="empty-state empty-state--compact">
          <div className="empty-state__badge">NO SIGNATURES RECORDED</div>
          <h3 className="empty-state__title">
            Electronic signature ledger is ready
          </h3>
          <p className="empty-state__text">
            Open any classified Jira issue and use the{" "}
            <strong>MedTrace Sign-Off &amp; Context</strong> panel to apply a
            SHA-256 chained electronic signature. Each sign-off records signer
            identity, meaning, reason, content digest, and chained ledger hash.
          </p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table data-table--ledger">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Timestamp (UTC)</th>
                <th scope="col">Artifact</th>
                <th scope="col">Signer</th>
                <th scope="col">Meaning &amp; Reason</th>
                <th scope="col">Content Hash (SHA-256)</th>
                <th scope="col">Chain Hash (SHA-256)</th>
              </tr>
            </thead>
            <tbody>
              {auditChain.map((record, index) => {
                const isBroken = chainIntegrity.brokenAtId === record.id;
                const contentCopyId = `${record.id}:content`;
                const chainCopyId = `${record.id}:chain`;

                return (
                  <tr
                    key={record.id}
                    className={isBroken ? "data-table__row--tampered" : ""}
                  >
                    <td className="cell-seq">
                      <span className="seq-num">#{index + 1}</span>
                    </td>

                    <td className="cell-timestamp">
                      <span className="mono-time">
                        {formatUtcTimestamp(record.timestamp)}
                      </span>
                    </td>

                    <td className="cell-key">
                      <span className="artifact-key">{record.issueKey}</span>
                    </td>

                    <td className="cell-signer">
                      <div className="signer-name">{record.displayName}</div>
                      {record.sodWarning && (
                        <span
                          className="status-pill status-pill--sod"
                          title="Segregation of Duties warning: signer is also the issue reporter"
                        >
                          SoD WARNING
                        </span>
                      )}
                    </td>

                    <td className="cell-meaning">
                      <div className="meaning-title">{record.meaning}</div>
                      <div className="meaning-reason">{record.reason}</div>
                    </td>

                    <td className="cell-hash">
                      <div className="hash-chip">
                        <code title={record.contentHash}>
                          {truncateHash(record.contentHash)}
                        </code>
                        <button
                          type="button"
                          className="copy-btn"
                          onClick={() =>
                            void handleCopy(contentCopyId, record.contentHash)
                          }
                          aria-label={`Copy content hash for ${record.issueKey}`}
                        >
                          {copiedKey === contentCopyId ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </td>

                    <td className="cell-hash">
                      <div className="hash-chip">
                        <code title={record.chainHash}>
                          {truncateHash(record.chainHash)}
                        </code>
                        <button
                          type="button"
                          className="copy-btn"
                          onClick={() =>
                            void handleCopy(chainCopyId, record.chainHash)
                          }
                          aria-label={`Copy chain hash for ${record.issueKey}`}
                        >
                          {copiedKey === chainCopyId ? "Copied" : "Copy"}
                        </button>
                      </div>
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
