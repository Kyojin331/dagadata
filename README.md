# DagaData

A self-contained, multi-store retail operations application based on the supplied OmniPOS Pro blueprint. **Version 0.1.0 — development foundation, not approved for live trading.** The public repository contains code and synthetic fixtures only.

## Run locally

Requires Node.js 24+ (built-in SQLite; no third-party runtime dependencies).

```sh
npm test
npm start -- --demo
```

Open http://127.0.0.1:3000.

| Demo account | Password |
| --- | --- |
| owner@example.test | DemoOwner!2026 |
| cashier@example.test | DemoCashier!2026 |

Demo mode is for synthetic data only. Never expose it to the internet. It persists data in `data/dagadata.sqlite`; use a separate database for any non-demo environment.

For a fresh non-demo local development database, set `DAGADATA_DB`, `DAGADATA_ADMIN_EMAIL`, and `DAGADATA_ADMIN_PASSWORD` (at least 12 characters) in your environment and run `npm start`. Admin credentials are used to bootstrap only an empty database; passwords are salted and scrypt-hashed. Default binding is loopback. The owner creates a store, selects it, creates staff from Team, loads test inventory, and opens a shift. Do not place actual personal data in the development system.

## Implemented

- Responsive terminal, product categories/search, stock-capped cart, cash/card/split payment recording, change and printable receipt.
- Store-specific catalog and stock thresholds, stocktake with optimistic conflict check, product activity/expiry checks, audit of mutations.
- Member register, verified-member selection, suspension, purchase history.
- Open/close shifts, cash/card totals, cash variance, sales history, void with reason and precisely-once stock return.
- Store-scoped report KPIs, daily revenues, top products, stock alerts; audit CSV export.
- Platform owner console: stores, plans, module toggles, suspension, manager role and permission boundary.
- Staff management, delegated role creation, global templates, permission enforcement on API endpoints, session revocation on staff changes.
- Atomic SQLite transactions, server-priced immutable sale snapshots, integer cents, unique idempotency keys; no direct browser database writes.
- Local password sign-in, cookie-based sessions, rate limit, same-origin write protections and restrictive content security policy.
- Eleven integration tests plus syntax checks, GitHub Actions CI configuration.

## Architecture and changes from the blueprint

The supplied [source blueprint](docs/blueprint.md) describes an existing Base44 app but the GitHub repository was empty and no Base44 project source or credentials were provided. This implementation intentionally uses a portable Node HTTP server, SQLite and a plain browser SPA, not React/Base44. It is intended to provide a runnable base without external services. The blueprint is retained for intent, not as proof of implemented features or verified legal guidance.

`server.mjs` owns identity, store context, permissions, data access, and transaction boundaries. `public/` contains the browser application. `tests/` exercises the actual HTTP API against an isolated database. SQLite single-process deployment serializes write transactions. Isolation is application-enforced by scoped queries; this is **not database-native RLS**.

## Important operational limitations

- Not production hardened. No MFA, password recovery, invite emails, secure hosted reverse proxy, encryption at rest, external security review, or backup/restore automation. Keep bound to localhost. Set secure cookies and use HTTPS for any eventual hosted deployment.
- Offline sales intentionally disabled. Cached/offline data is not accepted and a server acknowledgement is required. Idempotency handles a retry during an active cart session, but no durable offline queue exists.
- No live card processor; cash/card amounts are bookkeeping records only. No payment settlement or fiscal integration.
- No Leafly integration, image upload/generation, email receipts, full member recommendation workflow, or automated purchase limits.
- No licence register, complete batch movements/recalls, consent/retention/DSAR system, pharmacy dispensing or tax invoicing. Simple per-product batch/expiry fields are not a complete lot-tracking system. The software does not verify legal eligibility, certify compliance or authorize trading.
- The UI has not received formal accessibility, browser/device, printer or load testing. Do not treat passing API tests as production certification or UI validation.
- Audit is application append-only, not cryptographically tamper-evident. SQLite administrators can modify database records. Production multi-instance hosting needs further storage and auth design.

See [implementation backlog](docs/implementation-status.md) before deployment. Do not use real customer or regulated product records until these gaps are reviewed.
