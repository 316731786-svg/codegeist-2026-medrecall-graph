# MedRecall Graph — Live U.S. FDA Recall Intelligence, Automated Jira CAPA Orchestrator & Atlassian MCP Server

> **Codegeist 2026 Submission** · Track: **Apps for Specialized Industries (Life Sciences / MedTech & Pharma)**  
> Bonus Tracks: **Best App with Atlassian MCP (`rovo:mcp` + `SKILL.md`)** · **Best Apps with Teamwork Graph Integration (`graph:smartLink`)** · **Best Marketplace Published App**

**MedRecall Graph** connects live U.S. Food & Drug Administration (**openFDA**) enforcement databases (58,000+ active medical device and pharmaceutical recalls) directly into **Atlassian Jira Cloud**, **Teamwork Graph Smart Links**, **Rovo Agents**, and **Atlassian MCP (`rovo:mcp`)** — with **zero manual data entry** and **zero End-User Data egress (`inScopeEUD: false`)**.

---

## Why MedRecall Graph?

When the U.S. FDA issues a Class I or Class II recall for a medical device component (e.g., infusion tubing, orthopedic bone cement) or pharmaceutical ingredient, MedTech and Pharma QA/RA teams face a 24–72 hour regulatory race under **FDA 21 CFR Part 820 / ISO 13485**:

1. Which active Jira supplier BOM, R&D, or clinical lot tickets reference the recalled component or manufacturer?
2. Who owns those work items, and how do we immediately freeze downstream releases?
3. How do we launch a compliant CAPA investigation with an immutable audit trail — and let external QA/AI agents query the exact same live compliance posture?

MedRecall Graph solves all three automatically inside Atlassian Forge.

---

## Architecture & Atlassian 2026 Capabilities Used

- **Live openFDA Integration (`api.fda.gov`, `inScopeEUD: false`)**: Read-only pulls from official U.S. FDA Device & Drug Enforcement APIs. Zero customer Jira/PII data ever leaves the Atlassian tenant boundary.
- **Deterministic Supply-Chain Collision Engine (`src/engine/recallEngine.js`)**: Tokenized firm + product + recall-ID matching against real Jira project tickets via Jira REST API v3 (`/rest/api/3/search/jql`), computing 0–100 Compliance Readiness Scores and 21 CFR §820.100 SLAs without LLM hallucinations.
- **1-Click Real Jira CAPA Freeze Orchestration**: Creates a structured ADF **21 CFR §820.100 CAPA** Jira ticket, links it as a **Blocker** to the impacted product ticket, applies the `fda-recall-hold` label, posts an official freeze comment with FDA links, and persists an immutable audit entry in **Forge Storage**.
- **Automated Event Guardrail (`avi:jira:updated:issue`)**: Automatically intercepts updated Jira tickets matching live FDA recalls, applies `fda-recall-hold`, and posts a compliance warning comment.
- **Teamwork Graph Smart Links (`graph:smartLink`)**: Paste any official `accessdata.fda.gov` or `fda.gov` recall URL inside Jira to render live Class I/II/III regulatory metadata cards.
- **Native Atlassian MCP (`rovo:mcp` + `SKILL.md`)**: Exposes 4 cloud-hosted compliance tools (`scan-fda-exposure`, `search-live-fda`, `launch-capa-freeze`, `get-compliance-ledger`) directly on Atlassian's MCP infrastructure for Rovo Studio agents and third-party agents (Cursor, Claude Code, Codex).
- **Judge 1-Click Live Seeder**: On any empty Jira test project, click **"Seed 6 Real MedTech Issues"** to dynamically generate 6 real Jira tickets matched against *today's live FDA recalls*, so judges can test real collisions and 1-click CAPA creation in 10 seconds.

---

## Local Build & Live Integration Tests

```bash
npm install
npm run build:ui
npm test
```

All 5 automated integration tests execute live read-only queries against `https://api.fda.gov` and verify deterministic matching, Smart Link resolution, CAPA ADF generation, and 21 CFR Part 820 audit export.
