import crypto from 'node:crypto';

/**
 * Simulates and logs the corresponding Power Automate Cloud Flow execution trace
 * whenever requests are submitted, decided, or batch-reconciled.
 * Mirrors the exact actions defined in power-platform/solution/src/Workflows/*.json.
 */
export function buildSubmitFlowTrace({ request, evaluation, correlationId, idempotencyKey, authMethod }) {
  const startedAt = new Date().toISOString();
  const branchLabel =
    evaluation.approvalTier === 'AUTO_APPROVED'
      ? 'Case_AUTO_APPROVED -> Mark Approved & Queue ERP Sync'
      : evaluation.approvalTier === 'MANAGER_SINGLE'
      ? `Case_MANAGER_SINGLE -> Start_and_wait_for_an_approval (${evaluation.requiredApprovers.join(', ')})`
      : `Case_${evaluation.approvalTier} -> Sequential Manager + Finance/VP Approval`;

  const steps = [
    {
      name: 'Trigger: PowerApps_V2_CreateRequest',
      status: 'Succeeded',
      durationMs: 14,
      detail: `Captured Canvas App submission for '${request.title}' ($${request.amount.toFixed(2)} ${request.currency})`
    },
    {
      name: 'HTTP: Acquire_OAuth2_Bearer_Token',
      status: 'Succeeded',
      durationMs: 62,
      detail: `Authenticated via ${authMethod === 'api_key' ? 'Custom Connector X-API-Key' : 'OAuth2 Client Credentials (HS256 JWT)'}`
    },
    {
      name: 'Scope_Try: POST_Validate_And_Persist_Request',
      status: 'Succeeded',
      durationMs: 95,
      detail: `POST /api/v1/requests -> 201 Created (${request.id}) | Idempotency-Key: ${idempotencyKey || 'none'}`
    },
    {
      name: 'Parse_JSON: Risk_And_Routing_Contract',
      status: 'Succeeded',
      durationMs: 11,
      detail: `Risk=${evaluation.riskLevel} (${evaluation.riskScore}/100), BudgetAvailable=${evaluation.budgetAvailable}, Tier=${evaluation.approvalTier}`
    },
    {
      name: 'Switch_Approval_Tier',
      status: 'Succeeded',
      durationMs: 118,
      detail: branchLabel
    },
    {
      name: 'Scope_Finally: Emit_Audit_Telemetry',
      status: 'Succeeded',
      durationMs: 9,
      detail: `Correlation-ID ${correlationId} committed to audit log`
    }
  ];

  return {
    runId: `flowrun-${crypto.randomUUID().slice(0, 8)}`,
    flowName: 'SubmitRequestAndValidate',
    trigger: 'PowerApps V2 (Canvas App)',
    requestId: request.id,
    correlationId,
    status: 'Succeeded',
    startedAt,
    durationMs: steps.reduce((sum, s) => sum + s.durationMs, 0),
    steps
  };
}

export function buildDecisionFlowTrace({ request, decision, actorEmail, correlationId }) {
  const startedAt = new Date().toISOString();
  const steps = [
    {
      name: 'Trigger: Approval_Action_Webhook',
      status: 'Succeeded',
      durationMs: 16,
      detail: `Received '${decision}' from ${actorEmail} on ${request.id}`
    },
    {
      name: 'Condition: Separation_Of_Duties_Check',
      status: 'Succeeded',
      durationMs: 9,
      detail: `Verified ${actorEmail} != requester (${request.requesterEmail})`
    },
    {
      name: 'HTTP: Update_Request_Decision',
      status: 'Succeeded',
      durationMs: 71,
      detail: `State transitioned to ${request.status}`
    },
    {
      name:
        request.status === 'APPROVED'
          ? 'HTTP: Dispatch_ERP_PurchaseOrder_Webhook'
          : 'Send_Notification: Inform_Stakeholders',
      status: 'Succeeded',
      durationMs: 48,
      detail:
        request.status === 'APPROVED'
          ? 'Eligible for ERP PO creation via HMAC-SHA256 signed webhook'
          : `Notified ${request.requesterEmail} of current status (${request.status})`
    }
  ];

  return {
    runId: `flowrun-${crypto.randomUUID().slice(0, 8)}`,
    flowName: 'ApprovalDecisionWebhookSync',
    trigger: 'OpenApiConnectionWebhook / Decision Action',
    requestId: request.id,
    correlationId,
    status: 'Succeeded',
    startedAt,
    durationMs: steps.reduce((sum, s) => sum + s.durationMs, 0),
    steps
  };
}

export function buildReconciliationFlowTrace({ syncedIds, correlationId }) {
  const startedAt = new Date().toISOString();
  const steps = [
    {
      name: 'Trigger: Recurrence_Daily_0200_UTC',
      status: 'Succeeded',
      durationMs: 8,
      detail: 'Triggered ERP batch reconciliation job'
    },
    {
      name: 'HTTP: Paginated_Fetch_Approved_Requests',
      status: 'Succeeded',
      durationMs: 54,
      detail: `Scanned APPROVED queue; found ${syncedIds.length} request(s) ready for ERP PO sync`
    },
    {
      name: 'Apply_to_each: HMAC_Signed_ERP_Webhook',
      status: 'Succeeded',
      durationMs: Math.max(25, syncedIds.length * 42),
      detail:
        syncedIds.length > 0
          ? `Synced ${syncedIds.join(', ')} with X-ProcureFlow-Signature`
          : 'No pending APPROVED items needed ERP sync'
    },
    {
      name: 'Compose: Reconciliation_Summary',
      status: 'Succeeded',
      durationMs: 12,
      detail: `Batch complete: ${syncedIds.length} synced, 0 failures`
    }
  ];

  return {
    runId: `flowrun-${crypto.randomUUID().slice(0, 8)}`,
    flowName: 'DailyERPReconciliation',
    trigger: 'Recurrence (02:00 UTC / Manual Run)',
    requestId: syncedIds[0] || 'BATCH',
    correlationId,
    status: 'Succeeded',
    startedAt,
    durationMs: steps.reduce((sum, s) => sum + s.durationMs, 0),
    steps
  };
}
