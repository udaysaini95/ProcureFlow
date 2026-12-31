const state = {
  token: null,
  tokenClaims: null,
  personaEmail: 'priya.nair@contoso-ops.internal',
  clientId: 'power-apps-canvas-client',
  clientSecret: 'canvas-secret-demo-2026',
  requests: [],
  costCenters: [],
  flowRuns: [],
  auditLogs: [],
  selectedRequestId: null,
  idempotencyKey: crypto.randomUUID(),
  apiLogs: []
};

const $ = (id) => document.getElementById(id);

function showToast(message, type = 'info') {
  const el = $('toastBanner');
  el.textContent = message;
  el.className = `toast ${type}`;
  setTimeout(() => {
    if (el.textContent === message) el.className = 'toast hidden';
  }, 5500);
}

function decodeJwtPayload(jwt) {
  try {
    const [, payload] = jwt.split('.');
    const padded = payload.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

async function loggedFetch(url, options = {}) {
  const correlationId = `pf-ui-${crypto.randomUUID().slice(0, 8)}`;
  const headers = {
    'X-Correlation-ID': correlationId,
    ...(options.headers || {})
  };
  if (state.token && !url.startsWith('/oauth/token')) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const started = performance.now();
  const res = await fetch(url, { ...options, headers });
  const durationMs = Math.round(performance.now() - started);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }

  state.apiLogs.unshift({
    timestamp: new Date().toLocaleTimeString(),
    method: options.method || 'GET',
    url,
    status: res.status,
    durationMs,
    correlationId: res.headers.get('X-Correlation-ID') || correlationId,
    idempotencyReplayed: res.headers.get('X-Idempotency-Replayed') === 'true',
    body: json
  });
  if (state.apiLogs.length > 30) state.apiLogs.length = 30;
  renderApiInspector();

  if (!res.ok) {
    const msg = json?.detail || json?.title || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.problem = json;
    err.status = res.status;
    throw err;
  }
  return { data: json, headers: res.headers, status: res.status };
}

async function authenticatePersona() {
  const raw = $('personaSelect').value;
  const [email, clientId, clientSecret] = raw.split('|');
  state.personaEmail = email;
  state.clientId = clientId;
  state.clientSecret = clientSecret;

  const { data } = await loggedFetch('/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret
    }).toString()
  });

  state.token = data.access_token;
  state.tokenClaims = decodeJwtPayload(data.access_token);
  $('authStatusPill').textContent = `OAuth2 JWT Active • ${state.tokenClaims?.role || 'connected'}`;
  renderApiInspector();
}

async function refreshAllData() {
  const [ccRes, reqRes, flowRes, auditRes] = await Promise.all([
    loggedFetch('/api/v1/cost-centers'),
    loggedFetch('/api/v1/requests?limit=50'),
    loggedFetch('/api/v1/flow-runs'),
    loggedFetch('/api/v1/audit-logs')
  ]);

  state.costCenters = ccRes.data.items;
  state.requests = reqRes.data.items;
  state.flowRuns = flowRes.data.items;
  state.auditLogs = auditRes.data.items;

  if (!state.selectedRequestId && state.requests.length > 0) {
    state.selectedRequestId = state.requests[0].id;
  }

  renderCostCenterOptions();
  renderKpis();
  renderRequestsList();
  renderSelectedDetail();
  renderFlowRuns();
  renderAuditAndCostCenters();
}

function renderCostCenterOptions() {
  const select = $('costCenterSelect');
  const prev = select.value;
  select.innerHTML = state.costCenters
    .map((cc) => `<option value="${cc.code}">${cc.code} — ${cc.name} ($${cc.remainingBudget.toLocaleString()} left)</option>`)
    .join('');
  if (prev && state.costCenters.some((c) => c.code === prev)) select.value = prev;
}

function renderKpis() {
  const totalSpend = state.requests.reduce((s, r) => s + r.amount, 0);
  const pending = state.requests.filter((r) => r.status === 'PENDING_APPROVAL').length;
  const synced = state.requests.filter((r) => r.status === 'SYNCED_TO_ERP').length;
  const approvedWaitingSync = state.requests.filter((r) => r.status === 'APPROVED').length;

  $('kpiGrid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Total Requested Spend</div>
      <div class="kpi-value">$${totalSpend.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
      <div class="kpi-sub">${state.requests.length} tracked requests</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Pending Approvals</div>
      <div class="kpi-value">${pending}</div>
      <div class="kpi-sub">Multi-tier governance queue</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Ready for ERP Sync</div>
      <div class="kpi-value">${approvedWaitingSync}</div>
      <div class="kpi-sub">Queued for DailyERPReconciliation</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Synced to ERP</div>
      <div class="kpi-value">${synced}</div>
      <div class="kpi-sub">HMAC-SHA256 verified POs</div>
    </div>
  `;
}

function renderRequestsList() {
  const q = $('searchInput').value.trim().toLowerCase();
  const status = $('statusFilter').value;

  const filtered = state.requests.filter((r) => {
    const matchStatus = status === 'ALL' || r.status === status;
    const matchText =
      !q ||
      r.id.toLowerCase().includes(q) ||
      r.title.toLowerCase().includes(q) ||
      r.vendorName.toLowerCase().includes(q) ||
      r.requesterEmail.toLowerCase().includes(q);
    return matchStatus && matchText;
  });

  const list = $('requestsList');
  if (filtered.length === 0) {
    list.innerHTML = `<div class="detail-empty">No requests match current filter criteria.</div>`;
    return;
  }

  list.innerHTML = filtered
    .map(
      (r) => `
      <div class="req-item ${r.id === state.selectedRequestId ? 'selected' : ''}" data-id="${r.id}">
        <div class="req-top">
          <span class="req-title">${r.id} — ${escapeHtml(r.title)}</span>
          <span class="req-amount">$${r.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
        </div>
        <div class="req-meta">
          <span>${escapeHtml(r.vendorName)}</span>
          <span>• ${r.costCenter}</span>
          <span>• ${escapeHtml(r.requesterEmail)}</span>
        </div>
        <div class="req-meta">
          <span class="badge badge-${r.status}">${r.status}</span>
          <span class="badge badge-${r.riskLevel}">${r.riskLevel} RISK (${r.riskScore})</span>
          <span>Tier: <strong>${r.approvalTier}</strong></span>
          ${r.erpPoNumber ? `<span>PO: <code>${r.erpPoNumber}</code></span>` : ''}
        </div>
      </div>`
    )
    .join('');

  list.querySelectorAll('.req-item').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedRequestId = el.dataset.id;
      renderRequestsList();
      renderSelectedDetail();
    });
  });
}

function renderSelectedDetail() {
  const container = $('requestDetailBody');
  const req = state.requests.find((r) => r.id === state.selectedRequestId);
  if (!req) {
    container.innerHTML = `<div class="detail-empty">Select a request to inspect details.</div>`;
    return;
  }

  const isSelf = req.requesterEmail.toLowerCase() === state.personaEmail.toLowerCase();
  const canDecideScope = (state.tokenClaims?.scp || []).includes('approvals.decide');
  const alreadyDecidedByPersona = req.approvals.some(
    (a) => a.approverEmail.toLowerCase() === state.personaEmail.toLowerCase()
  );

  let actionArea = '';
  if (req.status === 'PENDING_APPROVAL') {
    if (!canDecideScope) {
      actionArea = `<div class="sod-note">Current OAuth2 client (${state.clientId}) lacks 'approvals.decide' scope. Switch persona to Alex Chen, Finance Controller, or VP Ops to approve.</div>`;
    } else if (isSelf) {
      actionArea = `<div class="sod-note">Separation of Duties Policy: ${state.personaEmail} cannot approve their own request.</div>`;
    } else if (alreadyDecidedByPersona) {
      actionArea = `<div class="muted">${state.personaEmail} has already recorded a decision. Remaining approvers: ${req.requiredApprovers.join(', ')}</div>`;
    } else {
      actionArea = `
        <div class="approval-actions">
          <button class="btn btn-approve" id="btnApproveSelected">Approve as ${state.personaEmail}</button>
          <button class="btn btn-reject" id="btnRejectSelected">Reject</button>
        </div>`;
    }
  }

  container.innerHTML = `
    <div class="detail-grid">
      <div><strong>ID:</strong> ${req.id}</div>
      <div><strong>Status:</strong> <span class="badge badge-${req.status}">${req.status}</span></div>
      <div><strong>Vendor:</strong> ${escapeHtml(req.vendorName)} (${escapeHtml(req.vendorEmail)})</div>
      <div><strong>Requester:</strong> ${escapeHtml(req.requesterEmail)}</div>
      <div><strong>Tier:</strong> ${req.approvalTier}</div>
      <div><strong>ERP PO:</strong> ${req.erpPoNumber || 'Pending sync'}</div>
      <div><strong>Correlation ID:</strong> <code>${req.correlationId}</code></div>
      <div><strong>Risk Score:</strong> ${req.riskScore}/100 (${req.riskLevel})</div>
    </div>
    <div class="muted"><strong>Justification:</strong> ${escapeHtml(req.justification)}</div>
    ${req.riskFactors.length ? `<div class="muted"><strong>Risk Factors:</strong> ${req.riskFactors.map(escapeHtml).join('; ')}</div>` : ''}
    <div class="muted"><strong>Required Approvers:</strong> ${req.requiredApprovers.length ? req.requiredApprovers.join(' → ') : 'None (Auto-Approved)'}</div>
    <div class="muted"><strong>Recorded Decisions:</strong> ${
      req.approvals.length
        ? req.approvals.map((a) => `${a.approverEmail}: ${a.decision}`).join(' | ')
        : 'Awaiting first decision'
    }</div>
    ${actionArea}
  `;

  if ($('btnApproveSelected')) {
    $('btnApproveSelected').addEventListener('click', () => handleDecision(req.id, 'APPROVED'));
  }
  if ($('btnRejectSelected')) {
    $('btnRejectSelected').addEventListener('click', () => handleDecision(req.id, 'REJECTED'));
  }
}

async function handleDecision(requestId, decision) {
  try {
    const { data } = await loggedFetch(`/api/v1/requests/${encodeURIComponent(requestId)}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision,
        approverEmail: state.personaEmail,
        comment: `${decision} from ProcureFlow Workbench`
      })
    });
    showToast(`${requestId} marked ${decision}. Current status: ${data.request.status}`, 'success');
    await refreshAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function getFormPayload() {
  const fd = new FormData($('newRequestForm'));
  return {
    title: fd.get('title'),
    vendorName: fd.get('vendorName'),
    vendorEmail: fd.get('vendorEmail'),
    category: fd.get('category'),
    costCenter: fd.get('costCenter'),
    requesterEmail: state.personaEmail,
    amount: Number(fd.get('amount')),
    currency: 'USD',
    justification: fd.get('justification'),
    isNewVendor: Boolean(fd.get('isNewVendor')),
    hasSecurityReview: Boolean(fd.get('hasSecurityReview'))
  };
}

function renderFlowRuns() {
  $('flowRunBadge').textContent = state.flowRuns.length;
  $('flowRunsContainer').innerHTML = state.flowRuns
    .map(
      (run) => `
      <div class="flow-card">
        <div class="req-top">
          <div>
            <strong>${run.flowName}</strong> • <code>${run.runId}</code>
            <div class="muted">Trigger: ${escapeHtml(run.trigger)} | Target: <strong>${run.requestId}</strong> | Correlation: <code>${run.correlationId}</code></div>
          </div>
          <span class="badge badge-APPROVED">${run.status} (${run.durationMs}ms)</span>
        </div>
        <div class="flow-steps">
          ${run.steps
            .map(
              (step) => `
              <div class="flow-step">
                <div><span class="step-ok">✓</span> <strong>${escapeHtml(step.name)}</strong> — ${escapeHtml(step.detail)}</div>
                <span>${step.durationMs}ms</span>
              </div>`
            )
            .join('')}
        </div>
      </div>`
    )
    .join('');
}

function renderApiInspector() {
  $('apiLogBadge').textContent = state.apiLogs.length;
  $('jwtDecodedBox').textContent = state.token
    ? JSON.stringify({ claims: state.tokenClaims, tokenPreview: state.token.slice(0, 48) + '...' }, null, 2)
    : 'Not authenticated';

  $('apiExchangeLogs').innerHTML = state.apiLogs
    .map(
      (entry) => `
      <div class="exchange-item">
        <div class="req-top">
          <strong>${entry.method} ${escapeHtml(entry.url)}</strong>
          <span class="badge ${entry.status < 400 ? 'badge-APPROVED' : 'badge-REJECTED'}">HTTP ${entry.status} (${entry.durationMs}ms)</span>
        </div>
        <div class="muted">
          ${entry.timestamp} • Correlation: <code>${entry.correlationId}</code>
          ${entry.idempotencyReplayed ? ' • <strong style="color:#0f6cbd">X-Idempotency-Replayed: true</strong>' : ''}
        </div>
      </div>`
    )
    .join('');
}

function renderAuditAndCostCenters() {
  $('costCentersTable').innerHTML = `
    <table>
      <thead><tr><th>Code</th><th>Department</th><th>Budget</th><th>Spent</th><th>Remaining</th></tr></thead>
      <tbody>
        ${state.costCenters
          .map(
            (cc) => `<tr>
              <td><code>${cc.code}</code></td>
              <td>${escapeHtml(cc.name)}</td>
              <td>$${cc.annualBudget.toLocaleString()}</td>
              <td>$${cc.spent.toLocaleString()}</td>
              <td><strong>$${cc.remainingBudget.toLocaleString()}</strong></td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table>
  `;

  $('auditLogsList').innerHTML = state.auditLogs
    .slice(0, 20)
    .map(
      (a) => `
      <div class="exchange-item">
        <div class="req-top">
          <strong>${a.action}</strong>
          <span>${new Date(a.timestamp).toLocaleString()}</span>
        </div>
        <div>${escapeHtml(a.detail)}</div>
        <div class="muted">Actor: ${escapeHtml(a.actor)} • Target: ${a.targetId} • Trace: <code>${a.correlationId}</code></div>
      </div>`
    )
    .join('');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wireEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  $('personaSelect').addEventListener('change', async () => {
    try {
      await authenticatePersona();
      renderSelectedDetail();
      showToast(`Switched OAuth2 persona to ${state.personaEmail}`, 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('searchInput').addEventListener('input', renderRequestsList);
  $('statusFilter').addEventListener('change', renderRequestsList);

  $('btnResetIdempotency').addEventListener('click', () => {
    state.idempotencyKey = crypto.randomUUID();
    $('idempotencyKeyDisplay').textContent = state.idempotencyKey;
    showToast('Generated fresh Idempotency-Key GUID', 'info');
  });

  $('btnPreviewRisk').addEventListener('click', async () => {
    try {
      const { data } = await loggedFetch('/api/v1/requests/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(getFormPayload())
      });
      const box = $('validationPreviewBox');
      box.className = 'preview-box';
      box.innerHTML = `
        <strong>Dry-Run Validation Passed</strong> • Tier: <strong>${data.approvalTier}</strong> •
        Risk: <strong>${data.riskLevel} (${data.riskScore}/100)</strong> •
        Budget OK: <strong>${data.budgetAvailable ? 'Yes' : 'No'}</strong><br/>
        Approvers: ${data.requiredApprovers.length ? data.requiredApprovers.join(' → ') : 'Auto-Approved'}
      `;
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('newRequestForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { data, headers } = await loggedFetch('/api/v1/requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': state.idempotencyKey
        },
        body: JSON.stringify(getFormPayload())
      });
      const replayed = headers.get('X-Idempotency-Replayed') === 'true';
      state.selectedRequestId = data.request.id;
      showToast(
        replayed
          ? `Idempotent Replay: returned existing ${data.request.id} without duplicate creation!`
          : `Created ${data.request.id} (${data.evaluation.approvalTier}) & ran SubmitRequestAndValidate flow`,
        'success'
      );
      await refreshAllData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('btnRunReconcile').addEventListener('click', async () => {
    try {
      if (!(state.tokenClaims?.scp || []).includes('erp.sync')) {
        showToast("Switch persona to Alex Chen (Flow SPN) or VP Ops for 'erp.sync' scope.", 'error');
        return;
      }
      const { data } = await loggedFetch('/api/v1/flows/reconcile', { method: 'POST' });
      showToast(`DailyERPReconciliation synced ${data.reconciledCount} approved request(s) to ERP`, 'success');
      await refreshAllData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('btnRefreshJwt').addEventListener('click', async () => {
    await authenticatePersona();
    showToast('Issued fresh OAuth2 HS256 JWT token', 'info');
  });

  $('btnClearApiLogs').addEventListener('click', () => {
    state.apiLogs = [];
    renderApiInspector();
  });
}

(async function init() {
  $('idempotencyKeyDisplay').textContent = state.idempotencyKey;
  wireEvents();
  try {
    await authenticatePersona();
    await refreshAllData();
  } catch (err) {
    showToast(`Initialization failed: ${err.message}`, 'error');
  }
})();
