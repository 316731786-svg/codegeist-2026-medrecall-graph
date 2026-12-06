/**
 * Deterministic FDA Recall x Jira Supply-Chain Collision Engine
 * Zero hallucination: every match cites exact FDA recall numbers, firm names, and matched product tokens.
 */

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'are', 'was', 'were',
  'medical', 'device', 'devices', 'system', 'systems', 'product', 'products', 'unit',
  'units', 'kit', 'kits', 'set', 'sets', 'pack', 'packs', 'box', 'case', 'cases',
  'bottle', 'bottles', 'tablet', 'tablets', 'capsule', 'capsules', 'solution',
  'sterile', 'single', 'use', 'only', 'distributed', 'manufactured', 'containing',
  'recalled', 'recall', 'company', 'corp', 'corporation', 'inc', 'llc', 'ltd',
  'usa', 'health', 'healthcare', 'laboratories', 'laboratory', 'pharmaceutical',
  'pharmaceuticals', 'pharma', 'surgical', 'clinical', 'hospital', 'patient',
  'model', 'part', 'lot', 'code', 'number', 'batch', 'size', 'series', 'type',
  'class', 'fda', 'jira', 'task', 'epic', 'story', 'update', 'review', 'check',
  'supply', 'chain', 'component', 'module', 'release', 'sprint', 'production',
  'qa', 'qc', 'capa', 'compliance', 'audit', 'verification', 'validation', 'test',
  'per', 'each', 'all', 'not', 'non', 'may', 'can', 'has', 'have', 'been', 'will',
  'body', 'wash', 'care', 'plus', 'pro', 'mini', 'max', 'standard', 'custom',
]);

export function extractSignificantTokens(text) {
  const raw = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, ' ')
    .split(/\s+/);
  const out = new Set();
  for (const tok of raw) {
    if (tok.length < 4) continue;
    if (/^\d+$/.test(tok)) continue;
    if (STOP_WORDS.has(tok)) continue;
    out.add(tok);
  }
  return out;
}

export function extractRecallSignature(recall) {
  const firmTokens = extractSignificantTokens(recall.recallingFirm);
  const productTokens = extractSignificantTokens(
    `${recall.productDescription.slice(0, 220)}`
  );
  // Pick top distinctive product keywords (prefer technical nouns / drug / component names)
  const productList = [...productTokens].slice(0, 14);
  const firmList = [...firmTokens].slice(0, 5);
  return {
    recallNumberLower: String(recall.recallNumber || '').toLowerCase(),
    firmTokens: new Set(firmList),
    productTokens: new Set(productList),
  };
}

export function extractAdfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(extractAdfText).join(' ');
  if (typeof node === 'object') {
    const parts = [];
    if (typeof node.text === 'string') parts.push(node.text);
    if (node.attrs?.url) parts.push(node.attrs.url);
    if (node.content) parts.push(extractAdfText(node.content));
    return parts.join(' ');
  }
  return '';
}

export function matchIssueAgainstRecalls(issue, recalls) {
  const labelsText = (issue.labels || []).join(' ');
  const fullText = `${issue.key} ${issue.summary} ${issue.description || ''} ${labelsText}`.toLowerCase();
  const issueTokens = extractSignificantTokens(fullText);

  const matches = [];
  for (const recall of recalls) {
    const sig = extractRecallSignature(recall);
    const exactRecallHit =
      sig.recallNumberLower &&
      sig.recallNumberLower !== 'unknown' &&
      fullText.includes(sig.recallNumberLower);

    const matchedFirm = [...sig.firmTokens].filter((t) => issueTokens.has(t));
    const matchedProduct = [...sig.productTokens].filter((t) => issueTokens.has(t));

    // Deterministic matching threshold to prevent false positives:
    // Exact recall ID hit OR (>=1 firm token + >=1 product token) OR (>=2 distinct product tokens)
    const isHit =
      exactRecallHit ||
      (matchedFirm.length >= 1 && matchedProduct.length >= 1) ||
      matchedProduct.length >= 2;

    if (!isHit) continue;

    let confidence = 0;
    if (exactRecallHit) confidence = 99;
    else {
      confidence = Math.min(
        96,
        52 + matchedFirm.length * 18 + matchedProduct.length * 14
      );
    }

    matches.push({
      recallNumber: recall.recallNumber,
      domain: recall.domain,
      classification: recall.classification,
      severityTier: recall.severityTier,
      slaHours: recall.slaHours,
      recallingFirm: recall.recallingFirm,
      productSnippet: recall.productDescription.slice(0, 150),
      reasonSnippet: recall.reasonForRecall.slice(0, 180),
      reportDate: recall.reportDate,
      fdaUrl: recall.fdaUrl,
      regulation: recall.regulation,
      confidence,
      matchedTokens: [
        ...(exactRecallHit ? [recall.recallNumber] : []),
        ...matchedFirm.map((t) => `firm:${t}`),
        ...matchedProduct,
      ],
    });
  }

  matches.sort((a, b) => {
    const rank = { CLASS_I: 3, CLASS_II: 2, CLASS_III: 1 };
    const r = (rank[b.severityTier] || 0) - (rank[a.severityTier] || 0);
    if (r !== 0) return r;
    return b.confidence - a.confidence;
  });

  const labels = (issue.labels || []).map((l) => String(l).toLowerCase());
  const isAlreadyFrozen = labels.includes('fda-recall-hold');
  const isCapaTicket =
    labels.includes('medrecall-capa') ||
    /^\[CAPA/i.test(issue.summary || '');
  const hasLinkedCapa = (issue.linkedIssues || []).some(
    (l) => /capa/i.test(l.summary || '') || /block/i.test(l.relation || '')
  );

  let exposureLevel = 'CLEAR';
  let riskScore = 0;

  if (matches.length > 0 && !isCapaTicket) {
    const top = matches[0];
    const base =
      top.severityTier === 'CLASS_I'
        ? 92
        : top.severityTier === 'CLASS_II'
          ? 74
          : 44;
    const mitigationDiscount = (isAlreadyFrozen ? 18 : 0) + (hasLinkedCapa ? 22 : 0);
    riskScore = Math.max(15, Math.min(100, base - mitigationDiscount));
    if (top.severityTier === 'CLASS_I' && !hasLinkedCapa) {
      exposureLevel = 'CRITICAL_FREEZE';
    } else if (!hasLinkedCapa) {
      exposureLevel = 'CAPA_REQUIRED';
    } else {
      exposureLevel = 'MITIGATED_HOLD';
    }
  }

  return {
    key: issue.key,
    summary: issue.summary,
    status: issue.status || 'To Do',
    priority: issue.priority || 'Medium',
    assignee: issue.assignee || 'Unassigned',
    labels: issue.labels || [],
    updated: issue.updated || '',
    isAlreadyFrozen,
    isCapaTicket,
    hasLinkedCapa,
    exposureLevel,
    riskScore,
    matches,
  };
}

export function analyzeProjectCompliance({ projectKey, issues, recalls }) {
  const evaluated = (issues || []).map((it) => matchIssueAgainstRecalls(it, recalls || []));
  const nonCapa = evaluated.filter((i) => !i.isCapaTicket);
  const capaTickets = evaluated.filter((i) => i.isCapaTicket);

  const criticalCount = nonCapa.filter((i) => i.exposureLevel === 'CRITICAL_FREEZE').length;
  const capaRequiredCount = nonCapa.filter((i) => i.exposureLevel === 'CAPA_REQUIRED').length;
  const mitigatedCount = nonCapa.filter((i) => i.exposureLevel === 'MITIGATED_HOLD').length;
  const clearCount = nonCapa.filter((i) => i.exposureLevel === 'CLEAR').length;
  const exposedCount = criticalCount + capaRequiredCount + mitigatedCount;

  const penalty = criticalCount * 32 + capaRequiredCount * 18 + mitigatedCount * 5;
  const complianceScore = nonCapa.length === 0 ? 100 : Math.max(8, Math.min(100, 100 - penalty));

  const verdict =
    criticalCount > 0
      ? 'RELEASE_HOLD'
      : capaRequiredCount > 0
        ? 'CAPA_REQUIRED'
        : 'COMPLIANT';

  // Sort highest risk first
  evaluated.sort((a, b) => b.riskScore - a.riskScore);

  return {
    projectKey,
    analyzedAt: new Date().toISOString(),
    complianceScore,
    verdict,
    counts: {
      totalIssues: nonCapa.length,
      capaTickets: capaTickets.length,
      exposed: exposedCount,
      criticalFreeze: criticalCount,
      capaRequired: capaRequiredCount,
      mitigatedHold: mitigatedCount,
      clear: clearCount,
    },
    issues: evaluated,
  };
}

export function buildCapaAdfDocument({ affectedIssueKey, affectedSummary, recall }) {
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [
          {
            type: 'text',
            text: `FDA 21 CFR Part 820 CAPA Investigation — ${recall.recallNumber} (${recall.classification})`,
          },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Impacted Jira Work Item: ', marks: [{ type: 'strong' }] },
          { type: 'text', text: `${affectedIssueKey} — ${affectedSummary}` },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Recalling Firm: ', marks: [{ type: 'strong' }] },
          { type: 'text', text: `${recall.recallingFirm} | Domain: ${recall.domain.toUpperCase()} | Report Date: ${recall.reportDate}` },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Regulatory SLA: ', marks: [{ type: 'strong' }] },
          { type: 'text', text: `${recall.slaHours} hours (${recall.regulation})` },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Recalled Product: ', marks: [{ type: 'strong' }] },
          { type: 'text', text: recall.productDescription.slice(0, 420) },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'FDA Recall Reason: ', marks: [{ type: 'strong' }] },
          { type: 'text', text: recall.reasonForRecall.slice(0, 420) },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Official FDA Reference: ', marks: [{ type: 'strong' }] },
          {
            type: 'text',
            text: recall.fdaUrl,
            marks: [{ type: 'link', attrs: { href: recall.fdaUrl } }],
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 3 },
        content: [{ type: 'text', text: 'Mandatory 21 CFR §820.100 Containment & CAPA Checklist' }],
      },
      {
        type: 'bulletList',
        content: [
          'Quarantine affected incoming lots / supplier components and freeze downstream release.',
          'Verify Bill of Materials (BOM) and Lot/UDI traceability against FDA code_info.',
          'Document Root Cause Investigation & Supplier Corrective Action Request (SCAR).',
          'Obtain dual QA/RA Director electronic sign-off before removing fda-recall-hold label.',
        ].map((line) => ({
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: line }] }],
        })),
      },
    ],
  };
}

export function buildFreezeCommentAdf({ capaKey, recall, triggerMode = false }) {
  const headline = triggerMode
    ? `⛔ MedRecall Automated Compliance Guard Triggered (${recall.recallNumber})`
    : `🚨 Release Frozen by MedRecall FDA Graph — Linked CAPA: ${capaKey}`;
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: headline, marks: [{ type: 'strong' }] }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: `Live openFDA Enforcement Match: ${recall.recallNumber} (${recall.classification}) — ${recall.recallingFirm}. Reason: ${recall.reasonForRecall.slice(0, 260)}. Required SLA: ${recall.slaHours}h under ${recall.regulation}.`,
          },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Official FDA Record: ' },
          {
            type: 'text',
            text: recall.fdaUrl,
            marks: [{ type: 'link', attrs: { href: recall.fdaUrl } }],
          },
        ],
      },
    ],
  };
}

export function buildLiveSeedIssuePayloads(recalls) {
  const devices = recalls.filter((r) => r.domain === 'device');
  const drugs = recalls.filter((r) => r.domain === 'drug');
  const r1 = devices[0] || recalls[0];
  const r2 = devices[1] || recalls[1] || r1;
  const r3 = drugs[0] || recalls[2] || r1;

  const shortProd = (r) =>
    (r?.productDescription || 'Medical Component')
      .split(/[.;,]/)[0]
      .trim()
      .slice(0, 68);

  return [
    {
      summary: `[BOM-Supplier] Surgical Tray Assembly — ${shortProd(r1)}`,
      description: `Incoming supplier lot validation for Q4 hospital kit release. Component sourced from ${r1?.recallingFirm || 'Supplier'}: ${r1?.productDescription?.slice(0, 220) || ''}. Pending final QA release sign-off before shipment.`,
      labels: ['medtech-bom', 'q4-release', 'supplier-lot'],
    },
    {
      summary: `[Device-R&D] Orthopedic Kit Verification — ${shortProd(r2)}`,
      description: `Design transfer and sterilization verification for ${r2?.productDescription?.slice(0, 220) || ''} manufactured by ${r2?.recallingFirm || 'Supplier'}. Scheduled for EU/US regulatory batch release.`,
      labels: ['medtech-rd', 'iso-13485', 'sterilization'],
    },
    {
      summary: `[Pharma-CMC] Clinical Pharmacy Supply — ${shortProd(r3)}`,
      description: `Hospital oncology/formulary packaging and cold-chain release audit for ${r3?.productDescription?.slice(0, 220) || ''} distributed by ${r3?.recallingFirm || 'Pharma Supplier'}.`,
      labels: ['pharma-cmc', 'formulary', 'lot-release'],
    },
    {
      summary: `[QA-Clean] Titanium Cranial Fixation Screw UDI Barcode Audit`,
      description: `Routine ISO 13485 UDI barcode readability audit for internal CNC-machined titanium grade-5 fixation fasteners. Zero external supplier deviations reported.`,
      labels: ['qa-audit', 'udi-compliant'],
    },
    {
      summary: `[Software-SaMD] IEC 62304 Firmware Checksum Verification v4.2`,
      description: `Automated SHA-256 firmware signature verification and static code analysis for infusion monitor telemetry display software. All verification protocols passed.`,
      labels: ['samd', 'iec-62304'],
    },
    {
      summary: `[Facility-GMP] ISO Class 7 Cleanroom Particulate Quarterly Calibration`,
      description: `Scheduled HEPA filter pressure differential and viable particulate sensor calibration for Packaging Suite B. Certificate renewed through Q2 2027.`,
      labels: ['gmp-facility', 'calibration'],
    },
  ];
}

export function buildComplianceMarkdownReport({ compliance, recalls, ledger }) {
  const lines = [
    `# MedRecall Graph — FDA 21 CFR Part 820 / ISO 13485 Compliance Sign-Off Report`,
    ``,
    `- **Jira Project**: \`${compliance.projectKey}\``,
    `- **Generated (UTC)**: \`${compliance.analyzedAt}\``,
    `- **Verdict**: **${compliance.verdict}** (Compliance Score: **${compliance.complianceScore}/100**)`,
    `- **Live openFDA Records Cross-Checked**: ${recalls.length} active device & drug enforcement actions`,
    `- **Impact Summary**: ${compliance.counts.criticalFreeze} Critical Freeze | ${compliance.counts.capaRequired} CAPA Required | ${compliance.counts.mitigatedHold} Mitigated Hold | ${compliance.counts.clear} Clear`,
    ``,
    `## Impacted Jira Work Items`,
  ];

  const exposed = compliance.issues.filter((i) => i.matches.length > 0 && !i.isCapaTicket);
  if (!exposed.length) {
    lines.push(`- No active FDA recall exposures detected in project \`${compliance.projectKey}\`.`);
  } else {
    for (const it of exposed) {
      const m = it.matches[0];
      lines.push(
        `- **${it.key}** (${it.exposureLevel}, Risk ${it.riskScore}/100): ${it.summary}`,
        `  - FDA Match: \`${m.recallNumber}\` (${m.classification}) — ${m.recallingFirm}`,
        `  - Evidence Tokens: \`${m.matchedTokens.join(', ')}\` | SLA: ${m.slaHours}h`,
        `  - Official FDA Record: ${m.fdaUrl}`
      );
    }
  }

  lines.push(``, `## Immutable Compliance Audit Trail (${(ledger || []).length} events)`);
  for (const ev of (ledger || []).slice(0, 15)) {
    lines.push(
      `- \`${ev.timestamp}\` | **${ev.action}** | Issue \`${ev.issueKey}\` | FDA \`${ev.recallNumber || 'N/A'}\` | ${ev.detail}`
    );
  }
  return lines.join('\n');
}
