# Implementation status and release gates

The source blueprint is the product intent. This file distinguishes running code from planned work.

| Capability | Status |
| --- | --- |
| Terminal, stock-aware checkout and immutable snapshots | Implemented, automated API tests |
| Cash/card/split, change, void and shift reconciliation | Implemented as record-keeping; no external payment integration |
| Inventory, stocktake, thresholds | Implemented; basic metadata, no complete lot ledger |
| Members and purchase history | Implemented; manual verification only |
| Platform stores, modules, delegation, staff and roles | Implemented; basic screens and API |
| Server authorization/tenant scope | Implemented, negative API tests; not database-native RLS |
| Reports and audit export | Basic implementation; reporting scope is store-specific |
| Auth | Local password and session; no reset, invites, MFA or external provider |
| Offline mode | Online-only fail-closed; durable device queue pending |
| Leafly, receipt email, photo generation | Pending approved integration providers and credentials |
| Member recommendations, advanced UI flows | Pending |
| Production release and compliance gates | Pending |

## Release sequence

1. Review threat model, authentication/session lifecycle, tenant isolation and independent security testing; migrate to an appropriate production database with RLS and schema migrations.
2. Set up managed secrets, TLS, backup/restore drills, observability, rate limits, disaster recovery and staging; conduct load and device/browser tests.
3. Establish the intended lawful operating model through qualified advisers. Implement required controls: licensing records, lot-level stock ledger and expiry, policy-based member verification and purchase limits, privacy notice/retention/data requests, transaction exports.
4. Connect an approved payment processor, receipt provider and any authorized catalog service; verify reconciliation and failure behavior.
5. Design offline semantics explicitly: registered devices, encrypted local storage, acknowledgement and idempotency contracts, conflict resolution, current permission/eligibility evaluation, audit and manual exception review. Until validated, keep offline selling disabled.
6. Complete UX and accessibility review, printer testing, install/onboarding workflow, end-to-end acceptance, and pilot sign-off before real use.

## Automated validation

`npm test` runs API integration tests in an isolated in-memory database on a loopback port. It covers unauthenticated access, two-store isolation, delegation/privilege checks, valid staff creation, shift gating, invalid-payment rollback, duplicate concurrent checkout, stale stocktake protection, void, cash reconciliation, suspension, module gating, and HTTP application serving. Browser visual QA is pending.
