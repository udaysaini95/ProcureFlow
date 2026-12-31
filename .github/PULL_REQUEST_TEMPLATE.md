## Summary
<!-- Describe the business requirement or defect addressed by this PR -->

## Power Platform & API Checklist
- [ ] Unpacked solution changes committed under `power-platform/solution/src/` (no `.zip` binaries)
- [ ] No hardcoded URLs or secrets (used Environment Variables / Connection References)
- [ ] API changes include RFC 7807 error handling and `X-Correlation-ID` propagation
- [ ] Ran `npm test` and `npm run validate:solution` locally
- [ ] Updated `docs/API-Contract.md` or `docs/Architecture.md` if contracts changed
