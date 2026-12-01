# Security

## Scope

- **The web app** runs in the browser, stores data in the browser's IndexedDB and calls public APIs; it needs no
  account, key or secret.
- **The optional server** (`server/`) is implemented and tested locally only. It has not been deployed, penetration
  tested or reviewed by an external auditor, and is **not** a production service. Its design and the local security
  review are in [docs/CLOUD-SECURITY.md](docs/CLOUD-SECURITY.md) and [docs/SECURITY-REVIEW-0.8.md](docs/SECURITY-REVIEW-0.8.md).

## Reporting a vulnerability

Please do not put details of a vulnerability in a public issue. Open an issue that only says you have a security
report, and a private way to send it will be arranged. This is a portfolio project with no bug bounty.

## What the code does to stay safe

No secrets in the repository; imported files are parsed as data (no `eval`, no HTML injection: provider text is
rendered as text and `javascript:` links are refused); backups are checked against fingerprints and a hash chain before
restore; the server uses scrypt password hashing, expiring HttpOnly sessions, CSRF checks, rate limits, quotas, audit
logging and a strict Content-Security-Policy.
