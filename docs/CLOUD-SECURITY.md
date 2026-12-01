# Cloud security (APEX 0.8.0)

**Status: implemented and tested locally; not deployed. Local tests do not establish production security.** The optional cloud server lives in `server/`. Nothing
runs anywhere until an operator deploys it; the static site keeps working without it (LOCAL ONLY).

0.8: security review checklist, findings and production-readiness statement in
[SECURITY-REVIEW-0.8.md](SECURITY-REVIEW-0.8.md); cloud backups use format v3 (NDJSON, below). **Not production-ready.**

## Architecture

The browser talks to the server only through the documented API below and the `CloudProvider` adapter
(`src/storage/provider.ts`). The server separates authentication (`server/auth.ts`), storage (`server/db.ts`,
SQLite through Node's built-in `node:sqlite`) and request handling, records, backups, conflicts and audit logging
(`server/app.ts`). No external dependency is used on the server.

| Endpoint | Purpose | Auth |
| --- | --- | --- |
| `GET /api/health` | Service check (does not mean "connected"); publishes the record and backup size limits (0.7) | none |
| `POST /api/auth/password` | Change the password (current one required); ends every session, rotates the caller's (0.7) | session |
| `POST /api/auth/register`, `POST /api/auth/login` | Create an account / sign in; returns a session token | none, rate limited |
| `POST /api/auth/logout`, `GET /api/auth/session` | End / confirm the session | token |
| `POST /api/auth/reset` | Set a new password with a one-time operator code | none, rate limited |
| `DELETE /api/account` | Delete the account and all its data (password required) | token |
| `DELETE /api/data` | Delete all synchronised items and cloud backups, keep the account (password required) | token |
| `GET /api/records`, `GET/PUT/DELETE /api/records/:type/:id` | Versioned sync records (`report`, `config`, `dataset`) | token |
| `GET/POST /api/backups`, `GET/DELETE /api/backups/:id` | Cloud backups (stored byte for byte) | token |
| `GET /api/usage`, `GET /api/audit` | Quota use; the user's own audit log | token |

## Authentication and sessions (0.7)

| Topic | 0.7 behaviour | Tested by |
| --- | --- | --- |
| Session token storage | Same site: **HttpOnly, SameSite=Strict cookie**, `Path=/api`, `Secure` except plain HTTP on loopback; page scripts can't read it. Cross-site (e.g. a GitHub Pages copy with a server elsewhere): the token is kept **in page memory only**; reloading signs you out. Requests the browser marks `Sec-Fetch-Site: cross-site` get no cookie at all, since browsers reject it (Firefox logs an error). 0.6 tokens left in localStorage are deleted at startup. | `server/security.test.ts`, `e2e/cloud.spec.ts` |
| CSRF | Cookie-authenticated changes need the `X-APEX-CSRF` header (a cross-site form can't send it); bodies must be JSON; CORS sends credentials only to `APEX_ALLOWED_ORIGINS`. Bearer tokens don't need the header. | `security.test.ts` |
| Expiry and revocation | Idle 7 days, absolute 30 days; logout deletes the session and clears the cookie; a reused token after logout is refused. | `server.test.ts`, `security.test.ts` |
| Rotation | Password change and reset end every session of the account; the caller continues with a new one. | `security.test.ts` |
| Brute force | 20 auth requests per 15 min per address, 10 logins per 15 min per email, generic failure message, constant-time path for unknown emails. | `server.test.ts`, `security.test.ts` |
| Password reset | One-time operator code (no email service), 30 minutes, stored hashed, single use; revokes all sessions. | `server.test.ts` |
| Account deletion | Password required; user, sessions, records, backups and reset codes removed in one transaction; audit entries anonymised (hash chain kept). | `server.test.ts`, `security.test.ts` |

Details from 0.6 that still apply:

- Passwords: 12–256 characters, hashed with scrypt (N = 2^15, r = 8, p = 1, 16-byte salt). Failed logins for an
  unknown email take as long as for a known one and get the same message.
- Sessions: 256-bit random tokens; only their SHA-256 is stored. Idle expiry 7 days, absolute limit 30 days (both
  configurable); logout deletes the session; a password reset revokes every session of the account.
- Password recovery: there is no email service. The operator runs `node server/admin.ts reset-code <email>` after
  confirming who is asking and gives the one-time code (valid 30 minutes, stored hashed, single use) to the user.
- Account deletion requires the password and removes the user, sessions, records, backups and reset codes in one
  transaction; the user's audit entries are deleted too and one anonymous `account-deleted` entry is kept.
- No identity is invented or hard-coded; there are no default accounts.

## Data protection

| Measure | Implementation | Status |
| --- | --- | --- |
| Access control | Every query is filtered by the authenticated user's id; other users' items answer 404 | Implemented, tested (two accounts) |
| HTTPS | The client refuses non-HTTPS servers except `localhost`; behind a TLS proxy, `APEX_REQUIRE_HTTPS=1` with `APEX_TRUST_PROXY=1` refuses plain HTTP and sends HSTS | Implemented, tested (proxy header simulated); TLS itself is the proxy's job |
| Encryption at rest | **Not implemented by APEX.** The SQLite file is encrypted only if the server's disk is | Depends on the host |
| End-to-end encryption | **Not implemented.** The server operator can read uploaded data | Not implemented |
| Input validation | JSON shape, field types, record types and ids, schema range, SHA-256 of every record body checked on upload | Implemented, tested |
| Request size limits | 16 kB for auth requests, 25 MB per record, 100 MB per backup (configurable) | Implemented, tested |
| Backup uploads (0.8) | JSON (v1/v2) or NDJSON (v3, `application/x-ndjson`); the first line must be an APEX backup header (v3 with its layout); stored byte for byte; only the owner can read it; damaged or foreign files refused with nothing stored | Implemented, tested |
| Quota | 500 MB per user by default (`APEX_USER_QUOTA_BYTES`); answers 507 when full | Implemented, tested |
| Rate limiting | 20 authentication requests per 15 min per address, 10 logins per 15 min per email, 600 API requests per minute per address | Implemented, tested (in memory, per server process) |
| CORS | Only origins in `APEX_ALLOWED_ORIGINS`; other origins get 403 and no CORS headers | Implemented, tested |
| Audit log | register, login, failed login, logout, password reset, record deletion, backup upload/download/deletion, cloud-data deletion, account deletion; no secrets or bodies. 0.7: each entry carries the SHA-256 of the previous one (hash chain); `node server/admin.ts verify-audit` detects edited or removed entries | Implemented, tested |
| Security headers (0.7) | All responses: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`; API: `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`. When the server also serves the app: a strict CSP (scripts only from the same origin; connections only to the server and the public F1 APIs), `X-Frame-Options: DENY`, immutable caching for hashed assets, no path traversal | Implemented, tested (no CSP violations in Chromium and WebKit; Firefox in CI) |
| SQLite integrity (0.7) | Multi-row changes run in transactions; concurrent writes with the same base version: exactly one wins, the rest get 409 | Implemented, tested |
| Database backup and restore (0.7) | `node server/admin.ts backup <file>` (online SQLite backup); restore keeps accounts, sessions, records and the audit chain | Implemented, tested (local file) |
| Error responses | 4xx messages written for users; 5xx answers are generic; server logs carry method, route, status and duration only (no tokens, bodies, emails or addresses) | Implemented, tested |
| Secrets in the client | None exist: the server has no service keys; the browser holds only the user's own session token | — |

## Encryption boundaries

| Layer | What APEX does | Status |
| --- | --- | --- |
| Transport (HTTPS) | The client refuses non-HTTPS servers except loopback; with `APEX_REQUIRE_HTTPS=1` behind a TLS proxy the server refuses plain HTTP and sends HSTS. TLS itself is terminated by the proxy or platform. | Implemented; real TLS not tested |
| Server-side storage | Passwords (scrypt), session tokens and reset codes are stored only as hashes. **Records and backups are stored as received, not encrypted by APEX.** | Implemented as stated |
| Operating-system disk | The SQLite file is encrypted only if the host's disk is. | Depends on the host |
| End-to-end | **Not implemented.** The server operator can read uploaded data. APEX is not end-to-end encrypted. | Not implemented |

Before 0.7 the session token lived in localStorage, readable by any script on the page; 0.7 removes that.

## What is uploaded and why

Only what the user selects: backup files they upload, and in sync mode the enabled item types (reports,
configurations) and the selected datasets (original bytes, processed copy, validation result), so they can be restored
or used on another device. Imported WEC files and telemetry are never uploaded unless selected. No upload happens
before the user has agreed to the terms shown in the consent dialog for that server, and none happens at startup.
Deleting cloud data or the account never deletes data in the browser.

## Deployment requirements (pending authorization)

- A host that runs Node 26+ with persistent disk for the SQLite file (`APEX_DB`), behind HTTPS (reverse proxy or
  platform TLS). Disk encryption on the host if encryption at rest is required.
- Environment: `APEX_ALLOWED_ORIGINS` (the site's origin, e.g. `https://<user>.github.io`), `APEX_REQUIRE_HTTPS=1`,
  `APEX_TRUST_PROXY=1` behind a proxy, optional `PORT`, `HOST`, `APEX_USER_QUOTA_BYTES`.
- Backups of the SQLite file and a process manager. Rate limits are per process; several instances need a shared limiter.
- No secret has to be created for APEX itself. Nothing has been deployed.

## Security testing in 0.7

`server/server.test.ts` (11 tests) and `server/security.test.ts` (10 tests) run against a real server on an ephemeral
port: cross-user access (records and backups answer 404), unauthorised backup access and synchronisation, session reuse
after logout, account deletion completeness, malformed JSON and wrong types, oversized bodies (413, nothing stored),
rate limits, concurrent synchronisation conflicts, audit tampering, database backup and restore, and the 0.6 database
upgrade. `e2e/cloud.spec.ts` checks the cookie session, the cross-site memory session and the CSP in browsers.
`npm audit` reports 0 known vulnerabilities in the installed packages (the server itself has no dependencies).

## Security testing in 0.8

`server/security.test.ts` adds NDJSON upload checks (12 tests); `e2e/providers.spec.ts` checks that a `javascript:` URL
in provider data is not rendered as a working link; `src/data/wec/openwec.test.ts` fails if any app code reads an API
key (since 2026-12-01 only the local dev server does, `scripts/openwec-proxy.ts`; this server never does); the real-Safari script now also checks the cross-site memory-token mode. All local; see
[SECURITY-REVIEW-0.8.md](SECURITY-REVIEW-0.8.md).

## Not verified

- Behaviour behind a real TLS proxy, on a public host, under load or with concurrent writers on one SQLite file.
- Security review by a third party, penetration testing, dependency audit of the Node runtime on a host.
- Rate limits across several server processes (they are per process).
