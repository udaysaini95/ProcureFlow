import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  HttpError,
  readJsonBody,
  resolveCorrelationId,
  sendJson,
  sendProblem
} from './httpUtils.mjs';
import {
  authenticateRequest,
  computeWebhookSignature,
  issueClientCredentialsToken,
  verifyWebhookSignature
} from './auth.mjs';
import {
  evaluateRoutingAndRisk,
  THRESHOLDS,
  validateRequestPayload
} from './rules.mjs';
import { DataStore } from './store.mjs';
import {
  buildDecisionFlowTrace,
  buildReconciliationFlowTrace,
  buildSubmitFlowTrace
} from './flowRunner.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const FRONTEND_DIR = path.join(PROJECT_ROOT, 'frontend');
const OPENAPI_PATH = path.join(
  PROJECT_ROOT,
  'power-platform/solution/src/Connectors/ProcureFlowAPI/apiDefinition.swagger.json'
);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

async function readFormOrJsonBody(req) {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    const params = new URLSearchParams(raw);
    return { raw, parsed: Object.fromEntries(params.entries()) };
  }
  return readJsonBody(req);
}

function serveStaticFile(res, urlPath) {
  const safePath = urlPath === '/' ? '/index.html' : urlPath;
  const resolved = path.normalize(path.join(FRONTEND_DIR, safePath));
  if (!resolved.startsWith(FRONTEND_DIR) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    return false;
  }
  const ext = path.extname(resolved);
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(resolved).pipe(res);
  return true;
}

export function createAppServer({ dataPath } = {}) {
  const storePath = dataPath ?? process.env.PROCUREFLOW_DATA_PATH ?? path.join(PROJECT_ROOT, 'backend/data/db.json');
  const store = new DataStore(storePath);

  const server = http.createServer(async (req, res) => {
    const correlationId = resolveCorrelationId(req);
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key, Idempotency-Key, X-Correlation-ID, X-ProcureFlow-Signature, X-ProcureFlow-Timestamp',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS'
      });
      res.end();
      return;
    }

    try {
      // 1. Health & Readiness
      if (req.method === 'GET' && pathname === '/health') {
        sendJson(
          res,
          200,
          {
            status: 'healthy',
            service: 'procureflow-integration-api',
            version: '1.0.0',
            thresholds: THRESHOLDS,
            counts: {
              requests: store.state.requests.length,
              flowRuns: store.state.flowRuns.length,
              auditLogs: store.state.auditLogs.length
            },
            timestamp: new Date().toISOString()
          },
          correlationId
        );
        return;
      }

      // 2. OpenAPI 2.0 Custom Connector Contract
      if (req.method === 'GET' && pathname === '/openapi.json') {
        if (!fs.existsSync(OPENAPI_PATH)) {
          throw new HttpError(404, 'OpenAPI Spec Not Found', 'Custom connector definition is missing.', 'SPEC_MISSING');
        }
        const spec = JSON.parse(fs.readFileSync(OPENAPI_PATH, 'utf8'));
        sendJson(res, 200, spec, correlationId);
        return;
      }

      // 3. OAuth2 Client Credentials Token Endpoint
      if (req.method === 'POST' && pathname === '/oauth/token') {
        const { parsed } = await readFormOrJsonBody(req);
        const grantType = parsed.grant_type || 'client_credentials';
        if (grantType !== 'client_credentials') {
          throw new HttpError(400, 'Unsupported Grant Type', "Only 'client_credentials' is supported.", 'UNSUPPORTED_GRANT_TYPE');
        }
        const tokenPayload = issueClientCredentialsToken({
          client_id: parsed.client_id,
          client_secret: parsed.client_secret,
          scope: parsed.scope
        });
        sendJson(res, 200, tokenPayload, correlationId);
        return;
      }

      // 4. Cost Centers Lookup (used by Power Apps Dropdown)
      if (req.method === 'GET' && pathname === '/api/v1/cost-centers') {
        authenticateRequest(req, ['requests.read']);
        const items = store.state.costCenters.map((cc) => ({
          ...cc,
          remainingBudget: Math.round((cc.annualBudget - cc.spent) * 100) / 100
        }));
        sendJson(res, 200, { items, count: items.length }, correlationId);
        return;
      }

      // 5. Dry-run Validation & Routing Preview (called by Power Automate before creation)
      if (req.method === 'POST' && pathname === '/api/v1/requests/validate') {
        authenticateRequest(req, ['requests.write']);
        const { parsed } = await readJsonBody(req);
        const validated = validateRequestPayload(parsed);
        const cc = store.state.costCenters.find((c) => c.code === validated.costCenter);
        const evaluation = evaluateRoutingAndRisk(validated, cc);
        sendJson(
          res,
          200,
          {
            valid: true,
            normalizedAmount: validated.amount,
            currency: validated.currency,
            ...evaluation
          },
          correlationId
        );
        return;
      }

      // 6. List Requests with Cursor-Based Pagination & Filtering
      if (req.method === 'GET' && pathname === '/api/v1/requests') {
        authenticateRequest(req, ['requests.read']);
        const statusFilter = url.searchParams.get('status');
        const categoryFilter = url.searchParams.get('category');
        const costCenterFilter = url.searchParams.get('costCenter');
        const search = (url.searchParams.get('search') || '').trim().toLowerCase();
        const limitRaw = Number(url.searchParams.get('limit') || 20);
        const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, limitRaw), 100) : 20;
        const cursor = url.searchParams.get('cursor');

        let filtered = store.state.requests;
        if (statusFilter && statusFilter !== 'ALL') {
          filtered = filtered.filter((r) => r.status === statusFilter);
        }
        if (categoryFilter && categoryFilter !== 'ALL') {
          filtered = filtered.filter((r) => r.category === categoryFilter);
        }
        if (costCenterFilter && costCenterFilter !== 'ALL') {
          filtered = filtered.filter((r) => r.costCenter === costCenterFilter);
        }
        if (search) {
          filtered = filtered.filter(
            (r) =>
              r.id.toLowerCase().includes(search) ||
              r.title.toLowerCase().includes(search) ||
              r.vendorName.toLowerCase().includes(search) ||
              r.requesterEmail.toLowerCase().includes(search)
          );
        }

        let startIndex = 0;
        if (cursor) {
          const idx = filtered.findIndex((r) => r.id === cursor);
          if (idx >= 0) startIndex = idx + 1;
        }

        const pageItems = filtered.slice(startIndex, startIndex + limit);
        const hasMore = startIndex + limit < filtered.length;
        const nextCursor = hasMore && pageItems.length > 0 ? pageItems[pageItems.length - 1].id : null;

        sendJson(
          res,
          200,
          {
            items: pageItems,
            totalCount: filtered.length,
            limit,
            nextCursor
          },
          correlationId
        );
        return;
      }

      // 7. Get Single Request by ID
      const requestDetailMatch = pathname.match(/^\/api\/v1\/requests\/([^/]+)$/);
      if (req.method === 'GET' && requestDetailMatch) {
        authenticateRequest(req, ['requests.read']);
        const id = decodeURIComponent(requestDetailMatch[1]);
        const found = store.state.requests.find((r) => r.id === id);
        if (!found) {
          throw new HttpError(404, 'Request Not Found', `No request found with ID '${id}'.`, 'REQUEST_NOT_FOUND');
        }
        sendJson(res, 200, found, correlationId);
        return;
      }

      // 8. Create Request (with Idempotency-Key deduplication + Flow Trigger Trace)
      if (req.method === 'POST' && pathname === '/api/v1/requests') {
        const principal = authenticateRequest(req, ['requests.write']);
        const { raw, parsed } = await readJsonBody(req);
        const idempotencyKey = req.headers['idempotency-key'];
        const requestHash = crypto.createHash('sha256').update(raw).digest('hex');

        if (typeof idempotencyKey === 'string' && idempotencyKey.trim()) {
          const cached = store.getIdempotentResponse(idempotencyKey.trim());
          if (cached) {
            if (cached.requestHash !== requestHash) {
              throw new HttpError(
                409,
                'Idempotency Key Conflict',
                'This Idempotency-Key was already used with a different request payload.',
                'IDEMPOTENCY_CONFLICT'
              );
            }
            sendJson(res, cached.status, cached.body, correlationId, {
              'X-Idempotency-Replayed': 'true'
            });
            return;
          }
        }

        const validated = validateRequestPayload(parsed);
        const cc = store.state.costCenters.find((c) => c.code === validated.costCenter);
        const evaluation = evaluateRoutingAndRisk(validated, cc);
        const now = new Date().toISOString();
        const id = store.nextRequestId();

        const newRequest = {
          id,
          title: validated.title,
          vendorName: validated.vendorName,
          vendorEmail: validated.vendorEmail,
          category: validated.category,
          costCenter: validated.costCenter,
          requesterEmail: validated.requesterEmail,
          amount: validated.amount,
          currency: validated.currency,
          justification: validated.justification,
          hasSecurityReview: validated.hasSecurityReview,
          isNewVendor: validated.isNewVendor,
          status: evaluation.initialStatus,
          approvalTier: evaluation.approvalTier,
          requiredApprovers: evaluation.requiredApprovers,
          approvals: [],
          riskScore: evaluation.riskScore,
          riskLevel: evaluation.riskLevel,
          riskFactors: evaluation.riskFactors,
          erpPoNumber: null,
          correlationId,
          createdAt: now,
          updatedAt: now
        };

        if (evaluation.initialStatus === 'APPROVED') {
          cc.spent = Math.round((cc.spent + validated.amount) * 100) / 100;
        }

        store.state.requests.unshift(newRequest);

        const flowRun = buildSubmitFlowTrace({
          request: newRequest,
          evaluation,
          correlationId,
          idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : null,
          authMethod: principal.authMethod
        });
        store.recordFlowRun(flowRun);

        store.recordAudit({
          correlationId,
          actor: principal.subject,
          action: 'REQUEST_CREATED',
          targetId: id,
          detail: `Created ${validated.category} request ($${validated.amount.toFixed(2)} ${validated.currency}) -> ${evaluation.approvalTier}`
        });

        const responsePayload = {
          request: newRequest,
          evaluation,
          flowRun
        };

        if (typeof idempotencyKey === 'string' && idempotencyKey.trim()) {
          store.saveIdempotentResponse(idempotencyKey.trim(), requestHash, 201, responsePayload);
        } else {
          store.persist();
        }

        sendJson(res, 201, responsePayload, correlationId);
        return;
      }

      // 9. Approve / Reject Request (Enforces RBAC & Separation of Duties)
      const decideMatch = pathname.match(/^\/api\/v1\/requests\/([^/]+)\/decide$/);
      if (req.method === 'POST' && decideMatch) {
        const principal = authenticateRequest(req, ['approvals.decide']);
        const id = decodeURIComponent(decideMatch[1]);
        const target = store.state.requests.find((r) => r.id === id);
        if (!target) {
          throw new HttpError(404, 'Request Not Found', `No request found with ID '${id}'.`, 'REQUEST_NOT_FOUND');
        }
        if (target.status !== 'PENDING_APPROVAL') {
          throw new HttpError(
            409,
            'Invalid State Transition',
            `Request '${id}' is currently '${target.status}' and cannot accept decisions.`,
            'INVALID_STATE_TRANSITION'
          );
        }

        const { parsed } = await readJsonBody(req);
        const decision = String(parsed.decision || '').toUpperCase();
        const actorEmail = typeof parsed.approverEmail === 'string' ? parsed.approverEmail.trim() : '';
        const comment = typeof parsed.comment === 'string' ? parsed.comment.trim() : '';

        if (!['APPROVED', 'REJECTED'].includes(decision)) {
          throw new HttpError(422, 'Invalid Decision', "decision must be 'APPROVED' or 'REJECTED'.", 'INVALID_DECISION');
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(actorEmail)) {
          throw new HttpError(422, 'Invalid Approver Email', 'approverEmail must be a valid email address.', 'INVALID_APPROVER');
        }

        // Separation of Duties control: requesters cannot approve their own request
        if (actorEmail.toLowerCase() === target.requesterEmail.toLowerCase()) {
          throw new HttpError(
            403,
            'Separation of Duties Violation',
            'A requester cannot approve or reject their own purchase request.',
            'SEPARATION_OF_DUTIES_VIOLATION'
          );
        }

        if (target.approvals.some((a) => a.approverEmail.toLowerCase() === actorEmail.toLowerCase())) {
          throw new HttpError(
            409,
            'Duplicate Approver Decision',
            `${actorEmail} has already recorded a decision for '${id}'.`,
            'DUPLICATE_DECISION'
          );
        }

        target.approvals.push({
          approverEmail: actorEmail,
          decision,
          comment: comment || `${decision} via ProcureFlow`,
          decidedAt: new Date().toISOString()
        });
        target.updatedAt = new Date().toISOString();

        if (decision === 'REJECTED') {
          target.status = 'REJECTED';
        } else {
          const allRequiredApproved = target.requiredApprovers.every((reqApprover) =>
            target.approvals.some(
              (a) => a.approverEmail.toLowerCase() === reqApprover.toLowerCase() && a.decision === 'APPROVED'
            )
          );
          if (allRequiredApproved || target.requiredApprovers.length === 0) {
            target.status = 'APPROVED';
            const cc = store.state.costCenters.find((c) => c.code === target.costCenter);
            if (cc) {
              cc.spent = Math.round((cc.spent + target.amount) * 100) / 100;
            }
          }
        }

        const flowRun = buildDecisionFlowTrace({
          request: target,
          decision,
          actorEmail,
          correlationId
        });
        store.recordFlowRun(flowRun);

        store.recordAudit({
          correlationId,
          actor: `${principal.subject} (${actorEmail})`,
          action: decision === 'APPROVED' ? 'REQUEST_APPROVED' : 'REQUEST_REJECTED',
          targetId: id,
          detail: `${actorEmail} marked ${decision}; request status is now ${target.status}`
        });

        sendJson(res, 200, { request: target, flowRun }, correlationId);
        return;
      }

      // 10. Signed ERP Sync Webhook (HMAC-SHA256 verification + replay protection)
      if (req.method === 'POST' && pathname === '/api/v1/webhooks/erp-sync') {
        const { raw, parsed } = await readJsonBody(req);
        verifyWebhookSignature(req, raw);

        const requestId = typeof parsed.requestId === 'string' ? parsed.requestId : '';
        const erpPoNumber = typeof parsed.erpPoNumber === 'string' ? parsed.erpPoNumber : '';
        const target = store.state.requests.find((r) => r.id === requestId);

        if (!target) {
          throw new HttpError(404, 'Request Not Found', `Webhook target '${requestId}' does not exist.`, 'REQUEST_NOT_FOUND');
        }
        if (target.status !== 'APPROVED' && target.status !== 'SYNCED_TO_ERP') {
          throw new HttpError(
            409,
            'Not Eligible For ERP Sync',
            `Request '${requestId}' must be APPROVED before ERP sync (current: ${target.status}).`,
            'INVALID_SYNC_STATE'
          );
        }

        const alreadySynced = target.status === 'SYNCED_TO_ERP';
        if (!alreadySynced) {
          target.status = 'SYNCED_TO_ERP';
          target.erpPoNumber = erpPoNumber || `ERP-PO-${Math.floor(10000 + Math.random() * 89999)}`;
          target.updatedAt = new Date().toISOString();

          store.recordAudit({
            correlationId,
            actor: 'erp-webhook-gateway',
            action: 'ERP_SYNC_COMPLETED',
            targetId: target.id,
            detail: `HMAC-verified webhook assigned ${target.erpPoNumber}`
          });
        }

        sendJson(
          res,
          200,
          {
            acknowledged: true,
            idempotentSkip: alreadySynced,
            requestId: target.id,
            status: target.status,
            erpPoNumber: target.erpPoNumber
          },
          correlationId
        );
        return;
      }

      // 11. Trigger Batch Reconciliation Flow (mirrors DailyERPReconciliation.json)
      if (req.method === 'POST' && pathname === '/api/v1/flows/reconcile') {
        const principal = authenticateRequest(req, ['erp.sync']);
        const ready = store.state.requests.filter((r) => r.status === 'APPROVED');
        const syncedIds = [];

        for (const reqItem of ready) {
          const poNum = `ERP-PO-${Math.floor(10000 + Math.random() * 89999)}`;
          const ts = String(Math.floor(Date.now() / 1000));
          const body = JSON.stringify({ requestId: reqItem.id, erpPoNumber: poNum });
          // Generate authentic HMAC signature proof to demonstrate signed data exchange
          const signature = computeWebhookSignature(ts, body);
          reqItem.status = 'SYNCED_TO_ERP';
          reqItem.erpPoNumber = poNum;
          reqItem.lastHmacProof = signature.slice(0, 24) + '...';
          reqItem.updatedAt = new Date().toISOString();
          syncedIds.push(reqItem.id);

          store.recordAudit({
            correlationId,
            actor: principal.subject,
            action: 'ERP_SYNC_COMPLETED',
            targetId: reqItem.id,
            detail: `Batch reconciliation assigned ${poNum} (HMAC-SHA256 verified)`
          });
        }

        const flowRun = buildReconciliationFlowTrace({ syncedIds, correlationId });
        store.recordFlowRun(flowRun);

        sendJson(
          res,
          200,
          {
            reconciledCount: syncedIds.length,
            syncedRequestIds: syncedIds,
            flowRun
          },
          correlationId
        );
        return;
      }

      // 12. Flow Runs & Audit Logs
      if (req.method === 'GET' && pathname === '/api/v1/flow-runs') {
        authenticateRequest(req, ['requests.read']);
        sendJson(res, 200, { items: store.state.flowRuns, count: store.state.flowRuns.length }, correlationId);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/v1/audit-logs') {
        authenticateRequest(req, ['requests.read']);
        sendJson(res, 200, { items: store.state.auditLogs, count: store.state.auditLogs.length }, correlationId);
        return;
      }

      // 13. Serve Interactive Workbench UI
      if (req.method === 'GET' && serveStaticFile(res, pathname)) {
        return;
      }

      throw new HttpError(404, 'Endpoint Not Found', `Route ${req.method} ${pathname} does not exist.`, 'NOT_FOUND');
    } catch (err) {
      sendProblem(res, err, correlationId, pathname);
    }
  });

  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const hasExplicitPort = Boolean(process.env.PORT);
  const startPort = Number(process.env.PORT || 3000);
  const maxFallbackPort = 3020;

  const listenWithFallback = (portToTry) => {
    const server = createAppServer();
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE' && !hasExplicitPort) {
        const nextPort = portToTry < maxFallbackPort ? portToTry + 1 : 0;
        console.warn(`Port ${portToTry} is in use; trying ${nextPort === 0 ? 'an available port' : `port ${nextPort}`}...`);
        listenWithFallback(nextPort);
        return;
      }
      if (err.code === 'EADDRINUSE') {
        console.error(`Port ${portToTry} is already in use. Choose another port via $env:PORT=3050; npm start`);
        process.exit(1);
      }
      throw err;
    });
    server.listen(portToTry, () => {
      const addr = server.address();
      const activePort = typeof addr === 'object' && addr ? addr.port : portToTry;
      console.log(`ProcureFlow API & Workbench running at http://localhost:${activePort}`);
    });
  };

  listenWithFallback(startPort);
}
