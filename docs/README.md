# Documentation

Start with the project [README](../README.md). Licences and attribution: [DATA_ATTRIBUTION.md](../DATA_ATTRIBUTION.md) (data), [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) (software). Commit hashes and CI run numbers in these documents refer to the private development repository; release, model and validation-record identifiers are the stable references. Then, by topic:

## Understanding the project

| Document | What it covers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Layers, F1/WEC separation, data flow, storage, reports, testing (with diagrams) |
| [ALGORITHMS.md](ALGORITHMS.md) | Every significant model: question, formula, assumptions, worked example, validation |
| [DATA-SOURCES.md](DATA-SOURCES.md) | Providers, coverage, resolution, missing data, restrictions and terms |
| [DATA-PROVENANCE.md](DATA-PROVENANCE.md) | Lineage from source to report, data statuses, checks, duplicates, versioning |
| [KNOWN-LIMITATIONS.md](KNOWN-LIMITATIONS.md) | What APEX cannot do, in one place |

## Validation

| Document | What it covers |
| --- | --- |
| [MODEL-VALIDATION-REPORT.md](MODEL-VALIDATION-REPORT.md) | Status and evidence of every model (generated from the code) |
| [VALIDATION-AND-FAILURES.md](VALIDATION-AND-FAILURES.md) | What passed, what failed, what could not be tested, what changed after each investigation |
| [MODEL-VALIDATION.md](MODEL-VALIDATION.md) | The validation framework: status criteria, records, the dashboard |
| [F1-MODEL-REVALIDATION-0.8.md](F1-MODEL-REVALIDATION-0.8.md) | The second validation of the failed F1 models on new circuits |
| [WEC-REAL-DATA-VALIDATION.md](WEC-REAL-DATA-VALIDATION.md) | Why WEC timing-file validation has not been performed, and the procedure |

## Using and running it

| Document | What it covers |
| --- | --- |
| [REPRODUCING.md](REPRODUCING.md) | Installation, an F1 demonstration on real data and a WEC demonstration on synthetic data, with expected output; troubleshooting |
| [TESTING.md](TESTING.md) | Test levels, commands, what they prove, manual checks |
| [../DEPLOYMENT.md](../DEPLOYMENT.md) | Static hosting, environment, optional server |

## Subsystems

| Document | What it covers |
| --- | --- |
| [STORAGE-ARCHITECTURE.md](STORAGE-ARCHITECTURE.md), [INDEXEDDB-MIGRATION.md](INDEXEDDB-MIGRATION.md), [BACKUP-MEMORY.md](BACKUP-MEMORY.md), [MIGRATION-0.6.0.md](MIGRATION-0.6.0.md) | Browser storage, migrations, backups |
| [SYNC-CONFLICT-RESOLUTION.md](SYNC-CONFLICT-RESOLUTION.md), [CLOUD-SECURITY.md](CLOUD-SECURITY.md), [SECURITY-REVIEW-0.8.md](SECURITY-REVIEW-0.8.md) | Optional server: synchronisation and security |
| [REQUEST-CANCELLATION.md](REQUEST-CANCELLATION.md), [PERFORMANCE.md](PERFORMANCE.md) | Request handling and measured performance |
| [HISTORICAL-DATA.md](HISTORICAL-DATA.md) | Saved historical datasets |
| [WEC-DATA-SCHEMA.md](WEC-DATA-SCHEMA.md), [WEC-CSV-COMPATIBILITY.md](WEC-CSV-COMPATIBILITY.md) | WEC lap structure and timing-file import |
| [PUBLIC-SITE.md](PUBLIC-SITE.md) | The public website: what it has, how F1 data is kept out, tests and deployment |
| [FASTF1-INTEGRATION.md](FASTF1-INTEGRATION.md), [OPENWEC-PROVIDER.md](OPENWEC-PROVIDER.md) | FastF1 import (synthetic only); OpenWEC (its terms; in the code, not in the default build) |
| [ACCESSIBILITY.md](ACCESSIBILITY.md), [SAFARI-ACCESSIBILITY-VERIFICATION.md](SAFARI-ACCESSIBILITY-VERIFICATION.md), [BROWSER-COMPATIBILITY.md](BROWSER-COMPATIBILITY.md), [BROWSER-VERIFICATION.md](BROWSER-VERIFICATION.md) | Accessibility and browsers, with the manual checklist |
