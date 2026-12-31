# Business Requirements Document (BRD)
## Project: ProcureFlow — Enterprise Purchase & Vendor Onboarding Governance

### 1. Executive Summary
Procurement and new vendor onboarding requests were previously submitted via ad-hoc emails and shared spreadsheets. Finance and Security teams lacked visibility into budget commitments, compliance reviews, and approval bottlenecks, resulting in duplicate POs, delayed SaaS renewals, and manual ERP data entry.

**ProcureFlow** replaces manual email handoffs with a unified **Power Apps Canvas application**, three **Power Automate Cloud Flows**, an **OAuth2-secured Custom Connector**, and a **REST Integration API** supporting automated risk scoring, Separation of Duties (SoD), and signed ERP synchronization.

---

### 2. Stakeholder & RACI Matrix

| Role | Responsibility | R | A | C | I |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Department Requester** | Submits purchase/vendor details via Power Apps | ✓ | | | |
| **Cost Center Manager** | Reviews mid-tier spend & departmental alignment | ✓ | | | |
| **Security / Compliance** | Verifies SOC2 & new-vendor onboarding risk | | | ✓ | |
| **Finance Controller** | Enforces budget thresholds & executive tier sign-off | | ✓ | | |
| **Platform Engineering** | Maintains Power Platform ALM, API integration, and CI/CD | ✓ | | ✓ | |

---

### 3. AS-IS vs. TO-BE Process Analysis

| Dimension | AS-IS (Manual Email/Excel) | TO-BE (ProcureFlow Automated) |
| :--- | :--- | :--- |
| **Intake Validation** | Incomplete forms require 2–3 email follow-ups | Real-time Power Fx validation + API dry-run preview |
| **Approval Routing** | Manually forwarded; unclear thresholds | Automated 3-tier `Switch` routing (`<= $500` auto, `<= $5k` manager, `> $5k` Finance + VP) |
| **Duplicate Prevention** | Re-sent emails create duplicate POs | GUID `Idempotency-Key` header prevents duplicate records across retries |
| **Compliance Control** | Self-approvals occasionally missed | Enforced Separation of Duties (`403 Forbidden` if approver == requester) |
| **ERP Sync** | Manual weekly CSV upload | Nightly `DailyERPReconciliation` flow + HMAC-SHA256 signed webhook |
| **Traceability** | Scattered email threads | End-to-end `X-Correlation-ID` + immutable audit trail |

---

### 4. Functional Requirements (FR)

- **FR-01 — Unified Intake App**: Requesters submit purchases across 4 categories (`SaaS License`, `Cloud Infrastructure`, `Hardware`, `Consulting`) with live cost-center budget lookup.
- **FR-02 — Automated Risk Scoring**: Requests are scored (`0–100`) based on new-vendor status (`+30`), missing SOC2 review on SaaS (`+25`), spend above `$5,000` (`+25`), and budget overrun (`+40`).
- **FR-03 — Tiered Approval Routing**:
  - **Tier 1 (`AUTO_APPROVED`)**: Amount `<= $500`, existing vendor, `LOW` risk, within remaining budget.
  - **Tier 2 (`MANAGER_SINGLE`)**: Amount `<= $5,000` (or new vendor/medium risk within budget).
  - **Tier 3 (`FINANCE_AND_VP`)**: Amount `> $5,000` requiring sequential Manager → Finance Controller → VP sign-off.
  - **Tier 4 (`FINANCE_EXCEPTION`)**: Any request exceeding remaining cost center budget.
- **FR-04 — Separation of Duties (SoD)**: System blocks any requester from approving or rejecting their own request.
- **FR-05 — Idempotent Submission**: Repeated Power Automate retries carrying the same `Idempotency-Key` return the original `201` payload (`X-Idempotency-Replayed: true`).
- **FR-06 — ERP Reconciliation Batch**: Scheduled daily flow reconciles `APPROVED` requests into `SYNCED_TO_ERP` with assigned PO numbers and HMAC signatures.
- **FR-07 — Auditability**: Every create, approval, rejection, and ERP sync event writes an immutable audit entry with actor identity and `X-Correlation-ID`.

---

### 5. Non-Functional Requirements (NFR)

- **NFR-01 — Authentication & Least Privilege**: OAuth 2.0 `client_credentials` JWT tokens with scoped RBAC (`requests.read`, `requests.write`, `approvals.decide`, `erp.sync`) plus API key support for service connectors.
- **NFR-02 — Webhook Integrity**: Inbound ERP webhooks must verify `HMAC-SHA256` signatures within a 300-second replay window.
- **NFR-03 — Resilience & Error Handling**: Power Automate HTTP actions use exponential backoff (`3–4` retries) wrapped in `Scope_Try` / `Scope_Catch` blocks; API errors conform to RFC 7807 (`application/problem+json`).
- **NFR-04 — Environment Portability**: Solution uses Power Platform Environment Variables (`pf_ApiBaseUrl`, `pf_AutoApproveLimit`, `pf_VpApprovalLimit`) and Connection References for zero-edit Dev → Test → Prod promotion.
- **NFR-05 — Source Control & CI**: Unpackaged solution XML/YAML/JSON artifacts validated on every pull request via GitHub Actions.

---

### 6. Target Delivery KPIs
- **Intake Turnaround Time**: Reduce low-risk approval cycle from 3 days to `< 5 seconds` (auto-approval path).
- **Duplicate PO Rate**: `0%` via `Idempotency-Key` deduplication.
- **Audit Completeness**: `100%` of state transitions linked to a correlation ID and authenticated principal.
