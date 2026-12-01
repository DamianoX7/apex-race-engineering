# Security review report (APEX 0.8.0)

Review of the optional cloud server (`server/`) and the browser app, done for 0.8 by the developer (Claude, the AI
assistant that wrote the code) with automated tests. **This is not an independent review: there was no third-party
review and no penetration test. The cloud server has been tested locally only, is not deployed, and is not
production-ready.** Architecture and earlier measures: [CLOUD-SECURITY.md](CLOUD-SECURITY.md).

| | Status |
| --- | --- |
| Implementation completed | Checklist reviewed; 0.8 additions (NDJSON backups, OpenWEC) reviewed; new tests added: DONE |
| Automated tests passed | `server/server.test.ts`, `server/security.test.ts` (12, one new), `src/storage/sync.integration.test.ts`, `src/data/wec/openwec.test.ts` (key never in the app), `e2e/cloud.spec.ts` (3 per browser), `e2e/providers.spec.ts` (script links), real Safari script: PASS |
| Real-data validation completed | Not applicable |
| Manual verification completed | Not performed (no deployment to verify) |

## Checklist

Status words: PASS (reviewed and tested), PASS (local) (tested only on this computer), OPEN (a gap that remains),
NOT PERFORMED.

| # | Area | What was reviewed | Status | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Authentication | scrypt (N = 2^15, r = 8, p = 1, 16-byte salt); 12–256 character passwords; the same message and timing for unknown emails; 20 auth requests / 15 min per address, 10 logins / 15 min per email | PASS (local) | `server.test.ts`: register, generic login failure, rate limits |
| 2 | Session expiration | 256-bit tokens, only SHA-256 stored; idle 7 days, absolute 30 days; logout deletes; reuse refused; password change and reset end every session and rotate the caller's | PASS (local) | `server.test.ts`: expiry; `security.test.ts`: logout, rotation |
| 3 | Authorisation boundaries | Every query filtered by the authenticated user; other users' records and backups answer 404, v3 NDJSON backups included | PASS (local) | `server.test.ts` (two accounts); `security.test.ts`: NDJSON backup readable by its owner only (new) |
| 4 | CSRF | Cookie-authenticated changes need `X-APEX-CSRF`; JSON bodies only (a cross-site form gets 415); cookie `SameSite=Strict`; bearer tokens exempt | PASS (local) | `security.test.ts` |
| 5 | XSS | React escapes all text; no `innerHTML`/`dangerouslySetInnerHTML`/`eval` in `src/` or `server/` (searched); URLs from provider data: React 19 replaces `javascript:` URLs; provider data (OpenF1, Jolpica, OpenWEC) is rendered as text | PASS | `e2e/providers.spec.ts`: a `javascript:` link in Jolpica data is not rendered as a working link (new) |
| 6 | Content-Security-Policy | When the APEX server serves the app: scripts from its own origin only; connections only to the server and the listed public APIs (OpenF1, Jolpica, MultiViewer; `https://api.openwec.com` was added in 0.8 and removed in 1.0); `frame-ancestors 'none'` | PASS (local) for the server; **OPEN** for static hosts | `security.test.ts`, `e2e/cloud.spec.ts` (no violations). A static host such as GitHub Pages sends no CSP; there APEX relies on React's escaping alone |
| 7 | CORS | Only `APEX_ALLOWED_ORIGINS`; other origins get 403 and no CORS headers; credentials only for allowed origins | PASS (local) | `server.test.ts`, `security.test.ts` |
| 8 | Security headers | `nosniff`, `Referrer-Policy: no-referrer`, API CSP `default-src 'none'`, `X-Frame-Options: DENY` on HTML, HSTS with `APEX_REQUIRE_HTTPS=1` | PASS (local) | `security.test.ts` |
| 9 | HttpOnly cookie session (same site) | `HttpOnly; SameSite=Strict; Path=/api`, `Secure` except plain HTTP on loopback; invisible to scripts | PASS (local) | `security.test.ts`; `e2e/cloud.spec.ts` (Chromium, WebKit; Firefox in CI); real Safari 27.2: cookie session works and `document.cookie` does not show it |
| 10 | In-memory token (cross-site deployment) | Server on another site: no cookie is set (requests marked `Sec-Fetch-Site: cross-site` get none); the token lives in page memory; a reload signs out | PASS (local) | `security.test.ts`; `e2e/cloud.spec.ts`; real Safari 27.2: bearer token accepted, cookies alone not signed in (new in 0.8) |
| 11 | Logs | Server log lines carry method, route pattern, status and duration only; no tokens, passwords, bodies, emails or addresses; 5xx answers are generic. The browser app has no `console.log`. The OpenWEC probe never prints its key | PASS (local) | `server.test.ts`: request log lines; search of `src/` |
| 12 | Secrets | The server needs no secret; no `.env` or key in the repository or its history (scanned for 1.0); nothing in the app or this server reads an API key. Since 2026-12-01 the local dev server reads the owner's OpenWEC key from the git-ignored `.env` and adds it only to APEX's own requests from the same computer ([OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md#local-use)) | PASS | `openwec.test.ts`: nothing under `src/` reads `OPENWEC_API_KEY` or sends `X-API-Key`; `scripts/openwec-proxy.test.ts`: other devices, other websites, missing keys and paths outside the API are refused, and no cookie is sent on; diff and history scans before each push |
| 13 | Database backup and restore | `node server/admin.ts backup <file>` (online SQLite backup API); restore = stop the server and replace the file; restore keeps accounts, sessions, records, backups and the audit chain | PASS (local) | `security.test.ts`: backup and restore |
| 14 | Administrator access | No administrator endpoints or roles over HTTP. Operator commands (`server/admin.ts`: reset code, backup, audit verification) need shell access to the host and the database file | PASS (by design); **OPEN**: anyone with host or file access has full access | Code review |
| 15 | Audit log integrity | Append-only hash chain over every entry; account deletion anonymises entries and keeps the chain; `verify-audit` finds edited, inserted or removed entries | PASS (local); **OPEN**: someone with write access to the file can rebuild the whole chain, since its head is not stored elsewhere | `security.test.ts`: tampering detected |
| 16 | Upload validation (0.8: NDJSON) | Content type JSON or NDJSON only; the first line must be an APEX backup header (v3 needs its layout); size limit before storing (100 MB); stored byte for byte; damaged or foreign files refused with nothing stored | PASS (local) | `security.test.ts` (new), `server.test.ts`, `sync.integration.test.ts` |
| 17 | End-to-end encryption | **Not implemented.** The server operator can read uploaded data; records and backups are stored as received. Disclosed in the consent dialog before any upload and in the docs | Disclosed | `src/components/Cloud.tsx` (consent text), [CLOUD-SECURITY.md](CLOUD-SECURITY.md) |
| 18 | Dependencies | `npm audit`: 0 known vulnerabilities (2026-11-20); the server uses no third-party packages | PASS | `npm audit` |
| 19 | TLS, public hosting, load | Not tested: no deployment was authorised | NOT PERFORMED | — |
| 20 | Independent review, penetration test | Not done | NOT PERFORMED | — |

## Findings to address before any production use

1. **Independent security review and penetration test** (items 19, 20).
2. **Deployment checks** behind a real TLS proxy: HSTS, `Secure` cookies, `APEX_TRUST_PROXY`, CORS for the real
   origin, and the cross-site memory-token mode on the real hosts.
3. **Rate limits are per process and in memory**: several instances need a shared limiter.
4. **Audit chain anchoring**: periodically store the latest chain hash outside the database (item 15).
5. **Static-host CSP** (item 6): a `<meta>` CSP in `index.html` would add a second layer on GitHub Pages; it would
   need to allow the user-configured cloud server address.
6. **Operational**: scheduled database backups with restore drills, monitoring, log retention, a disclosure process.
7. **Encryption at rest** depends on the host's disk; end-to-end encryption is not offered and stays disclosed.

## Production readiness

**Not production-ready.** Local tests show the intended behaviour on one computer; they do not establish security on
a public host. Nothing was deployed and the server must not be described as production-ready until items 19 and 20
and the findings above are done.
