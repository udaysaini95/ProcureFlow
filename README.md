# ProcureFlow — Enterprise Purchase & Vendor Onboarding Platform

[![CI & Power Platform Validation](https://img.shields.io/badge/CI-Tests%20%26%20Solution%20Validator-0F6CBD)](#ci--git-alm-workflow)
[![Power Platform](https://img.shields.io/badge/Power%20Platform-Canvas%20%2B%20Cloud%20Flows-742774)](#power-platform-solution-artifacts)
[![Auth](https://img.shields.io/badge/Auth-OAuth2%20JWT%20%2B%20HMAC--SHA256-107C10)](#security--data-exchange)

**ProcureFlow** is an end-to-end enterprise procurement and vendor onboarding governance solution built with **Microsoft Power Apps (Canvas)**, **Power Automate Cloud Flows**, an **OpenAPI 2.0 Custom Connector**, a **Node.js OAuth 2.0 / REST Integration API**, and an **interactive local Workbench** for live demonstration and testing without requiring an M365 tenant.

---

## Key Capabilities & Engineering Highlights

| Requirement Area | Implementation in ProcureFlow |
| :--- | :--- |
| **Power Apps (Canvas & Power Fx)** | 4-screen responsive Canvas App unpacked source (`App.fx.yaml`, `DashboardScreen.fx.yaml`, `NewRequestScreen.fx.yaml`, `ApprovalsScreen.fx.yaml`, `RequestDetailScreen.fx.yaml`) using `Concurrent`, `ClearCollect`, `Filter`, `IfError`, `GUID()` idempotency keys, and Separation-of-Duties UI locks. |
| **Power Automate Cloud Flows** | 3 workflow definitions (`SubmitRequestAndValidate.json`, `ApprovalDecisionWebhookSync.json`, `DailyERPReconciliation.json`) with `PowerAppV2`, HTTP Webhook, and `Recurrence` triggers, `Scope` try/catch error handling, exponential retry policies, `ParseJson` schemas, and tiered `Switch` approval routing. |
| **API Integration & Auth** | OAuth 2.0 `client_credentials` (`POST /oauth/token`) issuing scoped HS256 JWT tokens, Custom Connector API Key (`X-API-Key`), HMAC-SHA256 signed webhooks with 300s replay protection, cursor pagination, `Idempotency-Key` deduplication, `X-Correlation-ID` tracing, and RFC 7807 (`application/problem+json`) errors. |
| **Business Analysis & Architecture** | Complete [BRD](docs/BRD-Business-Requirements.md) (AS-IS vs. TO-BE, RACI, FR/NFRs, KPIs), [Architecture Design](docs/Architecture.md) with Mermaid diagrams, and [API Contract](docs/API-Contract.md). |
| **Git-Based ALM & Collaboration** | Unpackaged `pac solution unpack` structure with Environment Variables (`pf_ApiBaseUrl`, `pf_AutoApproveLimit`, `pf_VpApprovalLimit`), Connection References, `CONTRIBUTING.md`, PR template, and GitHub Actions CI. |

---

## Quick Start (Runs Locally in < 5 Seconds)

> **Prerequisites**: Node.js `>= 20` (zero external `npm` package downloads required — uses native Node HTTP, Crypto, and Test Runner).

```powershell
# 1. Run automated API integration & Power Platform solution validation tests
npm test
npm run validate:solution

# 2. Start the Integration API & Interactive Workbench UI
npm start
```

Open **`http://localhost:3000`** in your browser to use the live workbench:
1. **Power Apps Canvas Runtime**: Switch personas (Requester / Manager / Finance / VP), preview vendor risk & approval tiers, submit requests, test `Idempotency-Key` replay deduplication, enforce Separation of Duties, and run ERP batch sync.
2. **Power Automate Flow Monitor**: Inspect step-by-step execution traces mirroring `Workflows/*.json`.
3. **API & OAuth2 Inspector**: View live decoded HS256 JWT claims and every traced HTTP request/response.
4. **Audit & Cost Centers**: Monitor real-time department budget commitments and immutable audit events.

---

## Architecture Overview

```mermaid
flowchart LR
    PA["Power Apps Canvas App\n(4 Screens .fx.yaml)"] -->|Validate / Read| CC["Custom Connector\n(OpenAPI 2.0 + OAuth2)"]
    PA -->|Trigger Flow| F1["Power Automate:\nSubmitRequestAndValidate"]
    F1 -->|client_credentials| OAUTH["/oauth/token\n(HS256 JWT)"]
    F1 -->|Idempotent POST| API["ProcureFlow REST API"]
    CC -->|Bearer / X-API-Key| API
    F1 -->|Switch Tier| APR["Approvals / Teams"]
    APR -->|Webhook| F2["Power Automate:\nApprovalDecisionWebhookSync"]
    F2 -->|POST /decide| API
    F3["Power Automate:\nDailyERPReconciliation"] -->|Cursor GET + Reconcile| API
    API -->|HMAC-SHA256| ERP["ERP Webhook Gateway"]
```

---

## Repository Structure

```text
├── .github/
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/ci-and-alm.yml            # CI tests + Power Platform solution validation + ALM hooks
├── backend/
│   ├── src/
│   │   ├── server.mjs                      # REST API, OAuth2 token server, static workbench server
│   │   ├── auth.mjs                        # HS256 JWT sign/verify, RBAC scopes, API Key, HMAC-SHA256
│   │   ├── rules.mjs                       # Risk scoring & 4-tier approval routing engine
│   │   ├── flowRunner.mjs                  # Live Power Automate step execution tracer
│   │   ├── store.mjs                       # Persistence, idempotency cache, audit log
│   │   └── httpUtils.mjs                   # Correlation IDs & RFC 7807 Problem Details
│   └── test/
│       ├── api.test.mjs                    # End-to-end API, Auth, RBAC, SoD, Idempotency & Webhook tests
│       └── solution.test.mjs               # Validates Solution XML, Workflows JSON, Swagger 2.0 & Power Fx YAML
├── frontend/                               # Interactive Power Apps + Flow Monitor + API Inspector UI
├── power-platform/solution/src/            # Authentic unpackaged Power Platform Solution source
│   ├── Other/                              # Solution.xml & Customizations.xml
│   ├── environmentvariabledefinitions/     # Dev/Test/Prod environment variables
│   ├── Connectors/ProcureFlowAPI/          # OpenAPI 2.0 swagger + apiProperties.json
│   ├── Workflows/                          # 3 Power Automate Cloud Flow definitions
│   └── CanvasApps/ProcureFlowCanvas/       # CanvasManifest + 5 Power Fx .fx.yaml source files
├── scripts/validate-solution.mjs           # Automated solution schema & cross-reference checker
└── docs/
    ├── BRD-Business-Requirements.md        # Business requirements, RACI, AS-IS/TO-BE analysis
    ├── Architecture.md                     # Security, sequence diagrams, resilience & ALM design
    ├── API-Contract.md                     # Endpoint & RFC 7807 specifications
    ├── PowerPlatform-Import-Guide.md       # pac CLI import instructions for M365 Developer Plan
    └── RESUME-AND-INTERVIEW-GUIDE.md       # Resume bullets & technical interview Q&A
```

---

## Documentation Index
- [Business Requirements Document (BRD)](docs/BRD-Business-Requirements.md)
- [Technical Architecture & Security Design](docs/Architecture.md)
- [REST & Webhook API Contract](docs/API-Contract.md)
- [Power Platform Import Guide (`pac` CLI)](docs/PowerPlatform-Import-Guide.md)
- [Resume Bullets & Interview Q&A Guide](docs/RESUME-AND-INTERVIEW-GUIDE.md)
- [Collaborative Git & ALM Guide](CONTRIBUTING.md)
