import express, { type Request as ExpressRequest, type Response as ExpressResponse } from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import { handleApiRequest } from './src/shared/streamEngine';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Unified /api/* handler backed by the exact same Web-Standard streamEngine used by Cloudflare Workers
  app.all('/api/*', async (req: ExpressRequest, res: ExpressResponse) => {
    try {
      const host = req.headers.host || `127.0.0.1:${PORT}`;
      const protocol = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const fullUrl = new URL(req.originalUrl, `${protocol}://${host}`);

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
        else if (Array.isArray(v)) headers.set(k, v.join(', '));
      }

      const init: RequestInit = {
        method: req.method,
        headers,
      };
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
        if (req.body !== undefined) {
          init.body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
        }
      }

      const webReq = new Request(fullUrl.toString(), init);
      const webRes = await handleApiRequest(webReq, fullUrl);

      res.status(webRes.status);
      webRes.headers.forEach((val, key) => {
        // Avoid setting duplicate/invalid transfer-encoding on Express response
        if (key.toLowerCase() === 'transfer-encoding') return;
        res.setHeader(key, val);
      });

      if (!webRes.body) {
        return res.end();
      }
      const nodeStream = Readable.fromWeb(
        webRes.body as unknown as import('stream/web').ReadableStream
      );
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          success: false,
          message: (err as Error)?.message || 'Internal API error',
        });
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: ExpressRequest, res: ExpressResponse) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BY_MONTA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BY_MONTA server:', err);
  process.exit(1);
});
