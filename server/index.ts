// Entry point of the optional APEX cloud server. Configuration comes from environment variables only; no secret is
// stored in the repository (see docs/CLOUD-SECURITY.md). TLS is expected to be terminated by a reverse proxy.
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createApp } from './app.ts';
import { openDb } from './db.ts';

const env = process.env;
const dbPath = env.APEX_DB ?? 'server/data/apex-cloud.db';
if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
const origins = (env.APEX_ALLOWED_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173').split(',').map(s => s.trim()).filter(Boolean);
const num = (v: string | undefined, d: number) => (v && Number.isFinite(+v) && +v > 0 ? +v : d);

const major = Number(process.versions.node.split('.')[0]);
if (major < 26) console.warn(`APEX cloud server is tested on Node 26; this is Node ${process.versions.node}.`);
const handle = createApp({
  db: openDb(dbPath), origins, staticDir: env.APEX_STATIC_DIR || undefined,
  requireHttps: env.APEX_REQUIRE_HTTPS === '1', trustProxy: env.APEX_TRUST_PROXY === '1',
  userQuota: num(env.APEX_USER_QUOTA_BYTES, 500 * 1024 * 1024),
  log: line => console.log(`${new Date().toISOString()} ${line}`),
});
const port = num(env.PORT, 8787), host = env.HOST ?? '127.0.0.1';
createServer(handle).listen(port, host, () => console.log(`APEX cloud server listening on http://${host}:${port}; allowed origins: ${origins.join(', ')}${env.APEX_STATIC_DIR ? `; serving the app from ${env.APEX_STATIC_DIR}` : ''}`));
