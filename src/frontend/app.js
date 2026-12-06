import { invoke, view } from '@forge/bridge';

let currentProjectKey = null;
let currentIssueKey = null;
let currentMode = 'project'; // 'project' | 'issue'
let currentDomain = 'all';
let currentSearchQuery = '';
let latestState = null;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showBanner(msg, type = 'info') {
  const el = document.getElementById('statusBanner');
  el.textContent = msg;
  el.className = `banner ${type === 'error' ? 'banner-error' : type === 'success' ? 'banner-success' : ''}`;
}

function hideBanner() {
  document.getElementById('statusBanner').className = 'banner hidden';
}

function scoreColor(score) {
  if (score >= 85) return '#10b981';
  if (score >= 60) return '#f59e0b';
  return '#f43f5e';
}

function scoreTone(score) {
  if (score >= 85) return 'go';
  if (score >= 60) return 'caution';
  return 'hold';
}

function verdictPillClass(verdict) {
  if (verdict === 'COMPLIANT') return 'pill-go';
  if (verdict === 'CAPA_REQUIRED') return 'pill-caution';
  return 'pill-hold';
}

function exposureBadge(level) {
  switch (level) {
    case 'CRITICAL_FREEZE':
      return { cls: 'pill-hold', cardCls: 'card-critical', label: 'CRITICAL FREEZE (24h SLA)' };
    case 'CAPA_REQUIRED':
      return { cls: 'pill-caution', cardCls: 'card-capa', label: 'CAPA REQUIRED (72h SLA)' };
    case 'MITIGATED_HOLD':
      return { cls: 'pill-fda', cardCls: 'card-mitigated', label: 'FROZEN & CAPA LINKED' };
    default:
      return { cls: 'pill-go', cardCls: 'card-clear', label: 'FDA CLEAR' };
  }
}

function renderIssueCardHtml(it) {
  const badge = exposureBadge(it.exposureLevel);
  const topMatch = it.matches?.[0];

  const matchHtml = topMatch
    ? `
      <div class="match-box ${topMatch.severityTier === 'CLASS_II' ? 'match-class2' : ''}">
        <div class="match-head">
          <div>
            <span class="pill ${topMatch.severityTier === 'CLASS_I' ? 'pill-hold' : 'pill-caution'}">${esc(topMatch.classification)}</span>
            <strong>${esc(topMatch.recallNumber)}</strong> — ${esc(topMatch.recallingFirm)}
          </div>
          <span class="text-muted">Confidence ${topMatch.confidence}% · Reported ${esc(topMatch.reportDate)}</span>
        </div>
        <div class="match-detail"><strong>Product:</strong> ${esc(topMatch.productSnippet)}</div>
        <div class="match-detail"><strong>FDA Reason:</strong> ${esc(topMatch.reasonSnippet)}</div>
        <div class="match-tokens">
          ${topMatch.matchedTokens.map((t) => `<span class="token-chip">${esc(t)}</span>`).join('')}
          <a class="fda-link" href="${esc(topMatch.fdaUrl)}" target="_blank" rel="noopener noreferrer">Official FDA Record ↗</a>
        </div>
      </div>`
    : `<div class="issue-meta"><span class="text-go">✓ Zero live U.S. FDA Device/Drug recall collisions detected.</span></div>`;

  const actionBtn =
    topMatch && !it.isCapaTicket && !it.hasLinkedCapa
      ? `<button class="btn-danger" type="button" data-capa-issue="${esc(it.key)}" data-capa-recall="${esc(topMatch.recallNumber)}">🚨 Freeze &amp; Launch 21 CFR 820 CAPA</button>`
      : it.isCapaTicket
        ? `<span class="pill pill-rovo">CAPA TICKET</span>`
        : it.hasLinkedCapa
          ? `<span class="pill pill-fda">CAPA ACTIVE</span>`
          : '';

  return `
    <div class="issue-card ${badge.cardCls}">
      <div class="issue-top">
        <div>
          <div>
            <span class="issue-key">${esc(it.key)}</span>
            <span class="issue-title">${esc(it.summary)}</span>
          </div>
          <div class="issue-meta">
            <span>Status: <strong>${esc(it.status)}</strong></span>
            <span>Owner: <strong>${esc(it.assignee)}</strong></span>
            <span>Labels: <strong>${esc((it.labels || []).join(', ') || 'None')}</strong></span>
          </div>
        </div>
        <div class="issue-actions">
          <span class="pill ${badge.cls}">${badge.label}</span>
          ${actionBtn}
        </div>
      </div>
      ${matchHtml}
    </div>`;
}

function renderFdaFeed(recalls) {
  const container = document.getElementById('fdaFeedList');
  if (!recalls?.length) {
    container.innerHTML = '<div class="panel text-muted">No openFDA enforcement records matched your filter.</div>';
    return;
  }
  container.innerHTML = recalls
    .map((r) => {
      const clsPill = r.severityTier === 'CLASS_I' ? 'pill-hold' : r.severityTier === 'CLASS_II' ? 'pill-caution' : 'pill-neutral';
      return `
        <div class="issue-card ${r.severityTier === 'CLASS_I' ? 'card-critical' : 'card-capa'}">
          <div class="issue-top">
            <div>
              <div>
                <span class="issue-key">${esc(r.recallNumber)}</span>
                <span class="pill ${clsPill}">${esc(r.classification)}</span>
                <span class="pill pill-fda">${esc(r.domain.toUpperCase())}</span>
                <strong class="issue-title"> ${esc(r.recallingFirm)}</strong>
              </div>
              <div class="issue-meta">
                <span>Report Date: <strong>${esc(r.reportDate)}</strong></span>
                <span>Status: <strong>${esc(r.status)}</strong></span>
                <span>SLA: <strong>${r.slaHours}h</strong></span>
                <span>Location: <strong>${esc(r.cityState || 'U.S.')}</strong></span>
              </div>
            </div>
            <a class="fda-link" href="${esc(r.fdaUrl)}" target="_blank" rel="noopener noreferrer">FDA Portal ↗</a>
          </div>
          <div class="match-detail"><strong>Recalled Product:</strong> ${esc(r.productDescription.slice(0, 260))}</div>
          <div class="match-detail"><strong>Reason for Recall:</strong> ${esc(r.reasonForRecall.slice(0, 260))}</div>
        </div>`;
    })
    .join('');
}

function renderLedger(ledger) {
  const el = document.getElementById('ledgerList');
  if (!ledger?.length) {
    el.innerHTML = '<div class="text-muted helper-text">No compliance actions recorded yet. Launch a CAPA freeze or seed demo tickets to record immutable Forge Storage audit events.</div>';
    return;
  }
  el.innerHTML = ledger
    .map(
      (ev) => `
      <div class="ledger-item">
        <div class="ledger-head">
          <div>
            <span class="pill pill-rovo">${esc(ev.action)}</span>
            <span class="issue-key"> ${esc(ev.issueKey || '')}</span>
          </div>
          <span class="text-dim">${esc(String(ev.timestamp || '').replace('T', ' ').slice(0, 19))} UTC</span>
        </div>
        <div class="ledger-detail">${esc(ev.detail)}</div>
      </div>`
    )
    .join('');
}

function renderDashboard(data) {
  latestState = data;
  const fda = data.fdaFeed || { totals: {}, recalls: [] };
  const comp = data.compliance;

  document.getElementById('contextMeta').textContent =
    `Project ${data.projectKey || '—'} · Live openFDA (${(fda.totals?.device || 0).toLocaleString()} Device + ${(fda.totals?.drug || 0).toLocaleString()} Drug Recalls)`;

  if (data.jiraError) {
    showBanner(`Jira API Notice: ${data.jiraError}`, 'error');
  }

  // Compact Issue Panel mode
  if (currentMode === 'issue' && data.singleIssue) {
    document.getElementById('appShell').classList.add('compact-issue-panel');
    document.getElementById('projectPageView').classList.add('hidden');
    document.getElementById('issuePanelView').classList.remove('hidden');
    document.getElementById('seedBtn').classList.add('hidden');

    const badge = exposureBadge(data.singleIssue.exposureLevel);
    const vEl = document.getElementById('verdictBadge');
    vEl.textContent = badge.label;
    vEl.className = `pill ${badge.cls}`;
    document.getElementById('singleIssueCard').innerHTML = renderIssueCardHtml(data.singleIssue);
    return;
  }

  // Full Project Page mode
  document.getElementById('projectKeyTag').textContent = `JIRA: ${data.projectKey || '—'}`;
  document.getElementById('statDeviceTotal').textContent = (fda.totals?.device || 0).toLocaleString();
  document.getElementById('statDrugTotal').textContent = (fda.totals?.drug || 0).toLocaleString();
  document.getElementById('statJiraTotal').textContent = String(comp?.counts?.totalIssues ?? 0);
  document.getElementById('statLedgerTotal').textContent = String((data.ledger || []).length);

  const score = comp?.complianceScore ?? 100;
  const verdict = comp?.verdict || 'COMPLIANT';
  const vEl = document.getElementById('verdictBadge');
  vEl.textContent = `VERDICT: ${verdict}`;
  vEl.className = `pill ${verdictPillClass(verdict)}`;

  const scoreEl = document.getElementById('gaugeScore');
  scoreEl.textContent = String(score);
  scoreEl.className = `gauge-score text-${scoreTone(score)}`;

  const circumference = 2 * Math.PI * 74;
  const circle = document.getElementById('gaugeCircle');
  circle.setAttribute('stroke', scoreColor(score));
  circle.setAttribute('stroke-dashoffset', String(circumference * (1 - score / 100)));

  document.getElementById('cntExposed').textContent = String(comp?.counts?.exposed ?? 0);
  document.getElementById('cntCapa').textContent = String(comp?.counts?.capaTickets ?? 0);
  document.getElementById('cntClear').textContent = String(comp?.counts?.clear ?? 0);

  const issues = comp?.issues || [];
  const hasExposed = (comp?.counts?.exposed ?? 0) > 0;
  const emptyHint = document.getElementById('impactEmptyHint');
  if (issues.length === 0 || !hasExposed) {
    emptyHint.classList.remove('hidden');
  } else {
    emptyHint.classList.add('hidden');
  }

  document.getElementById('impactList').innerHTML = issues.length
    ? issues.map(renderIssueCardHtml).join('')
    : '<div class="panel text-muted">No Jira work items found in this project yet. Click "Seed 6 Real MedTech Issues" above to create live test tickets matched against today\'s FDA recalls.</div>';

  renderFdaFeed(fda.recalls);
  renderLedger(data.ledger);

  // Pre-fill Smart Link tester with a real live recall number
  const slInput = document.getElementById('smartLinkInput');
  if (slInput && !slInput.value && fda.recalls?.[0]?.recallNumber) {
    slInput.value = fda.recalls[0].recallNumber;
  }
}

async function loadDashboard() {
  try {
    const data = await invoke('getDashboardData', {
      projectKey: currentProjectKey,
      issueKey: currentIssueKey,
      mode: currentMode,
      domain: currentDomain,
      searchQuery: currentSearchQuery,
    });
    renderDashboard(data);
  } catch (err) {
    showBanner(`Failed to load live MedRecall telemetry: ${err.message}`, 'error');
  }
}

async function handleSeedProject(btn) {
  if (!currentProjectKey) return;
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Creating 6 real Jira tickets...';
  showBanner('Fetching today\'s live openFDA recalls and creating 6 real MedTech/Pharma tickets in your Jira project...', 'info');
  try {
    const res = await invoke('seedMedTechProject', { projectKey: currentProjectKey });
    showBanner(`Created ${res.createdKeys.length} real Jira issues (${res.createdKeys.join(', ')}). Re-running live FDA collision scan...`, 'success');
    await loadDashboard();
  } catch (err) {
    showBanner(`Seed failed: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

async function handleLaunchCapa(btn) {
  const affectedIssueKey = btn.dataset.capaIssue;
  const recallNumber = btn.dataset.capaRecall;
  btn.disabled = true;
  btn.textContent = 'Creating CAPA & Freezing...';
  showBanner(`Creating 21 CFR §820.100 CAPA ticket in Jira, linking Blocker, and tagging ${affectedIssueKey} with fda-recall-hold...`, 'info');
  try {
    const res = await invoke('launchCapaFreeze', {
      projectKey: currentProjectKey,
      affectedIssueKey,
      recallNumber,
    });
    showBanner(`Success! Created real Jira CAPA ${res.capaKey}, linked to ${res.affectedIssueKey}, added fda-recall-hold label & compliance freeze comment.`, 'success');
    await loadDashboard();
  } catch (err) {
    showBanner(`CAPA freeze failed: ${err.message}`, 'error');
    btn.disabled = false;
    btn.textContent = '🚨 Freeze & Launch 21 CFR 820 CAPA';
  }
}

// Event delegation (100% strict Forge CSP compliant)
document.addEventListener('click', (e) => {
  const capaBtn = e.target.closest('[data-capa-issue]');
  if (capaBtn) {
    handleLaunchCapa(capaBtn);
    return;
  }

  const tabBtn = e.target.closest('.tab-btn');
  if (tabBtn) {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
    tabBtn.classList.add('active');
    document.getElementById(`tab-${tabBtn.dataset.tab}`).classList.add('active');
    return;
  }

  const filterBtn = e.target.closest('.filter-chip');
  if (filterBtn) {
    document.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
    filterBtn.classList.add('active');
    currentDomain = filterBtn.dataset.domain;
    loadDashboard();
  }
});

document.getElementById('refreshBtn').addEventListener('click', () => {
  hideBanner();
  loadDashboard();
});

document.getElementById('seedBtn').addEventListener('click', (e) => handleSeedProject(e.currentTarget));
document.getElementById('seedBtnInline').addEventListener('click', (e) => handleSeedProject(e.currentTarget));

document.getElementById('fdaSearchBtn').addEventListener('click', () => {
  currentSearchQuery = document.getElementById('fdaSearchInput').value.trim();
  loadDashboard();
});

document.getElementById('fdaClearBtn').addEventListener('click', () => {
  document.getElementById('fdaSearchInput').value = '';
  currentSearchQuery = '';
  loadDashboard();
});

document.getElementById('exportReportBtn').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Compiling...';
  try {
    const res = await invoke('exportAuditReport', { projectKey: currentProjectKey });
    document.getElementById('reportOutput').textContent = res.markdown;
    showBanner('Compiled 21 CFR Part 820 / ISO 13485 compliance sign-off report from live Jira & openFDA state.', 'success');
  } catch (err) {
    showBanner(`Report export failed: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Generate Report';
  }
});

document.getElementById('smartLinkTestBtn').addEventListener('click', async () => {
  const input = document.getElementById('smartLinkInput').value.trim();
  if (!input) return;
  document.getElementById('smartLinkOutput').textContent = '// Querying live openFDA via Teamwork Graph Smart Link resolver...';
  try {
    const res = await invoke('previewSmartLink', { urlOrId: input });
    document.getElementById('smartLinkOutput').textContent = JSON.stringify(res, null, 2);
  } catch (err) {
    document.getElementById('smartLinkOutput').textContent = `Error: ${err.message}`;
  }
});

async function bootstrap() {
  try {
    const ctx = await view.getContext();
    currentProjectKey =
      ctx?.extension?.project?.key ||
      (ctx?.extension?.issue?.key ? ctx.extension.issue.key.split('-')[0] : null);
    currentIssueKey = ctx?.extension?.issue?.key || null;
    currentMode = ctx?.extension?.type === 'jira:issuePanel' || (currentIssueKey && !ctx?.extension?.project?.key) ? 'issue' : 'project';
    await loadDashboard();
  } catch (err) {
    showBanner(`Forge Bridge context error: ${err.message}`, 'error');
  }
}

bootstrap();
