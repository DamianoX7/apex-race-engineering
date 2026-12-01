import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { openwecProxy } from './scripts/openwec-proxy.ts';

// The dev server only (never a build or `vite preview`): APEX's OpenWEC requests go through it, with OPENWEC_API_KEY from
// .env. The key stays in this process; only VITE_ variables reach the browser code.
const openwecKey = (mode: string): Plugin => ({
  name: 'apex-openwec-key',
  configureServer(server) { server.middlewares.use('/openwec', openwecProxy(loadEnv(mode, process.cwd(), 'OPENWEC_').OPENWEC_API_KEY)); },
});

// The public website (VITE_SITE=1, npm run build:site): no F1 data or F1 pages, never OpenWEC, and a policy with which the
// browser lets the page connect to its own address only (docs/PUBLIC-SITE.md).
const SITE_POLICY = "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
const sitePage: Plugin = {
  name: 'apex-site-page',
  apply: 'build',
  transformIndexHtml: html => ({
    html: html.replace('for Formula 1 and the FIA World Endurance Championship', 'for the FIA World Endurance Championship, without F1 data'),
    tags: [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: SITE_POLICY }, injectTo: 'head-prepend' }],
  }),
};

// Relative base and hash routing keep the build working from any static host path (e.g. GitHub Pages).
// VITE_OPENWEC=1 (environment or .env file) builds the OpenWEC integration in; otherwise __APEX_OPENWEC__ is false at build
// time and the bundler leaves the OpenWEC modules out.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_'), site = env.VITE_SITE === '1', openwec = !site && env.VITE_OPENWEC === '1';
  return {
    plugins: [react(), tailwindcss(), openwec && openwecKey(mode), site && sitePage],
    base: './',
    define: { __APEX_OPENWEC__: JSON.stringify(openwec), __APEX_SITE__: JSON.stringify(site) },
  };
});
