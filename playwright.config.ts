// Browser tests. The default projects block the public APIs (OpenF1, Jolpica, MultiViewer, fonts): they test the
// application itself and its behaviour when sources are unavailable, without rate-limit noise. The live projects
// (live.spec.ts) use the real sources and are run on their own with one worker.
import { defineConfig, devices } from '@playwright/test';

// Builds made with VITE_OPENWEC=1 (npm run e2e:openwec): served from dist-openwec on their own port and tested with
// synthetic OpenWEC answers only. Off unless that script sets APEX_E2E_OPENWEC.
const openwecBuild = process.env.APEX_E2E_OPENWEC === '1';
// The public website (npm run e2e:site): served from dist-site under the path GitHub Pages uses. Off unless APEX_E2E_SITE is set.
// APEX_SITE_URL tests the deployed website at that address instead, without local servers (site.yml, after deploying).
const remoteSite = process.env.APEX_SITE_URL;
const siteBuild = process.env.APEX_E2E_SITE === '1' || !!remoteSite, siteUrl = remoteSite ?? 'http://127.0.0.1:4176/apex-race-engineering/';
const browsers = [['chromium', devices['Desktop Chrome']], ['firefox', devices['Desktop Firefox']], ['webkit', devices['Desktop Safari']]] as const;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 3,
  reporter: [['list'], ['json', { outputFile: 'e2e-results/results.json' }]],
  use: { baseURL: 'http://127.0.0.1:4173/', acceptDownloads: true },
  webServer: remoteSite ? [] : [
    { command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173/', reuseExistingServer: true },
    // Optional cloud server for cloud.spec.ts: in-memory database, so every run starts empty.
    { command: 'node server/index.ts', url: 'http://127.0.0.1:8788/api/health', reuseExistingServer: false, env: { PORT: '8788', APEX_DB: ':memory:', APEX_ALLOWED_ORIGINS: 'http://127.0.0.1:4173' } },
    // The same server serving the built app from its own origin (cookie sessions, strict CSP).
    { command: 'node server/index.ts', url: 'http://127.0.0.1:8789/api/health', reuseExistingServer: false, env: { PORT: '8789', APEX_DB: ':memory:', APEX_STATIC_DIR: 'dist', APEX_ALLOWED_ORIGINS: '' } },
    ...(openwecBuild ? [{ command: 'npx vite preview --outDir dist-openwec --host 127.0.0.1 --port 4175 --strictPort', url: 'http://127.0.0.1:4175/', reuseExistingServer: false }] : []),
    ...(siteBuild ? [{ command: 'npx vite preview --outDir dist-site --base /apex-race-engineering/ --host 127.0.0.1 --port 4176 --strictPort', url: siteUrl, reuseExistingServer: false }] : []),
  ],
  projects: [
    ...browsers.map(([name, device]) => ({ name, use: { ...device }, testIgnore: /live\.spec\.ts|openwec-enabled\.spec\.ts|site\.spec\.ts/ })),
    // Real APIs: a failure can't be replayed later, so its trace (requests, status codes, page) is kept.
    ...browsers.map(([name, device]) => ({ name: `live-${name}`, use: { ...device, trace: 'retain-on-failure' as const }, testMatch: /live\.spec\.ts/ })),
    ...(openwecBuild ? browsers.map(([name, device]) => ({ name: `openwec-${name}`, use: { ...device, baseURL: 'http://127.0.0.1:4175/' }, testMatch: /openwec-enabled\.spec\.ts/ })) : []),
    ...(siteBuild ? browsers.map(([name, device]) => ({ name: `site-${name}`, use: { ...device, baseURL: siteUrl }, testMatch: /site\.spec\.ts/ })) : []),
  ],
});
