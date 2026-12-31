# Contributing & Power Platform Git ALM Workflow

ProcureFlow follows a **Source-First Git ALM** workflow so multiple makers and backend engineers can collaborate safely without overwriting each other's Power Apps or Power Automate changes.

## Branching Model
- `main`: Protected release branch; deploys Managed Solution artifacts to Test/Prod.
- `feat/<ticket>-<short-name>`: Feature branches created from `main` for Canvas screens, Cloud Flows, or API endpoints.
- `fix/<ticket>-<short-name>`: Defect fixes with regression test coverage.

## Power Platform Co-Authoring Workflow
1. Pull latest `main` and create a feature branch.
2. Export changes from your personal Dev environment and unpack into source control:
   ```powershell
   pac solution unpack --zipfile ProcureFlowGovernance.zip --folder power-platform/solution/src --packagetype Unmanaged
   pac canvas unpack --msapp ProcureFlowCanvas.msapp --sources power-platform/solution/src/CanvasApps/ProcureFlowCanvas
   ```
3. Never commit environment-specific URLs or secrets:
   - Use **Environment Variables** (`pf_ApiBaseUrl`, `pf_AutoApproveLimit`, `pf_VpApprovalLimit`).
   - Use **Connection References** (`pf_shared_procureflowapi`, `pf_shared_approvals`, `pf_shared_teams`).
4. Verify locally before pushing:
   ```powershell
   npm test
   npm run validate:solution
   ```
5. Open a Pull Request using `.github/PULL_REQUEST_TEMPLATE.md` and ensure CI passes.

## Commit Convention
Follow Conventional Commits (`feat:`, `fix:`, `docs:`, `ci:`, `test:`, `refactor:`).
