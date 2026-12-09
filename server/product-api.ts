// Vite plugin: forwards GET /api/product?... to the RAE product API, adding the
// acc-ref and token headers from .env. The credentials stay on the server side:
// they are never sent to the browser or written into the built files.
//
// Runs under `npm run dev` and `npm run preview`. When the tool moves into the
// internal tool base, that app's backend takes over this job.

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, PreviewServer, ViteDevServer } from 'vite';

const DEFAULT_URL = 'https://rae.tools/api/product-resource/product';
export const API_PATH = '/api/product';

/** Error body in the API's own shape, so the browser handles both the same way. */
function sendError(res: ServerResponse, status: number, message: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ error: [{ errorCode: 'PROXY', error: message }] }));
}

export function productApi(env: Record<string, string | undefined>): Plugin {
  const upstream = env.RAE_API_URL || DEFAULT_URL;
  const accRef = env.RAE_ACC_REF;
  const token = env.RAE_API_TOKEN;

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'GET') return sendError(res, 405, 'Only GET is supported');
    if (!accRef || !token) {
      return sendError(res, 500, 'RAE_ACC_REF and RAE_API_TOKEN are not set. Add them to .env and restart the server.');
    }
    // Mounted at API_PATH, so req.url is just "?query" (or "/?query").
    const url = req.url ?? '';
    const query = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
    try {
      const r = await fetch(`${upstream}?${query}`, {
        headers: { 'acc-ref': accRef, token, Accept: 'application/json' },
        signal: AbortSignal.timeout(120_000),
      });
      res.statusCode = r.status;
      res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      const err = e as Error & { cause?: { code?: string } };
      const reason = err.name === 'TimeoutError' ? 'timed out after 2 minutes' : err.cause?.code || err.message;
      sendError(res, 502, `Could not reach the product API (${reason})`);
    }
  }

  // Returns nothing: Vite treats a returned function as a hook to run later.
  const mount = (server: ViteDevServer | PreviewServer): void => {
    server.middlewares.use(API_PATH, (req, res) => void handle(req, res));
  };
  return { name: 'rae-product-api', configureServer: mount, configurePreviewServer: mount };
}
