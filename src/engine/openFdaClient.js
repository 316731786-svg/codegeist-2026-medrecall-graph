/**
 * Live U.S. openFDA Enforcement API Client (100% official public API, zero PII egress)
 * Endpoints:
 *   - https://api.fda.gov/device/enforcement.json
 *   - https://api.fda.gov/drug/enforcement.json
 */

const OPENFDA_BASE = 'https://api.fda.gov';
const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map();

function formatFdaDate(raw) {
  const s = String(raw || '').trim();
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return s || 'Unknown';
}

function classSeverity(classification) {
  const c = String(classification || '').toUpperCase();
  if (c.includes('CLASS I') && !c.includes('CLASS II') && !c.includes('CLASS III')) {
    return {
      tier: 'CLASS_I',
      label: 'Class I (Life-Threatening)',
      slaHours: 24,
      weight: 45,
      regulation: '21 CFR §7.41 / §820.100 Immediate Quarantine & Recall Hold',
    };
  }
  if (c.includes('CLASS II')) {
    return {
      tier: 'CLASS_II',
      label: 'Class II (Clinical Risk)',
      slaHours: 72,
      weight: 28,
      regulation: '21 CFR §820.100 Formal CAPA & Lot Traceability Audit',
    };
  }
  return {
    tier: 'CLASS_III',
    label: 'Class III (Compliance Notice)',
    slaHours: 168,
    weight: 12,
    regulation: '21 CFR §820.90 Nonconforming Product Review',
  };
}

export function normalizeFdaRecord(raw, domain = 'device') {
  const sev = classSeverity(raw.classification);
  const recallNumber = String(raw.recall_number || raw.event_id || 'UNKNOWN').trim();
  const eventId = String(raw.event_id || '').trim();
  const fdaOfficialUrl =
    domain === 'device'
      ? `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfres/res.cfm?id=${encodeURIComponent(eventId || recallNumber)}`
      : `https://www.accessdata.fda.gov/scripts/ires/index.cfm?Product=${encodeURIComponent(eventId || recallNumber)}`;

  return {
    recallNumber,
    eventId,
    domain, // 'device' | 'drug'
    classification: raw.classification || 'Class II',
    severityTier: sev.tier,
    severityLabel: sev.label,
    slaHours: sev.slaHours,
    riskWeight: sev.weight,
    regulation: sev.regulation,
    status: raw.status || 'Ongoing',
    recallingFirm: raw.recalling_firm || 'Unknown Manufacturer',
    productDescription: String(raw.product_description || '').replace(/\s+/g, ' ').trim(),
    reasonForRecall: String(raw.reason_for_recall || '').replace(/\s+/g, ' ').trim(),
    codeInfo: String(raw.code_info || '').replace(/\s+/g, ' ').trim().slice(0, 260),
    distributionPattern: String(raw.distribution_pattern || 'Nationwide').trim().slice(0, 140),
    reportDate: formatFdaDate(raw.report_date),
    recallInitiationDate: formatFdaDate(raw.recall_initiation_date),
    cityState: [raw.city, raw.state, raw.country].filter(Boolean).join(', '),
    fdaUrl: fdaOfficialUrl,
  };
}

async function fetchJson(url, fetchFn) {
  const now = Date.now();
  const hit = cache.get(url);
  if (hit && now - hit.ts < CACHE_TTL_MS) {
    return hit.data;
  }

  const impl = fetchFn || globalThis.fetch;
  const resp = await impl(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    if (resp.status === 404) {
      return { meta: { results: { total: 0 } }, results: [] };
    }
    throw new Error(`openFDA HTTP ${resp.status} for ${url}`);
  }
  const data = await resp.json();
  cache.set(url, { ts: now, data });
  return data;
}

function escapeOpenFdaTerm(term) {
  return String(term || '')
    .replace(/["'\\()[\]{}+!^~*?:/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function fetchLiveRecalls({ domain = 'all', limit = 16, fetchFn } = {}) {
  const perEndpoint = domain === 'all' ? Math.max(4, Math.ceil(limit / 2)) : limit;
  const endpoints =
    domain === 'device'
      ? ['device']
      : domain === 'drug'
        ? ['drug']
        : ['device', 'drug'];

  const totals = { device: 0, drug: 0 };
  const recalls = [];

  await Promise.all(
    endpoints.map(async (ep) => {
      const url = `${OPENFDA_BASE}/${ep}/enforcement.json?sort=report_date:desc&limit=${perEndpoint}`;
      const json = await fetchJson(url, fetchFn);
      totals[ep] = json?.meta?.results?.total || 0;
      for (const r of json?.results || []) {
        recalls.push(normalizeFdaRecord(r, ep));
      }
    })
  );

  recalls.sort((a, b) => {
    const tierRank = { CLASS_I: 3, CLASS_II: 2, CLASS_III: 1 };
    const dateCmp = String(b.reportDate).localeCompare(String(a.reportDate));
    if (dateCmp !== 0) return dateCmp;
    return (tierRank[b.severityTier] || 0) - (tierRank[a.severityTier] || 0);
  });

  return {
    source: 'U.S. Food & Drug Administration (openFDA Live Enforcement API)',
    fetchedAt: new Date().toISOString(),
    totals,
    recalls: recalls.slice(0, limit),
  };
}

export async function searchLiveRecalls({ query, domain = 'all', limit = 12, fetchFn } = {}) {
  const clean = escapeOpenFdaTerm(query);
  if (!clean) {
    return fetchLiveRecalls({ domain, limit, fetchFn });
  }

  const endpoints =
    domain === 'device'
      ? ['device']
      : domain === 'drug'
        ? ['drug']
        : ['device', 'drug'];

  const perEndpoint = domain === 'all' ? Math.max(4, Math.ceil(limit / 2)) : limit;
  const searchExpr = encodeURIComponent(
    `recall_number:"${clean}" OR recalling_firm:"${clean}" OR product_description:"${clean}" OR reason_for_recall:"${clean}"`
  );

  const recalls = [];
  const totals = { device: 0, drug: 0 };

  await Promise.all(
    endpoints.map(async (ep) => {
      const url = `${OPENFDA_BASE}/${ep}/enforcement.json?search=${searchExpr}&sort=report_date:desc&limit=${perEndpoint}`;
      const json = await fetchJson(url, fetchFn);
      totals[ep] = json?.meta?.results?.total || 0;
      for (const r of json?.results || []) {
        recalls.push(normalizeFdaRecord(r, ep));
      }
    })
  );

  return {
    source: 'U.S. Food & Drug Administration (openFDA Live Enforcement API)',
    query: clean,
    fetchedAt: new Date().toISOString(),
    totals,
    recalls: recalls.slice(0, limit),
  };
}

export async function lookupRecallByIdOrUrl(input, fetchFn) {
  const str = String(input || '').trim();
  const recallNumMatch = str.match(/\b([ZDHC]-\d{4}-\d{4})\b/i);
  const eventIdMatch = str.match(/[?&](?:id|Product)=(\d{4,9})/i);

  const queryTerm = recallNumMatch ? recallNumMatch[1].toUpperCase() : eventIdMatch ? eventIdMatch[1] : escapeOpenFdaTerm(str);
  if (!queryTerm) return null;

  const field = recallNumMatch ? 'recall_number' : eventIdMatch ? 'event_id' : 'product_description';
  for (const ep of ['device', 'drug']) {
    const url = `${OPENFDA_BASE}/${ep}/enforcement.json?search=${encodeURIComponent(`${field}:"${queryTerm}"`)}&limit=1`;
    const json = await fetchJson(url, fetchFn);
    if (json?.results?.length) {
      return normalizeFdaRecord(json.results[0], ep);
    }
  }
  return null;
}
