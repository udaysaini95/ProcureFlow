import crypto from 'node:crypto';
import { HttpError } from './httpUtils.mjs';

const DEFAULT_JWT_SECRET = process.env.PROCUREFLOW_JWT_SECRET || 'dev-only-procureflow-hs256-secret-rotate-in-keyvault';
const DEFAULT_WEBHOOK_SECRET = process.env.PROCUREFLOW_WEBHOOK_SECRET || 'dev-only-webhook-hmac-secret-rotate-in-keyvault';
const DEFAULT_API_KEY = process.env.PROCUREFLOW_API_KEY || 'pf_live_connector_key_9f2b8c1d';

/**
 * Registered OAuth2 service principals representing Power Automate Custom Connectors
 * and Power Apps delegated service accounts.
 */
export const OAUTH_CLIENTS = new Map([
  [
    'power-automate-flow-spn',
    {
      clientSecret: process.env.PA_CLIENT_SECRET || 'pa-secret-demo-2026',
      displayName: 'Power Automate Cloud Flows SPN',
      role: 'automation_service',
      scopes: ['requests.read', 'requests.write', 'approvals.decide', 'erp.sync']
    }
  ],
  [
    'power-apps-canvas-client',
    {
      clientSecret: process.env.POWERAPPS_CLIENT_SECRET || 'canvas-secret-demo-2026',
      displayName: 'ProcureFlow Canvas App Connector',
      role: 'requester',
      scopes: ['requests.read', 'requests.write']
    }
  ],
  [
    'finance-approver-client',
    {
      clientSecret: process.env.FINANCE_CLIENT_SECRET || 'finance-secret-demo-2026',
      displayName: 'Finance & VP Approver Portal',
      role: 'finance_approver',
      scopes: ['requests.read', 'approvals.decide', 'audit.read']
    }
  ]
]);

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signJwt(payload, expiresInSeconds = 3600) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const body = {
    iss: 'https://auth.procureflow.local',
    aud: 'api://procureflow-core',
    iat: now,
    exp: now + expiresInSeconds,
    jti: crypto.randomUUID(),
    ...payload
  };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedBody = base64UrlEncode(JSON.stringify(body));
  const signingInput = `${encodedHeader}.${encodedBody}`;
  const signature = crypto
    .createHmac('sha256', DEFAULT_JWT_SECRET)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

export function verifyJwt(token) {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new HttpError(401, 'Invalid Token', 'Bearer token is malformed.', 'INVALID_TOKEN');
  }
  const [encodedHeader, encodedBody, providedSig] = parts;
  const signingInput = `${encodedHeader}.${encodedBody}`;
  const expectedSig = crypto
    .createHmac('sha256', DEFAULT_JWT_SECRET)
    .update(signingInput)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new HttpError(401, 'Invalid Signature', 'JWT signature verification failed.', 'INVALID_SIGNATURE');
  }

  let claims;
  try {
    claims = JSON.parse(base64UrlDecode(encodedBody));
  } catch {
    throw new HttpError(401, 'Invalid Claims', 'JWT payload could not be decoded.', 'INVALID_CLAIMS');
  }

  const now = Math.floor(Date.now() / 1000);
  if (typeof claims.exp === 'number' && claims.exp < now) {
    throw new HttpError(401, 'Token Expired', 'Bearer token has expired. Refresh via POST /oauth/token.', 'TOKEN_EXPIRED');
  }

  return claims;
}

/**
 * Authenticates OAuth2 client_credentials exchange (form-urlencoded or JSON).
 */
export function issueClientCredentialsToken({ client_id, client_secret, scope }) {
  const client = OAUTH_CLIENTS.get(client_id);
  if (!client || client.clientSecret !== client_secret) {
    throw new HttpError(401, 'Unauthorized Client', 'Invalid client_id or client_secret.', 'INVALID_CLIENT');
  }

  const requestedScopes = scope
    ? String(scope).split(/[\s,]+/).filter(Boolean)
    : client.scopes;

  const grantedScopes = requestedScopes.filter((s) => client.scopes.includes(s));
  if (grantedScopes.length === 0) {
    throw new HttpError(403, 'Invalid Scope', 'None of the requested scopes are permitted for this client.', 'INVALID_SCOPE');
  }

  const expiresIn = 3600;
  const accessToken = signJwt(
    {
      sub: client_id,
      name: client.displayName,
      role: client.role,
      scp: grantedScopes
    },
    expiresIn
  );

  return {
    token_type: 'Bearer',
    expires_in: expiresIn,
    scope: grantedScopes.join(' '),
    access_token: accessToken
  };
}

/**
 * Authenticates incoming API requests via Bearer JWT or Connector API Key.
 * Allows optional persona override header in local sandbox demo mode only when authenticated.
 */
export function authenticateRequest(req, requiredScopes = []) {
  const authHeader = req.headers.authorization;
  const apiKey = req.headers['x-api-key'];
  let principal = null;

  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const claims = verifyJwt(token);
    principal = {
      authMethod: 'oauth2_jwt',
      subject: claims.sub,
      name: claims.name || claims.sub,
      role: claims.role || 'requester',
      scopes: Array.isArray(claims.scp) ? claims.scp : []
    };
  } else if (typeof apiKey === 'string' && apiKey === DEFAULT_API_KEY) {
    principal = {
      authMethod: 'api_key',
      subject: 'custom-connector-api-key',
      name: 'ProcureFlow Custom Connector',
      role: 'automation_service',
      scopes: ['requests.read', 'requests.write', 'approvals.decide', 'erp.sync', 'audit.read']
    };
  } else {
    throw new HttpError(
      401,
      'Authentication Required',
      'Provide a valid Authorization: Bearer <jwt> token or X-API-Key header.',
      'UNAUTHENTICATED'
    );
  }

  for (const reqScope of requiredScopes) {
    if (!principal.scopes.includes(reqScope)) {
      throw new HttpError(
        403,
        'Insufficient Scope',
        `Missing required scope '${reqScope}'.`,
        'INSUFFICIENT_SCOPE',
        { requiredScope: reqScope, grantedScopes: principal.scopes }
      );
    }
  }

  return principal;
}

/**
 * Computes & verifies HMAC-SHA256 webhook signatures with 5-minute replay window.
 */
export function computeWebhookSignature(timestamp, rawBody) {
  const payload = `${timestamp}.${rawBody}`;
  return 'sha256=' + crypto.createHmac('sha256', DEFAULT_WEBHOOK_SECRET).update(payload).digest('hex');
}

export function verifyWebhookSignature(req, rawBody) {
  const signature = req.headers['x-procureflow-signature'];
  const timestamp = req.headers['x-procureflow-timestamp'];

  if (typeof signature !== 'string' || typeof timestamp !== 'string') {
    throw new HttpError(
      401,
      'Missing Webhook Signature',
      'Headers X-ProcureFlow-Signature and X-ProcureFlow-Timestamp are required.',
      'MISSING_WEBHOOK_SIGNATURE'
    );
  }

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) {
    throw new HttpError(400, 'Invalid Timestamp', 'X-ProcureFlow-Timestamp must be Unix epoch seconds.', 'INVALID_TIMESTAMP');
  }

  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - tsNum);
  if (ageSeconds > 300) {
    throw new HttpError(401, 'Stale Webhook', 'Webhook timestamp outside 300s replay protection window.', 'STALE_WEBHOOK');
  }

  const expected = computeWebhookSignature(timestamp, rawBody);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new HttpError(401, 'Invalid Webhook Signature', 'HMAC-SHA256 verification failed.', 'INVALID_WEBHOOK_SIGNATURE');
  }

  return true;
}
