# Codegeist 2026 Devpost 提交全套压轴物料 — MedRecall Graph

> **参赛地址**：https://codegeist2026.devpost.com/  
> **截止时间**：2026 年 12 月 22 日 12:00 PM PST  
> **主攻蓝海赛道**：**Apps for Specialized Industries**（医疗器械与制药合规格局 — `$15,000` / `$8,000` / `$5,000`）  
> **叠加冲刺特别奖**：**Best App with Atlassian MCP**（`$1,500 × 6`）+ **Best Apps with Teamwork Graph Integration**（`$1,500 × 6`）+ **Best Marketplace Published App**（`$1,500 × 6`）
> **Atlassian Forge App ID**：`ari:cloud:ecosystem::app/31f0aa71-f7af-4535-8ec5-aee8fbeca033`
> **GitHub 开源仓库**：`https://github.com/316731786-svg/codegeist-2026-medrecall-graph`
> **评委安装分享链接后台**：`https://developer.atlassian.com/console/myapps/31f0aa71-f7af-4535-8ec5-aee8fbeca033/manage/distribution`

---

## 一、Devpost 英文标题与 Tagline（直接复制）

- **Project Title**: `MedRecall Graph — Live FDA Recall Intelligence, Automated CAPA & Atlassian MCP`
- **Tagline (≤100 chars)**: `Connect live U.S. FDA recalls to Jira BOMs: auto-freeze releases, launch 21 CFR 820 CAPAs & expose MCP.`

---

## 二、Devpost 英文 Story 正文（直接复制）

```markdown
## Inspiration
In Medical Device (MedTech) and Pharmaceutical manufacturing, a single missed **U.S. FDA Class I or Class II recall** on a supplier component—such as infusion tubing sets, orthopedic bone cement, or an active pharmaceutical ingredient—can halt hospital shipments, trigger FDA 21 CFR Part 820 warning letters, and endanger patient lives.

Yet today, regulatory QA/RA teams manually refresh FDA enforcement pages and hunt through Jira tickets by hand to answer a life-critical question: **"Which of our active Jira supplier, BOM, or release tickets are exposed to today's FDA recalls—and who must freeze shipment right now?"**

We built **MedRecall Graph** to embody Codegeist 2026's theme—"Build with context. Ship with confidence"—by turning real-world regulatory signals into live, zero-manual-entry organizational context inside Atlassian Cloud.

## What it does
**MedRecall Graph** is a serverless Atlassian Forge compliance nervous system for Life Sciences teams:
1. **Zero-Manual-Entry Live openFDA Sync**: Directly pulls real-time U.S. FDA Medical Device (40,000+ records) and Drug (18,000+ records) enforcement actions from official `api.fda.gov` endpoints—with `inScopeEUD: false` so zero customer Jira/PII data ever leaves the Atlassian boundary.
2. **Real-Time Jira Supply-Chain Collision Engine**: Cross-matches live FDA recalls (firm, product tokens, recall IDs) against real Jira work items in the active project (both full `jira:projectPage` Command Center and compact `jira:issuePanel` guardian card) to produce a deterministic 0–100 Compliance Score and 21 CFR §820.100 SLA triage (24h Class I / 72h Class II / 7d Class III).
3. **1-Click Real Jira 21 CFR §820.100 CAPA Freeze**: Creates an official CAPA investigation ticket in Jira (rich ADF checklist + official FDA link), links it as a **Blocker** to the impacted product ticket, tags the impacted ticket with `fda-recall-hold`, posts a freeze comment, and records an immutable audit event in **Forge Storage**.
4. **Automated Event Guardrail (`avi:jira:updated:issue`)**: Automatically intercepts updated Jira tickets that match active FDA recalls, applying `fda-recall-hold` and posting an instant compliance alert.
5. **Teamwork Graph Smart Links (`graph:smartLink`)**: Paste any official `accessdata.fda.gov` or `fda.gov` recall URL in Jira to render rich, live FDA risk metadata cards.
6. **Native Atlassian MCP (`rovo:mcp` + `SKILL.md`)**: Exposes 4 cloud-hosted compliance tools (`scan-fda-exposure`, `search-live-fda`, `launch-capa-freeze`, `get-compliance-ledger`) so Rovo Studio custom agents and third-party AI agents (Cursor, Claude Code, Codex) can verify regulatory safety before shipping regulated code or hardware BOM changes.
7. **Judge 1-Click Live Seeder**: Install MedRecall Graph into any empty Jira project and click **"Seed 6 Real MedTech Issues"**—it fetches *today's live FDA recalls* and creates 6 real Jira tickets dynamically matched to them so you can verify live collisions and real CAPA freezing in 10 seconds.

## How we built it
- **Atlassian Forge (Node.js 22.x Serverless)**: Combines `jira:projectPage`, `jira:issuePanel`, `trigger` (`avi:jira:updated:issue`), `graph:smartLink`, `rovo:mcp`, `action`, Jira REST API v3 (multi-locale dynamic issue type & link type resolution), and `@forge/kvs` persistent storage.
- **Strict CSP Custom UI (`@forge/bridge` + `esbuild`)**: Zero inline scripts, zero inline CSS styles, zero external CDNs—built for regulated healthcare environments.
- **Open-Source Agent Skill (`SKILL.md`)**: Ships with a ready-to-use `SKILL.md` guiding external AI agents on how to call MedRecall Graph's Atlassian MCP tools safely.

## Challenges we ran into
- Ensuring **zero false positives** when matching free-text Jira tickets against verbose FDA enforcement descriptions—solved with domain-aware medical stop-word filtering and deterministic firm+product token thresholds.
- Supporting **multi-language Jira Cloud instances** (e.g., English and Chinese team-managed Kanban/Scrum projects)—solved by dynamically resolving project issue type IDs and blocker link types via Jira REST API v3 instead of hardcoding `"Task"` or `"Blocks"`.
- Strict Atlassian Forge CSP compliance for clinical dark-mode dashboards—solved by migrating 100% of dynamic gauges and color badges to semantic CSS classes and SVG presentation attributes.
```

---

## 三、3 分钟高分参赛视频逐秒分镜脚本（一镜到底，全是真实 Jira + 真实 FDA！）

1. **0:00–0:25（钩子开场 — 真痛点 + 真数据）**：
   - 直接打开你的真实 Jira Cloud 页面 **MedRecall FDA Graph**。
   - 展示顶部实时数据：`40,600+ Official U.S. FDA Device Recalls + 18,200+ Drug Recalls` 直连 `api.fda.gov`（零手工录入、零 PII 外发）。
2. **0:25–0:55（10 秒一键真工单冷启动 — 评委最爱！）**：
   - 点击 **`🏥 Seed 6 Real MedTech Issues`**。
   - 切到 Jira 原生列表/看板展示：**6 张结合今天最新真实 FDA 召回动态生成的真实 Jira 工单立刻出现在看板里**（其中 3 张命中今日最新 FDA 医疗器械/药品召回，3 张干净合规）。
   - 切回 `MedRecall FDA Graph`，仪表盘自动变成红色/琥珀色警报，精确列出每张受影响工单命中的官方 FDA Recall Number、召回厂商、匹配词元和 21 CFR 820 SLA 倒计时！
3. **0:55–1:40（全场最高潮 — 真 Jira 1-Click 21 CFR 820 CAPA 冻结闭环！）**：
   - 点击受影响工单上的 **`🚨 Freeze & Launch 21 CFR 820 CAPA`**。
   - 立刻点开该真实 Jira 工单，给评委亲眼看：
     - 工单已自动贴上 **`fda-recall-hold`** 红色标签；
     - 底部评论区已自动写入带 **官方 FDA 链接** 的合规冻结评论；
     - 关联链接区已自动创建并关联一张 **`[CAPA-Z-xxxx]` 真实 Jira CAPA 调查单**（内含完整 21 CFR §820.100 调查清单）！
   - 顺手展示右侧的 **MedRecall FDA Compliance Check（`jira:issuePanel` 单工单守护卡）**！
4. **1:40–2:30（锁定特别奖的关键 50 秒 — Teamwork Graph Smart Link + Native Atlassian MCP + Audit Sign-Off）**：
   - 切到 **CAPA & Audit Sign-Off Ledger** Tab：展示 Forge Storage 持久化的不可篡改审计日志，点击 **`Generate Report`** 瞬间导出完整 `21 CFR Part 820 / ISO 13485` 放行审计报告；
   - 切到 **Teamwork Graph & MCP Hub** Tab：输入今日真实 FDA 召回号，点击 **`Resolve Smart Link`** 展示 `graph:smartLink` 实时返回的 Teamwork Graph Entity JSON；同时展示右侧 `rovo:mcp` 暴露的 4 个云端 MCP 工具和仓库根目录的 `SKILL.md`！
5. **2:30–3:00（商业价值与收尾）**：
   - 展示 `Live openFDA Recall Stream` 现场输入 `infusion` 秒搜美国 FDA 58,000+ 真库；
   - 收尾金句：**"Zero manual entry. Zero PII egress. Real-world FDA context fused directly into Jira, Teamwork Graph, Rovo, and Atlassian MCP — MedRecall Graph: Build with context. Ship with confidence."**
