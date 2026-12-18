import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { withRequest } from './request.js';
import { createServer } from './mcp.js';

// Only accept the loopback proxy's Host. Browser clients are intentionally unsupported.
export function createListener(tokenHash, tls) {
  if (!/^[a-f0-9]{64}$/.test(tokenHash)) throw new Error('Missing or invalid SHA-256 credential digest');
  const expected = Buffer.from(tokenHash, 'hex');
  const listen = tls ? createHttpsServer : createHttpServer;
  const listener = listen({ ...tls, requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    const deny = (status, headers = {}) => res.writeHead(status, headers).end();
    res.setHeader('Cache-Control', 'no-store');
    if (req.url !== '/mcp') return deny(404);
    if (req.headersDistinct.host?.length !== 1 || req.headers.host !== '127.0.0.1:8001' ||
        req.headers.origin !== undefined) return deny(403);

    const auth = /^Bearer ([A-Za-z0-9_-]{43,128})$/i.exec(req.headers.authorization ?? '');
    if (req.headersDistinct.authorization?.length !== 1 || !auth ||
        !timingSafeEqual(createHash('sha256').update(auth[1]).digest(), expected)) {
      return deny(401, { 'WWW-Authenticate': 'Bearer' });
    }
    if (req.method !== 'POST') return deny(405, { Allow: 'POST' });
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return deny(415);
    }

    // Bound chunked requests too. Never log request bodies, credentials or tool output.
    let body;
    try {
      let length = 0;
      const chunks = [];
      for await (const chunk of req) {
        length += chunk.length;
        if (length > 1024 * 1024) return deny(413);
        chunks.push(chunk);
      }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return deny(400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return deny(400);

    const server = createServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const lifetime = new AbortController();
    const deadline = setTimeout(() => {
      lifetime.abort();
      if (!res.headersSent) deny(504);
      else res.destroy();
    }, 60000);
    res.once('close', () => {
      clearTimeout(deadline);
      lifetime.abort();
      void server.close().catch(() => {});
    });
    if (res.destroyed) {
      clearTimeout(deadline);
      return;
    }
    try {
      await server.connect(transport);
      await withRequest(lifetime.signal, () => transport.handleRequest(req, res, body));
    } catch {
      if (!res.headersSent) deny(500);
      else res.destroy();
    }
  });
  listener.maxConnections = 32;
  return listener;
}
