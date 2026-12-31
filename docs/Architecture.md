# Technical Architecture & Integration Design

## 1. High-Level System Architecture

```mermaid
flowchart LR
    User["Employee / Manager / Finance"] -->|Power Fx UI| PA["Power Apps Canvas App\n(ProcureFlowCanvas)"]
    PA -->|Read / Validate| CC["Custom Connector\n(OpenAPI 2.0 / OAuth2)"]
    PA -->|Trigger PowerAppV2| Flow1["Power Automate:\nSubmitRequestAndValidate"]
    Flow1 -->|POST /oauth/token| Auth["OAuth2 JWT Token Service\n(HS256 + Scopes)"]
    Flow1 -->|POST /api/v1/requests\nIdempotency-Key| API["ProcureFlow Integration API\n(Node.js REST Service)"]
    CC -->|X-API-Key / Bearer JWT| API
    Flow1 -->|Switch Tier| Approvals["Power Automate Approvals\n& Teams Bot"]
    Approvals -->|Webhook| Flow2["Power Automate:\nApprovalDecisionWebhookSync"]
    Flow2 -->|POST /requests/:id/decide| API
    Flow3["Power Automate Scheduled:\nDailyERPReconciliation (02:00 UTC)"] -->|GET cursor + POST reconcile| API
    API -->|HMAC-SHA256 Signed Payload| ERP["ERP Webhook Gateway"]
    API --> Store["Transactional Store\n(Requests, Budgets, Audit, Idempotency)"]
```

---

## 2. Authentication & Security Model

ProcureFlow separates human UX authentication from machine-to-machine service authentication using three complementary controls:

1. **OAuth 2.0 Client Credentials (`POST /oauth/token`)**:
   - Service principals (`power-apps-canvas-client`, `power-automate-flow-spn`, `finance-approver-client`) exchange credentials for short-lived (`3600s`) **HS256 JWT** access tokens.
   - Least-privilege scopes (`requests.read`, `requests.write`, `approvals.decide`, `erp.sync`) enforce authorization at every endpoint.
   - For example, `power-apps-canvas-client` holds `requests.read` and `requests.write` only — it cannot invoke `/decide` or `/flows/reconcile`.
2. **Custom Connector API Key (`X-API-Key`)**:
   - Configured in `apiDefinition.swagger.json` (`securityDefinitions.api_key_auth`) and `apiProperties.json` as a `securestring` connection parameter mapped to Azure Key Vault / Power Platform Connection Secrets.
3. **HMAC-SHA256 Webhook Verification (`/api/v1/webhooks/erp-sync`)**:
   - Validates `X-ProcureFlow-Signature: sha256=<hex>` computed over `${timestamp}.${rawBody}` using constant-time comparison (`crypto.timingSafeEqual`), plus a `300s` replay protection window (`X-ProcureFlow-Timestamp`).

---

## 3. End-to-End Request & Approval Sequence

```mermaid
sequenceDiagram
    autonumber
    participant App as Power Apps Canvas
    participant Flow as Power Automate (SubmitRequest)
    participant API as ProcureFlow REST API
    participant Mgr as Approver (Teams/Canvas)

    App->>API: POST /api/v1/requests/validate (Preview Risk & Tier)
    API-->>App: 200 OK { riskScore, approvalTier, requiredApprovers }
    App->>Flow: Run(requestPayload)
    Flow->>Flow: Initialize varCorrelationId & varIdempotencyKey = guid()
    Flow->>API: POST /oauth/token (client_credentials)
    API-->>Flow: 200 OK { access_token (JWT) }
    Flow->>API: POST /api/v1/requests (Bearer JWT + Idempotency-Key + X-Correlation-ID)
    API->>API: Validate Rules + Evaluate Risk + Persist + Log Audit
    API-->>Flow: 201 Created { request, evaluation }
    alt approvalTier == AUTO_APPROVED
        Flow->>App: 200 OK (Auto-Approved)
    else approvalTier == MANAGER_SINGLE or FINANCE_AND_VP
        Flow->>Mgr: Start and wait for an approval
        Mgr-->>API: POST /api/v1/requests/:id/decide (SoD Verified)
        API-->>Flow: 200 OK { status: APPROVED }
    end
```

---

## 4. Data Exchange, Resilience & Error Handling

| Pattern | Implementation in ProcureFlow |
| :--- | :--- |
| **Idempotency** | `Idempotency-Key` header hashed alongside request body SHA-256; exact retries return cached `201` with `X-Idempotency-Replayed: true`; mismatched body returns `409 Conflict`. |
| **Correlation Tracing** | `X-Correlation-ID` propagated from Canvas App → Flow variable → API headers → Audit Logs → Flow Run Trace. |
| **Cursor Pagination** | `GET /api/v1/requests?limit=50&cursor=<lastId>` avoids `OFFSET` drift during batch ERP reconciliation. |
| **Transient Retries** | Power Automate `HTTP` actions specify `retryPolicy: { type: "exponential", count: 3..4, interval: "PT5S" }`. |
| **Try/Catch/Finally Scopes** | `SubmitRequestAndValidate.json` wraps API calls in `Scope_Try_Submit_And_Route` and routes failures (`Failed`, `TimedOut`, `Skipped`) to `Scope_Catch_Error_Handler` returning structured error JSON to Power Apps. |
| **RFC 7807 Errors** | All API 4xx/5xx responses return `application/problem+json` with `type`, `title`, `status`, `detail`, `code`, and `correlationId`. |

---

## 5. Power Platform ALM & Git Branching Architecture

1. **Source of Truth in Git**: All solution components live unpacked under `power-platform/solution/src/` (`Solution.xml`, `Workflows/*.json`, `CanvasApps/**/*.fx.yaml`, `Connectors/**/*.json`, `environmentvariabledefinitions/*.xml`).
2. **Environment Parameterization**: Environment Variables (`pf_ApiBaseUrl`, `pf_AutoApproveLimit`, `pf_VpApprovalLimit`) and Connection References (`pf_shared_procureflowapi`, `pf_shared_approvals`, `pf_shared_teams`) decouple code from Dev/Test/Prod endpoints.
3. **CI/CD Gate**: `.github/workflows/ci-and-alm.yml` validates backend API tests, OpenAPI schema, Power Automate workflow structure, and Power Platform Solution XML on every pull request, and supports `pac solution pack` / `pac solution import` promotion as a Managed Solution to Test and Prod.
