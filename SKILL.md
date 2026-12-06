---
name: medrecall-fda-compliance
description: Connect third-party AI coding and QA agents (Cursor, Claude Code, Codex, Windsurf) to Atlassian MedRecall Graph via Atlassian MCP (`rovo:mcp`) to check live U.S. openFDA device/drug recalls against Jira work items and orchestrate FDA 21 CFR Part 820 CAPA freeze workflows.
---

# MedRecall FDA Compliance Skill (Atlassian MCP + openFDA)

Use this skill whenever an engineer, QA/RA specialist, or autonomous coding agent works on medical device (SaMD / hardware BOM / orthopedic / surgical kits) or pharmaceutical software/supply-chain tickets tracked in Jira.

## When to Invoke

1. **Before releasing a medical device or pharma component** tracked in Jira: run `scan-fda-exposure` to verify zero unresolved U.S. FDA Class I / II / III recalls impact the active Jira project.
2. **When evaluating a supplier, lot, or active pharmaceutical ingredient (API)**: run `search-live-fda` to pull official real-time U.S. openFDA enforcement records (58,000+ records) directly through Atlassian's hosted MCP infrastructure.
3. **When an active recall impacts an open Jira ticket**: immediately invoke `launch-capa-freeze` to create a structured FDA 21 CFR §820.100 CAPA ticket, link it as a Blocker to the affected ticket, attach the `fda-recall-hold` label, and append an immutable audit trail entry.
4. **Before regulatory QA sign-off**: call `get-compliance-ledger` to inspect every automated intercept and CAPA disposition stored in Forge Storage.

## Exposed Atlassian MCP Tools (`rovo:mcp`)

| Tool Action Key | Purpose | Required Inputs |
| :--- | :--- | :--- |
| `scan-fda-exposure` | Live openFDA × Jira project collision scan + 0–100 Compliance Score | `projectKey` (e.g. `KAN`, `MED`) |
| `search-live-fda` | Query live U.S. openFDA Device & Drug Enforcement database | `query` (keyword, firm, or recall ID) |
| `launch-capa-freeze` | Create real Jira 21 CFR §820.100 CAPA ticket + Blocker link + `fda-recall-hold` | `projectKey`, `affectedIssueKey`, `recallNumber` |
| `get-compliance-ledger` | Fetch immutable Forge Storage FDA compliance audit trail | `projectKey` (optional) |

## Regulatory Guardrails

- **Never fabricate FDA recall numbers or lot codes.** Cite the exact `recallNumber`, `classification`, `recallingFirm`, and official `accessdata.fda.gov` URL returned by the MCP tool.
- **Class I Recalls require a 24-hour emergency release freeze** under `21 CFR §7.41 / §820.100`.
- **Zero End-User Data Egress**: `MedRecall Graph` only performs read-only pulls from the public `api.fda.gov` endpoint (`inScopeEUD: false`); all Jira work-item matching and CAPA storage remain 100% inside the customer's Atlassian tenant.
