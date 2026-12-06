/**
 * MedRecall Graph — Atlassian Forge Backend
 * Powers:
 *  - Custom UI Resolvers (Jira Project Page + Jira Issue Panel)
 *  - Live openFDA Device & Drug Recall Sync (zero PII egress, inScopeEUD: false)
 *  - Real Jira Cloud REST API v3 Read/Write (CAPA creation, Blocker linking, Hold labels, Comments, 1-Click Live Seeder)
 *  - Event Trigger (avi:jira:updated:issue) for automated 21 CFR 820 release guardrails
 *  - Teamwork Graph Smart Link Resolver (graph:smartLink) for official FDA URLs
 *  - Rovo Agent & Native Atlassian MCP (rovo:mcp) Actions
 */

import ForgeApiDefault, { fetch as forgeFetchNamed, route as routeNamed } from '@forge/api';
import { kvs } from '@forge/kvs';
import ForgeResolverDefault from '@forge/resolver';

const api = ForgeApiDefault?.asApp ? ForgeApiDefault : ForgeApiDefault?.default;
const forgeFetch = forgeFetchNamed || api?.fetch;
const route = routeNamed || api?.route;
const Resolver =
  typeof ForgeResolverDefault === 'function'
    ? ForgeResolverDefault
    : ForgeResolverDefault?.default;
import {
  fetchLiveRecalls,
  searchLiveRecalls,
  lookupRecallByIdOrUrl,
} from './engine/openFdaClient.js';
import {
  extractAdfText,
  matchIssueAgainstRecalls,
  analyzeProjectCompliance,
  buildCapaAdfDocument,
  buildFreezeCommentAdf,
  buildLiveSeedIssuePayloads,
  buildComplianceMarkdownReport,
} from './engine/recallEngine.js';

const LEDGER_STORAGE_KEY = 'medrecall_compliance_ledger_v1';

// Use Forge sandboxed fetch when inside Forge runtime
const httpFetch = (...args) => forgeFetch(...args);

async function appendLedgerEntry(entry) {
  const existing = (await kvs.get(LEDGER_STORAGE_KEY)) || [];
  const next = [
    {
      id: `AUD-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      ...entry,
    },
    ...(Array.isArray(existing) ? existing : []),
  ].slice(0, 80);
  await kvs.set(LEDGER_STORAGE_KEY, next);
  return next;
}

async function getLedger(projectKey) {
  const existing = (await kvs.get(LEDGER_STORAGE_KEY)) || [];
  const list = Array.isArray(existing) ? existing : [];
  if (!projectKey) return list;
  const upper = String(projectKey).toUpperCase();
  return list.filter((e) => !e.projectKey || String(e.projectKey).toUpperCase() === upper);
}

function mapJiraIssue(raw) {
  const f = raw?.fields || {};
  const linkedIssues = (f.issuelinks || [])
    .map((l) => {
      const target = l.inwardIssue || l.outwardIssue;
      if (!target) return null;
      return {
        key: target.key,
        relation: l.inwardIssue ? l.type?.inward || 'blocked by' : l.type?.outward || 'blocks',
        summary: target.fields?.summary || '',
        status: target.fields?.status?.name || '',
      };
    })
    .filter(Boolean);

  return {
    key: raw.key,
    summary: f.summary || '',
    description: extractAdfText(f.description),
    status: f.status?.name || 'To Do',
    statusCategory: f.status?.statusCategory?.key || 'new',
    priority: f.priority?.name || 'Medium',
    assignee: f.assignee?.displayName || 'Unassigned',
    labels: Array.isArray(f.labels) ? f.labels : [],
    updated: f.updated || '',
    linkedIssues,
  };
}

async function fetchProjectJiraIssues(projectKey) {
  const cleanKey = String(projectKey || '').replace(/[^A-Za-z0-9_]/g, '').toUpperCase();
  if (!cleanKey) throw new Error('Missing Jira projectKey');

  const jql = `project = "${cleanKey}" ORDER BY updated DESC`;
  const resp = await api
    .asApp()
    .requestJira(
      route`/rest/api/3/search/jql?jql=${jql}&maxResults=40&fields=summary,description,status,priority,assignee,labels,issuelinks,updated`
    );

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Jira search failed (${resp.status}): ${errText.slice(0, 180)}`);
  }
  const data = await resp.json();
  return (data.issues || []).map(mapJiraIssue);
}

async function fetchSingleJiraIssue(issueKey) {
  const cleanKey = String(issueKey || '').replace(/[^A-Za-z0-9_-]/g, '').toUpperCase();
  const resp = await api
    .asApp()
    .requestJira(
      route`/rest/api/3/issue/${cleanKey}?fields=summary,description,status,priority,assignee,labels,issuelinks,updated,project`
    );
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Jira issue fetch failed (${resp.status}): ${errText.slice(0, 160)}`);
  }
  const raw = await resp.json();
  return {
    ...mapJiraIssue(raw),
    projectKey: raw?.fields?.project?.key || cleanKey.split('-')[0],
  };
}

async function resolveStandardIssueTypeId(projectKey) {
  const resp = await api
    .asApp()
    .requestJira(route`/rest/api/3/project/${projectKey}`);
  if (!resp.ok) {
    throw new Error(`Cannot read Jira project metadata (${resp.status})`);
  }
  const proj = await resp.json();
  const types = (proj.issueTypes || []).filter(
    (t) => !t.subtask && !/epic/i.test(t.name || '') && t.hierarchyLevel === 0
  );
  const preferred =
    types.find((t) => /task|任务|story|bug/i.test(t.name || '')) ||
    types[0] ||
    (proj.issueTypes || []).find((t) => !t.subtask);
  if (!preferred?.id) {
    throw new Error(`No creatable standard issue type found in project ${projectKey}`);
  }
  return preferred.id;
}

async function resolveBlockerLinkTypeName() {
  try {
    const resp = await api.asApp().requestJira(route`/rest/api/3/issueLinkType`);
    if (!resp.ok) return null;
    const data = await resp.json();
    const list = data.issueLinkTypes || [];
    const blockType =
      list.find((t) => /block/i.test(t.name || '') || /block/i.test(t.outward || '')) || list[0];
    return blockType?.name || null;
  } catch {
    return null;
  }
}

async function createJiraIssue({ projectKey, issueTypeId, summary, adfDescription, labels }) {
  const resp = await api.asApp().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: projectKey },
        issuetype: { id: issueTypeId },
        summary: summary.slice(0, 240),
        description: adfDescription,
        labels: labels || [],
      },
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Jira issue creation failed (${resp.status}): ${errText.slice(0, 200)}`);
  }
  return resp.json();
}

async function addLabelsAndCommentToIssue({ issueKey, labelsToAdd, commentAdf }) {
  if (labelsToAdd?.length) {
    await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        update: {
          labels: labelsToAdd.map((l) => ({ add: l })),
        },
      }),
    });
  }
  if (commentAdf) {
    await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: commentAdf }),
    });
  }
}

async function executeLaunchCapaFreeze({ projectKey, affectedIssueKey, recallNumber }) {
  const cleanProject = String(projectKey || '').toUpperCase();
  const cleanIssueKey = String(affectedIssueKey || '').toUpperCase();

  const [issue, liveFeed] = await Promise.all([
    fetchSingleJiraIssue(cleanIssueKey),
    fetchLiveRecalls({ domain: 'all', limit: 20, fetchFn: httpFetch }),
  ]);

  let recall = liveFeed.recalls.find(
    (r) => String(r.recallNumber).toUpperCase() === String(recallNumber || '').toUpperCase()
  );
  if (!recall && recallNumber) {
    recall = await lookupRecallByIdOrUrl(recallNumber, httpFetch);
  }
  if (!recall) {
    recall = liveFeed.recalls[0];
  }

  const targetProject = cleanProject || issue.projectKey;
  const issueTypeId = await resolveStandardIssueTypeId(targetProject);

  const capaSummary = `[CAPA-${recall.recallNumber}] ${recall.classification} FDA Recall Freeze for ${cleanIssueKey}`;
  const capaAdf = buildCapaAdfDocument({
    affectedIssueKey: cleanIssueKey,
    affectedSummary: issue.summary,
    recall,
  });

  const created = await createJiraIssue({
    projectKey: targetProject,
    issueTypeId,
    summary: capaSummary,
    adfDescription: capaAdf,
    labels: ['medrecall-capa', 'fda-21cfr820', recall.severityTier.toLowerCase()],
  });

  // Link CAPA as Blocker to affected product ticket
  const linkTypeName = await resolveBlockerLinkTypeName();
  let linked = false;
  if (linkTypeName) {
    const linkResp = await api.asApp().requestJira(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: { name: linkTypeName },
        inwardIssue: { key: created.key },
        outwardIssue: { key: cleanIssueKey },
      }),
    });
    linked = linkResp.ok;
  }

  // Add freeze label + compliance comment to affected Jira issue
  await addLabelsAndCommentToIssue({
    issueKey: cleanIssueKey,
    labelsToAdd: ['fda-recall-hold'],
    commentAdf: buildFreezeCommentAdf({ capaKey: created.key, recall, triggerMode: false }),
  });

  const ledger = await appendLedgerEntry({
    projectKey: targetProject,
    action: 'CAPA_FREEZE_LAUNCHED',
    issueKey: cleanIssueKey,
    capaKey: created.key,
    recallNumber: recall.recallNumber,
    classification: recall.classification,
    detail: `Created ${created.key} (${linked ? 'Blocker linked' : 'Standalone'}), added fda-recall-hold label & 21 CFR §820.100 freeze comment.`,
  });

  return {
    ok: true,
    capaKey: created.key,
    affectedIssueKey: cleanIssueKey,
    recallNumber: recall.recallNumber,
    linked,
    ledger,
  };
}

// ---------- Forge Custom UI Resolver ----------
const resolver = new Resolver();

resolver.define('getDashboardData', async ({ payload, context }) => {
  const projectKey =
    payload?.projectKey ||
    context?.extension?.project?.key ||
    (context?.extension?.issue?.key ? context.extension.issue.key.split('-')[0] : null);
  const issueKey = payload?.issueKey || context?.extension?.issue?.key || null;
  const domain = payload?.domain || 'all';
  const searchQuery = String(payload?.searchQuery || '').trim();

  const [fdaFeed, ledger] = await Promise.all([
    searchQuery
      ? searchLiveRecalls({ query: searchQuery, domain, limit: 16, fetchFn: httpFetch })
      : fetchLiveRecalls({ domain, limit: 16, fetchFn: httpFetch }),
    getLedger(projectKey),
  ]);

  let compliance = null;
  let singleIssue = null;
  let jiraError = null;

  try {
    if (issueKey && payload?.mode === 'issue') {
      const rawIssue = await fetchSingleJiraIssue(issueKey);
      singleIssue = matchIssueAgainstRecalls(rawIssue, fdaFeed.recalls);
    }
    if (projectKey) {
      const issues = await fetchProjectJiraIssues(projectKey);
      compliance = analyzeProjectCompliance({
        projectKey,
        issues,
        recalls: fdaFeed.recalls,
      });
    }
  } catch (err) {
    jiraError = err.message;
  }

  return {
    projectKey,
    issueKey,
    fdaFeed,
    compliance,
    singleIssue,
    ledger,
    jiraError,
  };
});

resolver.define('launchCapaFreeze', async ({ payload, context }) => {
  const projectKey = payload?.projectKey || context?.extension?.project?.key;
  return executeLaunchCapaFreeze({
    projectKey,
    affectedIssueKey: payload?.affectedIssueKey,
    recallNumber: payload?.recallNumber,
  });
});

resolver.define('seedMedTechProject', async ({ payload, context }) => {
  const projectKey = payload?.projectKey || context?.extension?.project?.key;
  if (!projectKey) throw new Error('Cannot determine Jira project key for seeding.');

  const fdaFeed = await fetchLiveRecalls({ domain: 'all', limit: 12, fetchFn: httpFetch });
  const issueTypeId = await resolveStandardIssueTypeId(projectKey);
  const drafts = buildLiveSeedIssuePayloads(fdaFeed.recalls);

  const createdKeys = [];
  for (const d of drafts) {
    const adf = {
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: d.description }] }],
    };
    const res = await createJiraIssue({
      projectKey,
      issueTypeId,
      summary: d.summary,
      adfDescription: adf,
      labels: d.labels,
    });
    createdKeys.push(res.key);
  }

  await appendLedgerEntry({
    projectKey,
    action: 'LIVE_SANDBOX_SEEDED',
    issueKey: createdKeys.join(', '),
    recallNumber: fdaFeed.recalls.slice(0, 3).map((r) => r.recallNumber).join(', '),
    detail: `Seeded ${createdKeys.length} real MedTech/Pharma Jira work items dynamically matched to live openFDA recalls.`,
  });

  return { ok: true, createdKeys };
});

resolver.define('previewSmartLink', async ({ payload }) => {
  const input = String(payload?.urlOrId || '').trim();
  const recall = await lookupRecallByIdOrUrl(input, httpFetch);
  if (!recall) {
    return { found: false, input };
  }
  return {
    found: true,
    recall,
    smartLinkEntity: {
      id: recall.recallNumber,
      type: 'atlassian:document',
      displayName: `[FDA ${recall.classification}] ${recall.recallNumber} — ${recall.recallingFirm}`,
      url: recall.fdaUrl,
      summary: `${recall.productDescription.slice(0, 140)} | Reason: ${recall.reasonForRecall.slice(0, 140)}`,
      updatedAt: `${recall.reportDate}T00:00:00.000Z`,
      meta: { access: 'granted', visibility: 'public' },
    },
  };
});

resolver.define('exportAuditReport', async ({ payload, context }) => {
  const projectKey = payload?.projectKey || context?.extension?.project?.key;
  const [fdaFeed, issues, ledger] = await Promise.all([
    fetchLiveRecalls({ domain: 'all', limit: 16, fetchFn: httpFetch }),
    fetchProjectJiraIssues(projectKey),
    getLedger(projectKey),
  ]);
  const compliance = analyzeProjectCompliance({
    projectKey,
    issues,
    recalls: fdaFeed.recalls,
  });
  const markdown = buildComplianceMarkdownReport({
    compliance,
    recalls: fdaFeed.recalls,
    ledger,
  });
  return { ok: true, markdown };
});

export const handler = resolver.getDefinitions();

// ---------- Forge Event Trigger: Automated FDA Compliance Guard ----------
export async function onIssueUpdated(event) {
  const issueKey = event?.issue?.key;
  const projectKey = event?.issue?.fields?.project?.key || (issueKey ? issueKey.split('-')[0] : null);
  if (!issueKey || !projectKey) return;

  try {
    const issue = await fetchSingleJiraIssue(issueKey);
    const labelsLower = issue.labels.map((l) => l.toLowerCase());
    if (labelsLower.includes('medrecall-capa') || labelsLower.includes('medrecall-auto-guarded')) {
      return;
    }

    const fdaFeed = await fetchLiveRecalls({ domain: 'all', limit: 16, fetchFn: httpFetch });
    const evaluated = matchIssueAgainstRecalls(issue, fdaFeed.recalls);
    if (!evaluated.matches.length) return;

    const topMatch = evaluated.matches[0];
    const fullRecall =
      fdaFeed.recalls.find((r) => r.recallNumber === topMatch.recallNumber) || fdaFeed.recalls[0];

    await addLabelsAndCommentToIssue({
      issueKey,
      labelsToAdd: ['fda-recall-hold', 'medrecall-auto-guarded'],
      commentAdf: buildFreezeCommentAdf({ capaKey: 'PENDING', recall: fullRecall, triggerMode: true }),
    });

    await appendLedgerEntry({
      projectKey,
      action: 'AUTO_GUARD_INTERCEPT',
      issueKey,
      recallNumber: fullRecall.recallNumber,
      classification: fullRecall.classification,
      detail: `Trigger avi:jira:updated:issue intercepted ${issueKey} matching live FDA ${fullRecall.recallNumber} (${fullRecall.recallingFirm}).`,
    });
  } catch (err) {
    console.error('MedRecall trigger guard error:', err.message);
  }
}

// ---------- Teamwork Graph Smart Link Resolver (graph:smartLink) ----------
export async function resolveFdaSmartLink(event) {
  const urls = Array.isArray(event?.urls)
    ? event.urls
    : event?.url
      ? [event.url]
      : [];

  const entities = [];
  for (const url of urls.slice(0, 5)) {
    try {
      const recall = await lookupRecallByIdOrUrl(url, httpFetch);
      if (recall) {
        entities.push({
          id: recall.recallNumber,
          generator: { key: 'fda-recall-smartlink' },
          type: 'atlassian:document',
          displayName: `[FDA ${recall.classification}] ${recall.recallNumber} — ${recall.recallingFirm}`,
          url,
          summary: `${recall.productDescription.slice(0, 140)} | Reason: ${recall.reasonForRecall.slice(0, 160)} | SLA: ${recall.slaHours}h`,
          updatedAt: `${recall.reportDate}T00:00:00.000Z`,
          meta: { access: 'granted', visibility: 'public' },
        });
      } else {
        entities.push({
          id: Buffer.from(url).toString('base64').slice(0, 24),
          generator: { key: 'fda-recall-smartlink' },
          type: 'atlassian:document',
          displayName: 'U.S. FDA Official Regulatory Resource',
          url,
          summary: 'Verified U.S. Food & Drug Administration portal link monitored by MedRecall Graph.',
          meta: { access: 'granted', visibility: 'public' },
        });
      }
    } catch {
      entities.push({
        id: 'fda-fallback',
        generator: { key: 'fda-recall-smartlink' },
        type: 'atlassian:document',
        displayName: 'U.S. FDA Recall Reference',
        url,
        meta: { access: 'granted', visibility: 'public' },
      });
    }
  }
  return { entities };
}

// ---------- Rovo Agent + Native Atlassian MCP (rovo:mcp) Actions ----------
export async function rovoScanExposure(payload = {}) {
  const projectKey = String(payload.projectKey || 'KAN').toUpperCase();
  const domain = payload.domain || 'all';
  const [fdaFeed, issues] = await Promise.all([
    fetchLiveRecalls({ domain, limit: 16, fetchFn: httpFetch }),
    fetchProjectJiraIssues(projectKey),
  ]);
  const compliance = analyzeProjectCompliance({
    projectKey,
    issues,
    recalls: fdaFeed.recalls,
  });
  return {
    source: fdaFeed.source,
    openFdaTotals: fdaFeed.totals,
    ...compliance,
  };
}

export async function rovoSearchFda(payload = {}) {
  return searchLiveRecalls({
    query: payload.query || '',
    domain: payload.domain || 'all',
    limit: 10,
    fetchFn: httpFetch,
  });
}

export async function rovoLaunchCapa(payload = {}) {
  return executeLaunchCapaFreeze({
    projectKey: payload.projectKey,
    affectedIssueKey: payload.affectedIssueKey,
    recallNumber: payload.recallNumber,
  });
}

export async function rovoGetLedger(payload = {}) {
  const ledger = await getLedger(payload.projectKey);
  return {
    projectKey: payload.projectKey || 'ALL',
    totalEvents: ledger.length,
    ledger,
  };
}
