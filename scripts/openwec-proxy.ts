// Adds the owner's OpenWEC key to the OpenWEC requests APEX makes on this computer, so the key never reaches the browser.
// Only Vite's dev server uses it (vite.config.ts), never the APEX server: behind a reverse proxy every visitor looks
// local there, and the key is for its holder's own analysis only (docs/OPENWEC-PROVIDER.md).
import type { IncomingMessage, ServerResponse } from 'node:http';

const API = 'https://api.openwec.com/api/v1/';
const THIS_COMPUTER = /^(::ffff:)?127\.|^::1$/;

/** Handles /openwec/…: only APEX's own GETs on this computer are sent on, with the key and none of the browser's headers. */
export function openwecProxy(key: string | undefined, send: typeof fetch = fetch) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const reply = (status: number, body: string | Buffer) => { res.writeHead(status, { 'Content-Type': 'application/json' }).end(body); };
    const refuse = (status: number, detail: string) => reply(status, JSON.stringify({ detail }));
    // Browsers set Sec-Fetch-Site: another website could not read an answer, but it could use up the key's limit.
    const site = req.headers['sec-fetch-site'], url = new URL(`.${req.url}`, API);
    if (!THIS_COMPUTER.test(req.socket.remoteAddress ?? '') || (site && site !== 'same-origin')) return refuse(403, 'Only APEX on this computer may use the OpenWEC key.');
    if (req.method !== 'GET' || !url.href.startsWith(API)) return refuse(404, 'Not an OpenWEC resource.');
    if (!key || !/^[\x21-\x7e]+$/.test(key)) return refuse(401, 'OPENWEC_API_KEY in .env is missing or malformed.');
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    try {
      // A redirect could carry the key to another host, so none is followed.
      const r = await send(url, { headers: { 'X-API-Key': key }, redirect: 'error', signal: gone.signal });
      reply(r.status, Buffer.from(await r.arrayBuffer()));
    } catch {
      if (!gone.signal.aborted) refuse(502, 'OpenWEC could not be reached.'); // not the error's own text: it may quote a header
    }
  };
}
