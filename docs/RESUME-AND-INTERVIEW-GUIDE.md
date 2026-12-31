# Resume Bullets & Interview Preparation Guide

Use this guide to add **ProcureFlow** to your resume cleanly and answer technical or behavioral questions with confidence.

---

## 1. Ready-to-Paste Resume Project Section

**ProcureFlow — Enterprise Purchase & Vendor Governance Platform** | *Power Apps, Power Automate, OpenAPI 2.0, OAuth 2.0/JWT, Node.js, GitHub Actions*
- **Power Apps & Power Automate Delivery**: Built a 4-screen responsive **Power Apps Canvas** application (`App.fx.yaml`, `NewRequestScreen.fx.yaml`, `ApprovalsScreen.fx.yaml`) integrated with **3 Power Automate Cloud Flows** (instant PowerApps V2 trigger, approval webhook sync, and scheduled daily ERP reconciliation) featuring `Scope` try/catch error handling, exponential retry policies, and tiered `Switch` approval routing.
- **API Integration, Auth & Data Exchange**: Designed an **OpenAPI 2.0 Custom Connector** and REST integration service implementing **OAuth 2.0 Client Credentials (HS256 JWT)** with scoped RBAC, **API Key** connector auth, **HMAC-SHA256** signed webhooks with replay protection, **Idempotency-Key** deduplication, cursor pagination, and **RFC 7807** error contracts.
- **Business Analysis & System Architecture**: Authored a full **Business Requirements Document (BRD)** (AS-IS vs. TO-BE analysis, RACI matrix, functional/non-functional specs) and **Architecture Decision Docs** enforcing automated vendor risk scoring and **Separation of Duties (SoD)** controls.
- **Git-Based ALM & CI/CD**: Structured the Power Platform solution in unpackaged source-control format (`Solution.xml`, `.fx.yaml`, workflow JSON, Environment Variables, Connection References) with **GitHub Actions** CI running automated API integration tests and solution schema validation on pull requests.

*(Compact 3-bullet version if space is tight)*:
- **Engineered** an enterprise procurement and vendor approval platform using a **4-screen Power Apps Canvas App**, **3 Power Automate Cloud Flows** (`Switch` tiered routing, `Scope` try/catch error handling, exponential retries), and an **OpenAPI 2.0 Custom Connector**.
- **Implemented** secure API data exchange using **OAuth 2.0 Client Credentials (JWT)**, **HMAC-SHA256** webhook verification, **Idempotency-Key** deduplication, cursor pagination, and **Separation of Duties** RBAC in a tested Node.js backend + interactive simulator workbench.
- **Established** Git-based Power Platform **ALM** with unpackaged Solution XML/YAML/JSON artifacts, Environment Variables, PR templates, and **GitHub Actions** automated testing and solution validation.

---

## 2. Skills Keywords to Add to Your Resume
`Power Apps (Canvas, Power Fx)` • `Power Automate (Cloud Flows, Approvals, Error Scopes)` • `Custom Connectors (OpenAPI / Swagger 2.0)` • `OAuth 2.0 / JWT` • `REST API Integration` • `HMAC Webhooks` • `Power Platform ALM (Solution XML, Environment Variables)` • `Git & GitHub Actions` • `Requirements Analysis (BRD, RACI)`

---

## 3. 60-Second Interview Walkthrough
> "In **ProcureFlow**, I solved a common enterprise bottleneck where purchase and vendor onboarding requests happen over email without budget checks, audit trails, or duplicate prevention. I started by capturing stakeholders, AS-IS/TO-BE flows, and RACI/NFRs in a BRD, then designed a solution with a 4-screen Power Apps Canvas app connected to a REST API via an OpenAPI 2.0 Custom Connector and three Power Automate Cloud Flows.
>
> To make data exchange production-grade, the flows acquire OAuth 2.0 Client Credentials JWT tokens, send a GUID `Idempotency-Key` and `X-Correlation-ID` on retries, route approvals dynamically across auto-approve, manager, and Finance+VP tiers, enforce Separation of Duties so requesters can't self-approve, and synchronize approved requests via HMAC-SHA256 signed webhooks. I unpacked the Power Platform solution into Git with environment variables, connection references, automated tests, and a live local workbench so anyone can verify the end-to-end execution locally without needing an M365 tenant."

---

## 4. Likely Technical Interview Q&A (Mapped to This Repo)

1. **How do you prevent duplicate records when a Power Automate HTTP action retries on a timeout?**
   - *Answer*: In `NewRequestScreen.fx.yaml` and `SubmitRequestAndValidate.json`, we generate a GUID `varIdempotencyKey` once per submission (`GUID()`) and pass it in the `Idempotency-Key` header. In `backend/src/server.mjs`, we hash the payload with SHA-256; identical retries return the cached `201` response with `X-Idempotency-Replayed: true`, while mismatched payloads return `409 Conflict`.

2. **How do you handle errors in Power Automate Cloud Flows?**
   - *Answer*: Every critical HTTP integration is wrapped inside `Scope_Try_Submit_And_Route` with exponential `retryPolicy`. A parallel `Scope_Catch_Error_Handler` runs only on `["Failed", "TimedOut", "Skipped"]` via `runAfter`, returns an RFC-compliant failure payload with `varCorrelationId` back to Power Apps (`IfError(...)` shows `Notify(..., NotificationType.Error)`), and terminates the flow with a structured error code.

3. **How do you move a Power Apps + Power Automate solution across Dev, Test, and Prod using Git?**
   - *Answer*: We keep the solution unpacked in Git (`power-platform/solution/src/`) so `.fx.yaml`, `Workflows/*.json`, and `apiDefinition.swagger.json` can be diffed and peer-reviewed in Pull Requests. Hardcoded URLs and secrets are eliminated using **Environment Variables** (`pf_ApiBaseUrl`, `pf_AutoApproveLimit`, `pf_VpApprovalLimit`) and **Connection References**, and `.github/workflows/ci-and-alm.yml` validates tests and solution artifacts on every PR.

4. **How do you secure communication between Power Platform and your backend API?**
   - *Answer*: Dual layers: OAuth 2.0 `client_credentials` issuing HS256 JWT tokens with least-privilege scopes (`requests.read`, `requests.write`, `approvals.decide`, `erp.sync`), API Key support in the Custom Connector's `securityDefinitions`, and `HMAC-SHA256` + 300-second timestamp replay protection on inbound ERP sync webhooks (`/api/v1/webhooks/erp-sync`).

5. **Why use cursor pagination instead of offset pagination in `DailyERPReconciliation.json`?**
   - *Answer*: During batch ERP syncs, new requests can arrive or transition status concurrently; offset pagination (`?page=2`) can skip or duplicate records. Cursor pagination (`?limit=50&cursor=<lastId>`) guarantees stable traversal.
