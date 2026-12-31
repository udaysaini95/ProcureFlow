# ProcureFlow REST & Webhook API Contract

Base URL (Local Dev): `http://localhost:3000`
OpenAPI 2.0 Spec: `GET /openapi.json` (also stored at `power-platform/solution/src/Connectors/ProcureFlowAPI/apiDefinition.swagger.json`)

## Authentication

### 1. OAuth 2.0 Client Credentials (`POST /oauth/token`)
Accepts `application/x-www-form-urlencoded` or `application/json`:
```json
{
  "grant_type": "client_credentials",
  "client_id": "power-automate-flow-spn",
  "client_secret": "pa-secret-demo-2026"
}
```
Response (`200 OK`):
```json
{
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "requests.read requests.write approvals.decide erp.sync",
  "access_token": "<HS256 JWT>"
}
```

### 2. Custom Connector API Key
Pass `X-API-Key: pf_live_connector_key_9f2b8c1d` (override via `PROCUREFLOW_API_KEY` env var).

---

## Core Endpoints

| Method | Path | Required Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Health check & record counts |
| `GET` | `/openapi.json` | Public | Swagger 2.0 definition for Power Platform Custom Connector |
| `POST` | `/oauth/token` | Public | Issue scoped HS256 JWT bearer token |
| `GET` | `/api/v1/cost-centers` | `requests.read` | Fetch active cost centers & remaining budgets |
| `GET` | `/api/v1/requests` | `requests.read` | Cursor-paginated list (`status`, `category`, `search`, `limit`, `cursor`) |
| `GET` | `/api/v1/requests/:id` | `requests.read` | Fetch single request & approval chain |
| `POST` | `/api/v1/requests/validate` | `requests.write` | Dry-run business rule, budget & risk evaluation |
| `POST` | `/api/v1/requests` | `requests.write` | Idempotent create (`Idempotency-Key`, `X-Correlation-ID`) |
| `POST` | `/api/v1/requests/:id/decide` | `approvals.decide` | Record `APPROVED` / `REJECTED` with SoD check |
| `POST` | `/api/v1/webhooks/erp-sync` | HMAC-SHA256 | Verify ERP PO sync webhook (`X-ProcureFlow-Signature`, `X-ProcureFlow-Timestamp`) |
| `POST` | `/api/v1/flows/reconcile` | `erp.sync` | Batch reconcile `APPROVED` items to `SYNCED_TO_ERP` |
| `GET` | `/api/v1/flow-runs` | `requests.read` | Inspect Power Automate flow execution traces |
| `GET` | `/api/v1/audit-logs` | `requests.read` | Inspect immutable governance audit log |

---

## RFC 7807 Problem Details Example (`403 Forbidden`)
```json
{
  "type": "https://procureflow.example.internal/errors/separation_of_duties_violation",
  "title": "Separation of Duties Violation",
  "status": 403,
  "detail": "A requester cannot approve or reject their own purchase request.",
  "instance": "/api/v1/requests/REQ-2026-1005/decide",
  "code": "SEPARATION_OF_DUTIES_VIOLATION",
  "correlationId": "pf-ui-94d12a0f",
  "timestamp": "2026-12-31T15:50:00.000Z"
}
```
