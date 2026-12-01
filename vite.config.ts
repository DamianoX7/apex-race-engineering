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

// Relative base and hash routing keep the build working from any static host path (e.g. GitHub Pages).
// VITE_OPENWEC=1 (environment or .env file) builds the OpenWEC integration in; otherwise __APEX_OPENWEC__ is false at build
// time and the bundler leaves the OpenWEC modules out.
export default defineConfig(({ mode }) => {
  const openwec = loadEnv(mode, process.cwd(), 'VITE_').VITE_OPENWEC === '1';
  return {
    plugins: [react(), tailwindcss(), openwec && openwecKey(mode)],
    base: './',
    define: { __APEX_OPENWEC__: JSON.stringify(openwec) },
  };
});
