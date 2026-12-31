import crypto from 'node:crypto';

/**
 * Generates or propagates an end-to-end correlation ID for tracing calls
 * across Power Apps -> Power Automate -> Custom Connector -> Backend API.
 */
export function resolveCorrelationId(req) {
  const incoming = req.headers['x-correlation-id'];
  if (typeof incoming === 'string' && incoming.trim().length > 0) {
    return incoming.trim().slice(0, 128);
  }
  return `pf-${crypto.randomUUID()}`;
}

/**
 * Reads and parses a JSON request body safely with a 1 MB size cap.
 */
export async function readJsonBody(req) {
  const chunks = [];
  let totalBytes = 0;
  const MAX_BYTES = 1024 * 1024;

  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_BYTES) {
      const err = new HttpError(413, 'Payload Too Large', 'Request body exceeds 1 MB limit.', 'PAYLOAD_TOO_LARGE');
      throw err;
    }
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return { raw: '', parsed: {} };
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) {
    return { raw, parsed: {} };
  }

  try {
    return { raw, parsed: JSON.parse(raw) };
  } catch {
    throw new HttpError(400, 'Malformed JSON', 'Request body must be valid JSON.', 'INVALID_JSON');
  }
}

/**
 * Structured HTTP error conforming to RFC 7807 (application/problem+json).
 */
export class HttpError extends Error {
  constructor(status, title, detail, code = 'BAD_REQUEST', extras = {}) {
    super(detail);
    this.name = 'HttpError';
    this.status = status;
    this.title = title;
    this.detail = detail;
    this.code = code;
    this.extras = extras;
  }
}

export function sendJson(res, status, data, correlationId, extraHeaders = {}) {
  const payload = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Correlation-ID': correlationId,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key, Idempotency-Key, X-Correlation-ID, X-ProcureFlow-Signature, X-ProcureFlow-Timestamp',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    ...extraHeaders
  });
  res.end(payload);
}

export function sendProblem(res, err, correlationId, instance = '/') {
  const status = err instanceof HttpError ? err.status : 500;
  const title = err instanceof HttpError ? err.title : 'Internal Server Error';
  const detail = err instanceof HttpError ? err.detail : 'An unexpected error occurred.';
  const code = err instanceof HttpError ? err.code : 'INTERNAL_ERROR';
  const extras = err instanceof HttpError ? err.extras : {};

  const problem = {
    type: `https://procureflow.example.internal/errors/${code.toLowerCase()}`,
    title,
    status,
    detail,
    instance,
    code,
    correlationId,
    timestamp: new Date().toISOString(),
    ...extras
  };

  res.writeHead(status, {
    'Content-Type': 'application/problem+json; charset=utf-8',
    'X-Correlation-ID': correlationId,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key, Idempotency-Key, X-Correlation-ID, X-ProcureFlow-Signature, X-ProcureFlow-Timestamp',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS'
  });
  res.end(JSON.stringify(problem, null, 2));
}
