// The public website build (npm run build:site): no F1 data and no F1 pages (docs/PUBLIC-SITE.md).

/** True only in that build (vite.config.ts); false in every other build, in scripts and in unit tests. */
export const SITE: boolean = typeof __APEX_SITE__ !== 'undefined' && __APEX_SITE__;
export const REPO_URL = 'https://github.com/DamianoX7/apex-race-engineering';
/** Formula 1's guidelines, read on 2026-12-01 (docs/DATA-SOURCES.md). */
export const F1_GUIDELINES_URL = 'https://www.formula1.com/en/information/guidelines.4EOKE9RRqevL4niTK9kWyt';
