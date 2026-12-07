# MedTrace — FDA 21 CFR Part 11 & IEC 62304 Traceability Engine for Atlassian

> **Codegeist 2026: Build with context. Ship with confidence.**
> **Category:** Apps for Specialized Industries
> **Bonus Track:** Best Agents — Rovo / Assignable Agents

**MedTrace** turns Jira and Confluence into a native, context-aware regulatory compliance engine built 100% on **Atlassian Forge** — zero external servers, zero external databases, and zero third-party LLM API keys.

---

## The Problem

Medical device and life sciences teams operating under **FDA 21 CFR Part 11** and **IEC 62304** cannot ship software releases without proving end-to-end connected context:

`User Need → Software Requirement → Risk / FMEA → Verification Test → Electronic Sign-Off`

Today, teams using Jira either copy-paste issue keys into brittle spreadsheets (causing FDA 483 audit findings) or pay $50,000+/year for disconnected ALM suites like Jama Connect or Polarion.

---

## Key Capabilities

1. **Live Traceability Matrix & Release Gate (`jira:projectPage` — Custom UI)**
   - Automatically builds the connected graph from standard Jira labels (`medtrace-need`, `medtrace-req`, `medtrace-risk`, `medtrace-test`) and Jira issue links — **zero Jira admin configuration required**.
   - Computes real-time release readiness (`READY TO SHIP` vs `RELEASE BLOCKED`) and surfaces missing risks, untested requirements, unsigned artifacts, and tampered signatures.
2. **SHA-256 Hash-Chained Electronic Signatures & Tamper Detection (`jira:issuePanel` — UI Kit 2)**
   - Captures signer identity, meaning (*Design Approval*, *Risk Assessment*, *Verification Pass*, *QA Release*), reason, and UTC timestamp.
   - Hashes canonical issue fields (`contentHash`) and chains each record to the project's prior signature (`chainHash = SHA-256(prevChainHash:contentHash:accountId:meaning:timestamp)`).
   - Automatically flags **`SIGNATURE INVALIDATED — RE-SIGN REQUIRED`** if a signed Jira issue is modified, and surfaces **Segregation-of-Duties (SoD)** warnings if a reporter self-approves.
3. **MedTrace Auditor Rovo Agent (`rovo:agent` + 3 `action` modules)**
   - `audit-project-gaps`: Evaluates live traceability + audit chain integrity and reports IEC 62304 gaps.
   - `create-compliance-stubs`: Auto-creates missing Risk (FMEA) and Verification Test stub tickets in Jira and links them to orphan requirements.
   - `export-dhf-report`: Generates and publishes the Design History File (DHF).
4. **Dual Design History File (DHF) Export**
   - Auto-detects Confluence spaces and publishes an auditor-ready DHF page via Confluence REST API v2.
   - If Confluence is not enabled on the site, gracefully falls back to a **1-click downloadable HTML audit report** (`MedTrace-DHF-<PROJECT>.html`).

---

## 60-Second Judge Testing Guide

1. Install MedTrace via the Forge installation link on any Jira Cloud site (Confluence optional).
2. Open any Jira project → click **MedTrace Compliance Hub** in the left sidebar.
3. Click **Load Sample MedTech Project** to seed *Smart Insulin Pump Firmware v2.4* (12 linked IEC 62304 issues with 3 intentional compliance gaps).
4. Observe the **RELEASE BLOCKED** banner and filter the Traceability Matrix by **Gaps Only**.
5. Open any seeded requirement issue → open the **MedTrace Sign-Off & Context** panel → sign it with SHA-256.
6. Edit the Jira issue's summary or description and refresh → observe **`SIGNATURE INVALIDATED — RE-SIGN REQUIRED`**.
7. Open **Rovo Chat**, select **MedTrace Auditor**, and ask:
   - *"Audit project `<KEY>` for IEC 62304 compliance gaps."*
   - *"Create missing Risk and Verification Test stubs for requirement `<REQ-KEY>`."*
   - *"Export the Design History File for project `<KEY>`."*
8. Click **Export DHF Report** in the Compliance Hub to publish to Confluence (or download the standalone HTML report).

---

## Local Development & Deployment

```bash
# 1. Install dependencies & run unit tests (47 tests)
npm install
npm run typecheck
npm test

# 2. Build Custom UI Compliance Hub
npm install --prefix static/compliance-hub
npm run build --prefix static/compliance-hub

# 3. Install Forge CLI & deploy to your Atlassian site
npm install -g @forge/cli
forge login
forge register
forge lint
forge deploy -e production
forge install -e production
```

After deploying to production, enable app distribution in the [Atlassian Developer Console](https://developer.atlassian.com/console/myapps/) to generate the judge installation link and retrieve your App ID for Devpost.
