import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { COST_CENTERS } from './rules.mjs';

function buildSeedState() {
  const now = Date.now();
  const isoAgo = (hours) => new Date(now - hours * 3600 * 1000).toISOString();

  const requests = [
    {
      id: 'REQ-2026-1001',
      title: 'Datadog APM Pro Expansion (15 Hosts)',
      vendorName: 'Datadog Inc.',
      vendorEmail: 'billing@datadoghq.com',
      category: 'SaaS License',
      costCenter: 'CC-ENG-101',
      requesterEmail: 'priya.nair@contoso-ops.internal',
      amount: 3450.0,
      currency: 'USD',
      justification: 'Add observability coverage for production checkout microservices.',
      hasSecurityReview: true,
      isNewVendor: false,
      status: 'SYNCED_TO_ERP',
      approvalTier: 'MANAGER_SINGLE',
      requiredApprovers: ['maya.patel@contoso-ops.internal'],
      approvals: [
        {
          approverEmail: 'maya.patel@contoso-ops.internal',
          decision: 'APPROVED',
          comment: 'Aligned with Q4 reliability OKR.',
          decidedAt: isoAgo(44)
        }
      ],
      riskScore: 10,
      riskLevel: 'LOW',
      riskFactors: [],
      erpPoNumber: 'ERP-PO-88412',
      correlationId: 'pf-seed-1001',
      createdAt: isoAgo(48),
      updatedAt: isoAgo(43)
    },
    {
      id: 'REQ-2026-1002',
      title: 'Okta Workforce Identity Connector Add-on',
      vendorName: 'Okta Inc.',
      vendorEmail: 'enterprise-ar@okta.com',
      category: 'SaaS License',
      costCenter: 'CC-SEC-204',
      requesterEmail: 'liam.okafor@contoso-ops.internal',
      amount: 7800.0,
      currency: 'USD',
      justification: 'Enable SCIM provisioning for automated joiner-mover-leaver onboarding.',
      hasSecurityReview: true,
      isNewVendor: false,
      status: 'PENDING_APPROVAL',
      approvalTier: 'FINANCE_AND_VP',
      requiredApprovers: [
        'alex.chen@contoso-ops.internal',
        'finance-controller@contoso-ops.internal',
        'vp-ops@contoso-ops.internal'
      ],
      approvals: [
        {
          approverEmail: 'alex.chen@contoso-ops.internal',
          decision: 'APPROVED',
          comment: 'Security architecture approved.',
          decidedAt: isoAgo(10)
        }
      ],
      riskScore: 35,
      riskLevel: 'MEDIUM',
      riskFactors: ['High-value spend (> $5,000) triggers Finance + VP tier'],
      erpPoNumber: null,
      correlationId: 'pf-seed-1002',
      createdAt: isoAgo(16),
      updatedAt: isoAgo(10)
    },
    {
      id: 'REQ-2026-1003',
      title: 'Figma Organization Seats (4 Designers)',
      vendorName: 'Figma Inc.',
      vendorEmail: 'accounts@figma.com',
      category: 'SaaS License',
      costCenter: 'CC-MKT-302',
      requesterEmail: 'elena.gomez@contoso-ops.internal',
      amount: 420.0,
      currency: 'USD',
      justification: 'Quarterly seat true-up for brand design system team.',
      hasSecurityReview: true,
      isNewVendor: false,
      status: 'APPROVED',
      approvalTier: 'AUTO_APPROVED',
      requiredApprovers: [],
      approvals: [],
      riskScore: 10,
      riskLevel: 'LOW',
      riskFactors: [],
      erpPoNumber: null,
      correlationId: 'pf-seed-1003',
      createdAt: isoAgo(8),
      updatedAt: isoAgo(8)
    },
    {
      id: 'REQ-2026-1004',
      title: 'Zero-Trust Endpoint Audit Advisory',
      vendorName: 'Northstar Cyber Advisory',
      vendorEmail: 'contracts@northstarcyber.io',
      category: 'Consulting',
      costCenter: 'CC-SEC-204',
      requesterEmail: 'priya.nair@contoso-ops.internal',
      amount: 4200.0,
      currency: 'USD',
      justification: 'External penetration testing prior to ISO 27001 surveillance audit.',
      hasSecurityReview: false,
      isNewVendor: true,
      status: 'PENDING_APPROVAL',
      approvalTier: 'MANAGER_SINGLE',
      requiredApprovers: ['alex.chen@contoso-ops.internal'],
      approvals: [],
      riskScore: 40,
      riskLevel: 'MEDIUM',
      riskFactors: ['New vendor onboarding requires compliance verification'],
      erpPoNumber: null,
      correlationId: 'pf-seed-1004',
      createdAt: isoAgo(4),
      updatedAt: isoAgo(4)
    }
  ];

  const flowRuns = [
    {
      runId: 'flowrun-seed-01',
      flowName: 'SubmitRequestAndValidate',
      trigger: 'PowerApps V2 (Canvas App)',
      requestId: 'REQ-2026-1002',
      correlationId: 'pf-seed-1002',
      status: 'Succeeded',
      startedAt: isoAgo(16),
      durationMs: 642,
      steps: [
        { name: 'Trigger: PowerApps_V2_CreateRequest', status: 'Succeeded', durationMs: 12, detail: 'Received payload from ProcureFlow Canvas App' },
        { name: 'HTTP: Acquire_OAuth2_Bearer_Token', status: 'Succeeded', durationMs: 84, detail: 'POST /oauth/token (client_credentials -> HS256 JWT)' },
        { name: 'Scope_Try_HTTP: Validate_And_Create_Request', status: 'Succeeded', durationMs: 145, detail: 'POST /api/v1/requests with Idempotency-Key & X-Correlation-ID' },
        { name: 'Parse_JSON: Evaluation_Result', status: 'Succeeded', durationMs: 18, detail: 'Tier = FINANCE_AND_VP, Risk = MEDIUM (35)' },
        { name: 'Switch_Approval_Tier: Route_Approvers', status: 'Succeeded', durationMs: 383, detail: 'Dispatched sequential Teams/Approval cards to Manager, Finance & VP' }
      ]
    },
    {
      runId: 'flowrun-seed-02',
      flowName: 'DailyERPReconciliation',
      trigger: 'Recurrence (02:00 UTC)',
      requestId: 'REQ-2026-1001',
      correlationId: 'pf-seed-1001',
      status: 'Succeeded',
      startedAt: isoAgo(42),
      durationMs: 518,
      steps: [
        { name: 'Trigger: Recurrence_Daily_0200_UTC', status: 'Succeeded', durationMs: 5, detail: 'Scheduled batch reconciliation started' },
        { name: 'HTTP: Fetch_Approved_Page_With_Cursor', status: 'Succeeded', durationMs: 192, detail: 'GET /api/v1/requests?status=APPROVED&limit=50' },
        { name: 'Apply_to_each: Post_Signed_ERP_Webhook', status: 'Succeeded', durationMs: 291, detail: 'Verified HMAC-SHA256 signature & recorded ERP-PO-88412' },
        { name: 'Compose: Reconciliation_Summary', status: 'Succeeded', durationMs: 30, detail: '1 request synced, 0 dead-letter exceptions' }
      ]
    }
  ];

  const auditLogs = [
    {
      id: 'AUD-1001',
      timestamp: isoAgo(48),
      correlationId: 'pf-seed-1001',
      actor: 'power-apps-canvas-client',
      action: 'REQUEST_CREATED',
      targetId: 'REQ-2026-1001',
      detail: 'Created SaaS License request ($3,450.00 USD) routed to MANAGER_SINGLE'
    },
    {
      id: 'AUD-1002',
      timestamp: isoAgo(44),
      correlationId: 'pf-seed-1001',
      actor: 'maya.patel@contoso-ops.internal',
      action: 'REQUEST_APPROVED',
      targetId: 'REQ-2026-1001',
      detail: 'Manager approved REQ-2026-1001'
    },
    {
      id: 'AUD-1003',
      timestamp: isoAgo(42),
      correlationId: 'pf-seed-1001',
      actor: 'power-automate-flow-spn',
      action: 'ERP_SYNC_COMPLETED',
      targetId: 'REQ-2026-1001',
      detail: 'Signed webhook assigned PO ERP-PO-88412'
    },
    {
      id: 'AUD-1004',
      timestamp: isoAgo(16),
      correlationId: 'pf-seed-1002',
      actor: 'power-apps-canvas-client',
      action: 'REQUEST_CREATED',
      targetId: 'REQ-2026-1002',
      detail: 'Created SaaS License request ($7,800.00 USD) routed to FINANCE_AND_VP'
    }
  ];

  return {
    sequence: 1004,
    costCenters: COST_CENTERS.map((c) => ({ ...c })),
    requests,
    flowRuns,
    auditLogs,
    idempotency: {}
  };
}

export class DataStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.state = this.load();
  }

  load() {
    if (this.filePath && fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        return JSON.parse(raw);
      } catch {
        // Fall back to fresh seed state if file is empty/corrupt
      }
    }
    const seed = buildSeedState();
    this.state = seed;
    this.persist();
    return seed;
  }

  persist() {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf8');
  }

  nextRequestId() {
    this.state.sequence += 1;
    return `REQ-2026-${this.state.sequence}`;
  }

  recordAudit({ correlationId, actor, action, targetId, detail }) {
    const entry = {
      id: `AUD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      correlationId,
      actor,
      action,
      targetId,
      detail
    };
    this.state.auditLogs.unshift(entry);
    if (this.state.auditLogs.length > 200) {
      this.state.auditLogs.length = 200;
    }
    this.persist();
    return entry;
  }

  recordFlowRun(run) {
    this.state.flowRuns.unshift(run);
    if (this.state.flowRuns.length > 100) {
      this.state.flowRuns.length = 100;
    }
    this.persist();
    return run;
  }

  getIdempotentResponse(key) {
    if (!key) return null;
    return this.state.idempotency[key] || null;
  }

  saveIdempotentResponse(key, requestHash, status, body) {
    if (!key) return;
    this.state.idempotency[key] = {
      requestHash,
      status,
      body,
      savedAt: new Date().toISOString()
    };
    this.persist();
  }
}
