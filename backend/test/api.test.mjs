import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../src/server.mjs';
import { computeWebhookSignature } from '../src/auth.mjs';

async function startTestServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'procureflow-test-'));
  const dataPath = path.join(tmpDir, 'db.json');
  const server = createAppServer({ dataPath });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  };
}

async function getToken(baseUrl, clientId, clientSecret) {
  const res = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret
    }).toString()
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.token_type, 'Bearer');
  assert.ok(body.access_token);
  return body.access_token;
}

test('health and OpenAPI 2.0 endpoints respond cleanly', async () => {
  const srv = await startTestServer();
  try {
    const health = await fetch(`${srv.baseUrl}/health`);
    assert.equal(health.status, 200);
    const hJson = await health.json();
    assert.equal(hJson.status, 'healthy');

    const openapi = await fetch(`${srv.baseUrl}/openapi.json`);
    assert.equal(openapi.status, 200);
    const spec = await openapi.json();
    assert.equal(spec.swagger, '2.0');
  } finally {
    await srv.close();
  }
});

test('enforces OAuth2 authentication and RBAC scopes', async () => {
  const srv = await startTestServer();
  try {
    const unauth = await fetch(`${srv.baseUrl}/api/v1/requests`);
    assert.equal(unauth.status, 401);
    assert.equal(unauth.headers.get('content-type'), 'application/problem+json; charset=utf-8');

    const canvasToken = await getToken(srv.baseUrl, 'power-apps-canvas-client', 'canvas-secret-demo-2026');
    // Canvas client cannot trigger ERP reconciliation (missing erp.sync scope)
    const forbidden = await fetch(`${srv.baseUrl}/api/v1/flows/reconcile`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${canvasToken}` }
    });
    assert.equal(forbidden.status, 403);
    const problem = await forbidden.json();
    assert.equal(problem.code, 'INSUFFICIENT_SCOPE');
  } finally {
    await srv.close();
  }
});

test('supports idempotent creation, auto-approval, and conflict detection', async () => {
  const srv = await startTestServer();
  try {
    const canvasToken = await getToken(srv.baseUrl, 'power-apps-canvas-client', 'canvas-secret-demo-2026');
    const idemKey = '11111111-2222-4333-8444-555555555555';
    const payload = {
      title: 'GitHub Copilot Business Add-on',
      vendorName: 'GitHub Inc.',
      vendorEmail: 'ar@github.com',
      category: 'SaaS License',
      costCenter: 'CC-ENG-101',
      requesterEmail: 'priya.nair@contoso-ops.internal',
      amount: 380,
      currency: 'USD',
      justification: 'Add 10 developer licenses for Q1 sprint team.',
      hasSecurityReview: true,
      isNewVendor: false
    };

    const first = await fetch(`${srv.baseUrl}/api/v1/requests`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${canvasToken}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idemKey
      },
      body: JSON.stringify(payload)
    });
    assert.equal(first.status, 201);
    const firstBody = await first.json();
    assert.equal(firstBody.evaluation.approvalTier, 'AUTO_APPROVED');
    assert.equal(firstBody.request.status, 'APPROVED');

    // Exact retry with same Idempotency-Key returns same request without duplication
    const replay = await fetch(`${srv.baseUrl}/api/v1/requests`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${canvasToken}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idemKey
      },
      body: JSON.stringify(payload)
    });
    assert.equal(replay.status, 201);
    assert.equal(replay.headers.get('x-idempotency-replayed'), 'true');
    const replayBody = await replay.json();
    assert.equal(replayBody.request.id, firstBody.request.id);

    // Different payload with same Idempotency-Key returns 409 Conflict
    const conflict = await fetch(`${srv.baseUrl}/api/v1/requests`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${canvasToken}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idemKey
      },
      body: JSON.stringify({ ...payload, amount: 410 })
    });
    assert.equal(conflict.status, 409);
  } finally {
    await srv.close();
  }
});

test('enforces Separation of Duties and multi-tier approval flow + ERP sync', async () => {
  const srv = await startTestServer();
  try {
    const flowToken = await getToken(srv.baseUrl, 'power-automate-flow-spn', 'pa-secret-demo-2026');

    // Create high-value request (> $5,000 -> FINANCE_AND_VP)
    const createRes = await fetch(`${srv.baseUrl}/api/v1/requests`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${flowToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        title: 'Snowflake Warehouse Compute Reservation',
        vendorName: 'Snowflake Inc.',
        vendorEmail: 'billing@snowflake.com',
        category: 'Cloud Infrastructure',
        costCenter: 'CC-ENG-101',
        requesterEmail: 'priya.nair@contoso-ops.internal',
        amount: 12000,
        justification: 'Annual reserved compute capacity for analytics pipeline.',
        hasSecurityReview: true,
        isNewVendor: false
      })
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.evaluation.approvalTier, 'FINANCE_AND_VP');
    const reqId = created.request.id;

    // Requester self-approval must be blocked with 403
    const selfApprove = await fetch(`${srv.baseUrl}/api/v1/requests/${reqId}/decide`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${flowToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        decision: 'APPROVED',
        approverEmail: 'priya.nair@contoso-ops.internal'
      })
    });
    assert.equal(selfApprove.status, 403);
    const sodProblem = await selfApprove.json();
    assert.equal(sodProblem.code, 'SEPARATION_OF_DUTIES_VIOLATION');

    // Sequential approvals: Manager -> Finance -> VP
    for (const approver of [
      'maya.patel@contoso-ops.internal',
      'finance-controller@contoso-ops.internal',
      'vp-ops@contoso-ops.internal'
    ]) {
      const decRes = await fetch(`${srv.baseUrl}/api/v1/requests/${reqId}/decide`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${flowToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ decision: 'APPROVED', approverEmail: approver })
      });
      assert.equal(decRes.status, 200);
    }

    const detailRes = await fetch(`${srv.baseUrl}/api/v1/requests/${reqId}`, {
      headers: { Authorization: `Bearer ${flowToken}` }
    });
    const detail = await detailRes.json();
    assert.equal(detail.status, 'APPROVED');

    // Reconcile approved items to ERP
    const reconcileRes = await fetch(`${srv.baseUrl}/api/v1/flows/reconcile`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${flowToken}` }
    });
    assert.equal(reconcileRes.status, 200);
    const recBody = await reconcileRes.json();
    assert.ok(recBody.syncedRequestIds.includes(reqId));
  } finally {
    await srv.close();
  }
});

test('verifies HMAC-SHA256 webhook signatures and cursor pagination', async () => {
  const srv = await startTestServer();
  try {
    const flowToken = await getToken(srv.baseUrl, 'power-automate-flow-spn', 'pa-secret-demo-2026');

    // Cursor pagination check across seeded requests
    const page1 = await fetch(`${srv.baseUrl}/api/v1/requests?limit=2`, {
      headers: { Authorization: `Bearer ${flowToken}` }
    });
    const p1 = await page1.json();
    assert.equal(p1.items.length, 2);
    assert.ok(p1.nextCursor);

    const page2 = await fetch(`${srv.baseUrl}/api/v1/requests?limit=2&cursor=${encodeURIComponent(p1.nextCursor)}`, {
      headers: { Authorization: `Bearer ${flowToken}` }
    });
    const p2 = await page2.json();
    assert.equal(p2.items.length, 2);
    assert.notEqual(p1.items[0].id, p2.items[0].id);

    // Webhook HMAC verification on seeded APPROVED request REQ-2026-1003
    const rawBody = JSON.stringify({ requestId: 'REQ-2026-1003', erpPoNumber: 'ERP-PO-99001' });
    const ts = String(Math.floor(Date.now() / 1000));
    const badWebhook = await fetch(`${srv.baseUrl}/api/v1/webhooks/erp-sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-ProcureFlow-Timestamp': ts,
        'X-ProcureFlow-Signature': 'sha256=deadbeef'
      },
      body: rawBody
    });
    assert.equal(badWebhook.status, 401);

    const goodSig = computeWebhookSignature(ts, rawBody);
    const goodWebhook = await fetch(`${srv.baseUrl}/api/v1/webhooks/erp-sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-ProcureFlow-Timestamp': ts,
        'X-ProcureFlow-Signature': goodSig
      },
      body: rawBody
    });
    assert.equal(goodWebhook.status, 200);
    const whBody = await goodWebhook.json();
    assert.equal(whBody.status, 'SYNCED_TO_ERP');
    assert.equal(whBody.erpPoNumber, 'ERP-PO-99001');
  } finally {
    await srv.close();
  }
});
