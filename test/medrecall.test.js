import assert from 'node:assert/strict';
import {
  fetchLiveRecalls,
  searchLiveRecalls,
  lookupRecallByIdOrUrl,
} from '../src/engine/openFdaClient.js';
import {
  analyzeProjectCompliance,
  buildCapaAdfDocument,
  buildLiveSeedIssuePayloads,
  buildComplianceMarkdownReport,
} from '../src/engine/recallEngine.js';

async function runTests() {
  // 1. Live openFDA API integration check (real network call to api.fda.gov)
  const live = await fetchLiveRecalls({ domain: 'all', limit: 10 });
  assert.ok(live.recalls.length >= 6, 'Should fetch live openFDA device & drug recalls');
  assert.ok(live.totals.device > 10000, 'openFDA device total should be >10,000');
  assert.ok(live.totals.drug > 5000, 'openFDA drug total should be >5,000');
  console.log(
    `PASS [1/5] Live openFDA API OK: device=${live.totals.device}, drug=${live.totals.drug}, sample=${live.recalls[0].recallNumber} (${live.recalls[0].recallingFirm})`
  );

  // 2. Dynamic Live Seeder + Deterministic Collision Engine
  const drafts = buildLiveSeedIssuePayloads(live.recalls);
  assert.equal(drafts.length, 6, 'Should generate 6 realistic MedTech/Pharma Jira issue payloads');
  const mockJiraIssues = drafts.map((d, idx) => ({
    key: `MED-${idx + 1}`,
    summary: d.summary,
    description: d.description,
    status: idx < 3 ? 'In Progress' : 'Done',
    priority: idx === 0 ? 'Highest' : 'Medium',
    assignee: 'Dr. Maya Lin',
    labels: d.labels,
    linkedIssues: [],
  }));

  const compliance = analyzeProjectCompliance({
    projectKey: 'MED',
    issues: mockJiraIssues,
    recalls: live.recalls,
  });
  assert.ok(compliance.counts.exposed >= 2, `Expected >=2 exposed tickets, got ${compliance.counts.exposed}`);
  assert.ok(compliance.counts.clear >= 2, `Expected >=2 clear tickets, got ${compliance.counts.clear}`);
  assert.ok(compliance.complianceScore < 80, 'Exposed project should reduce compliance score');
  console.log(
    `PASS [2/5] Supply-Chain Collision Engine OK: verdict=${compliance.verdict}, score=${compliance.complianceScore}/100, exposed=${compliance.counts.exposed}, clear=${compliance.counts.clear}`
  );

  // 3. Exact FDA Recall Lookup (Smart Link resolution)
  const first = live.recalls[0];
  const resolved = await lookupRecallByIdOrUrl(first.recallNumber);
  assert.ok(resolved, 'Should resolve real FDA recall number');
  assert.equal(resolved.recallNumber, first.recallNumber);
  console.log(
    `PASS [3/5] Live FDA Smart Link Lookup OK: ${resolved.recallNumber} -> ${resolved.fdaUrl}`
  );

  // 4. Live Keyword Search against openFDA
  const searchRes = await searchLiveRecalls({ query: 'infusion', domain: 'device', limit: 4 });
  assert.ok(searchRes.recalls.length >= 1, 'Should find real FDA recalls for "infusion"');
  console.log(
    `PASS [4/5] Live openFDA Keyword Search OK: query="infusion" returned ${searchRes.recalls.length} real records`
  );

  // 5. FDA 21 CFR Part 820 CAPA ADF & Markdown Sign-Off Report Generation
  const adf = buildCapaAdfDocument({
    affectedIssueKey: 'MED-1',
    affectedSummary: mockJiraIssues[0].summary,
    recall: first,
  });
  assert.equal(adf.type, 'doc');
  assert.ok(adf.content.length >= 6, 'CAPA ADF should contain structured sections');
  const report = buildComplianceMarkdownReport({
    compliance,
    recalls: live.recalls,
    ledger: [
      {
        timestamp: new Date().toISOString(),
        action: 'CAPA_FREEZE_LAUNCHED',
        issueKey: 'MED-1',
        recallNumber: first.recallNumber,
        detail: 'Unit test audit entry',
      },
    ],
  });
  assert.ok(report.includes('21 CFR Part 820'), 'Report must cite 21 CFR Part 820');
  assert.ok(report.includes(first.recallNumber), 'Report must include live recall number');
  console.log('PASS [5/5] 21 CFR Part 820 CAPA ADF & Audit Report OK');

  console.log('\nALL 5 MEDRECALL GRAPH LIVE INTEGRATION TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
