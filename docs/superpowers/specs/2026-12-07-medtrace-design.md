# MedTrace — Design Specification

**Date:** 2026-12-07
**Author:** Collins Olukoju (Solo)
**Hackathon:** Codegeist 2026 — *Build with context. Ship with confidence.*
**Deadline:** December 22, 2026, 12:00 PM PST
**Category:** Apps for Specialized Industries
**Bonus Prize:** Best Agents — Rovo / Assignable Agents

---

## 1. Intent & Why

Medical device and life sciences teams building software under **FDA 21 CFR Part 11** and **IEC 62304** must prove end-to-end traceability before shipping any release:

`User Need → Software Requirement → Risk / FMEA → Verification Test → Electronic Sign-Off`

Today, teams using Jira and Confluence either:
- Manually copy-paste issue keys into spreadsheets (error-prone, breaks on every sprint change, causes FDA audit findings), or
- Pay \$50,000+/year for legacy ALM tools (Jama Connect, Polarion, Codebeamer) disconnected from where engineers actually work.

**MedTrace** turns Jira + Confluence into a native, context-aware regulatory compliance engine built 100% on **Atlassian Forge**. It connects requirements, risks, tests, and Confluence specs into a live Traceability Matrix, enforces tamper-evident SHA-256 electronic signatures, blocks unsafe releases, and pairs with a **Rovo Compliance Auditor Agent** that detects gaps and generates an auditor-ready Design History File (DHF) in Confluence.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Live Traceability Matrix:** Automatically map Jira issues across User Needs, Requirements, Risks (FMEA), and Verification Tests using Jira issue links and labels/types, highlighting broken or missing links in real time.
- **Tamper-Evident Electronic Signatures (21 CFR Part 11 style):** Capture signer identity (Atlassian accountId + display name), meaning of signature (e.g., *Design Approval*, *Risk Sign-Off*, *QA Release*), timestamp, and a SHA-256 hash of the issue's current content + linked context stored in Forge Storage. Automatically flag "Signature Invalidated — Content Modified" if the issue changes after signing.
- **Release Readiness Gate:** Compute a clear Pass/Fail release readiness score and block/warn when any requirement lacks a risk assessment, passing test, or valid sign-off.
- **Rovo Compliance Auditor Agent (`rovo:agent` + `action`):** Analyze a project or release's connected context, explain exact compliance gaps in plain language, and trigger 1-click generation of a formatted **Design History File (DHF)** page in Confluence.
- **60-Second Judge Experience:** Include a 1-click **"Load Sample MedTech Project"** seeder inside the Forge app so judges installing via the sharing link immediately see a realistic medical device project (e.g., *Smart Insulin Pump Firmware v2.4*) with complete items, intentional compliance gaps, and live sign-off flows — zero manual setup or external API keys required.

### Non-Goals
- Full enterprise QMS replacement (training records, supplier audits, physical manufacturing ERP).
- External third-party LLM API keys or external hosted backends (everything runs natively on Atlassian Forge + Rovo).
- Multi-tenant external database hosting.

### Anti-Goals
- **Thin AI wrapper:** The app must deliver real, deterministic compliance value (graph traversal, SHA-256 integrity verification, release gating) even without clicking the Rovo chat.
- **Hardcoded fake data:** Every metric, hash, traceability link, and Confluence DHF export must be computed live from real Jira/Confluence APIs and Forge Storage.
- **High-friction judge setup:** Judges must never need to configure webhooks, external servers, or OAuth apps to test core features.

---

## 3. Constraints

- **Timeline:** 15 days (Dec 7 – Dec 22, 2026). Must leave at least 2–3 days for end-to-end testing, Forge production deployment, install-link verification, and recording the <5-minute public YouTube demo.
- **Solo developer:** Architecture must stay lean, modular, and strictly native to Forge (`UI Kit` or `Custom UI` with React + Atlaskit/clean CSS).
- **Platform:** 100% Atlassian Forge (`manifest.yml`, Forge Storage, Jira REST API v3, Confluence REST API v2, `rovo:agent`, `action`).
- **Submission deliverables:** Working Forge App ID, install sharing link, clear judge testing instructions, <5-min public YouTube video, Devpost write-up.

---

## 4. Approaches Considered

1. **MedTrace (MedTech / Life Sciences — FDA 21 CFR Part 11 & IEC 62304)** *(Selected)*
   - *Pros:* Unmistakably Specialized Industries (zero overlap with Software Teams); directly embodies "Build with context. Ship with confidence"; 100% native to Jira + Confluence + Rovo; high-stakes, easy-to-understand demo story.
   - *Tradeoffs:* Requires accurate regulatory terminology (User Need, FMEA, DHF, 21 CFR Part 11).
2. **FinGate (FinTech / Banking — DORA & SOX Segregation-of-Duties)**
   - *Pros:* High 2026 regulatory urgency (EU DORA); strong Jira/JSM fit.
   - *Tradeoffs:* Closer to Software Teams (change management/CAB); higher risk of judges viewing it as a generic DevOps governance tool.
3. **ClaimGuard (Insurance / Legal Ops — Policy-Aware Claims Triage)**
   - *Pros:* Pure non-software vertical.
   - *Tradeoffs:* Weaker technical moat compared to cryptographic sign-off integrity + live traceability graphs.

**Bonus Track Call:** **Best Agents — Rovo / Assignable Agents** (over Atlassian MCP). Rovo Agents are testable directly inside Jira/Confluence by judges with zero external MCP client setup.

---

## 5. Architecture & User Experience

### Forge Modules (`manifest.yml`)
1. **`jira:projectPage` ("MedTrace Compliance Hub"):**
   - **Release Readiness Banner:** Overall status (`READY TO SHIP` / `BLOCKED — X GAPS`), compliance score %, and 1-click **"Load Sample MedTech Project"** button.
   - **Live Traceability Matrix:** Visual table/flow showing `User Need → Requirement → Risk (FMEA) → Test → E-Signature Status` with color-coded gap badges (`Missing Risk`, `Untested`, `Unsigned`, `Tampered`).
   - **Audit Ledger & DHF Export:** Immutable SHA-256 signature log + 1-click **"Export DHF to Confluence"** button.
2. **`jira:issuePanel` ("MedTrace Sign-Off & Context"):**
   - Shows the current issue's regulatory role, upstream/downstream traceability links, and compliance status.
   - **Electronic Sign-Off Form:** Signer selects meaning (*Design Approval*, *Risk Assessment*, *Verification Pass*, *QA Release*), enters confirmation phrase/reason, and signs. Computes SHA-256 hash of `(issueKey + summary + description + status + linkedKeys + signerAccountId + meaning + timestamp)` and persists to Forge Storage.
   - **Tamper Detection:** On every panel load, recomputes the hash of current issue fields; if modified since signing, displays a prominent `SIGNATURE INVALIDATED — RE-SIGN REQUIRED` alert.
3. **`rovo:agent` ("MedTrace Auditor") + `action` modules:**
   - `get-traceability-report`: Fetches live project traceability matrix and gap list.
   - `check-release-readiness`: Evaluates whether a release/project passes IEC 62304 / 21 CFR Part 11 gates.
   - `export-dhf-to-confluence`: Creates a structured, auditor-ready Design History File page in Confluence with the full traceability table, risk summary, and SHA-256 signature hashes.

### Data Model (Forge Storage + Jira)
- **Jira Issues:** Classified by label or issue type convention (`medtrace-need`, `medtrace-req`, `medtrace-risk`, `medtrace-test`) connected via standard Jira issue links (`relates to`, `blocks`, `tests`).
- **Forge Storage Keys:**
  - `sig:<issueKey>`: Array of signature records `{ id, accountId, displayName, meaning, reason, timestamp, contentHash, chainHash }`.
  - `project:<projectKey>:config`: Target Confluence space ID + release version metadata.

---

## 6. Decisions Left to the Builder

- Exact UI framework choice: Forge **Custom UI** (React + Tailwind/clean CSS for polished executive dashboard look) vs **UI Kit 2** (faster build, native Atlassian look). *Default recommendation: UI Kit 2 for issue panel + Custom UI (or UI Kit 2) for the Compliance Hub — settle during implementation planning.*
- Exact Confluence ADF/HTML template formatting for the exported DHF page.
- Sample MedTech project dataset details (default: *Smart Insulin Pump Firmware v2.4* with 12 linked issues and 3 intentional compliance gaps for instant demo impact).
