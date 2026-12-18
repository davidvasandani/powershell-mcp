import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createListener } from '../src/http.js';

test('Streamable HTTP is opt-in, authenticated, and supports stateless discovery', async t => {
  assert.throws(() => createListener(undefined));
  assert.throws(() => createListener('bad'));
  const token = randomBytes(32).toString('base64url');
  const listener = createListener(createHash('sha256').update(token).digest('hex'));
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  t.after(() => listener.close());
  const url = new URL('http://127.0.0.1:' + listener.address().port + '/mcp');
  const auth = 'Bearer ' + token;
  function status(headers = {}, method = 'GET', path = '/mcp', body = '') {
    return new Promise((resolve, reject) => {
      const req = http.request(url, { method, path, headers: { host: '127.0.0.1:8001', ...headers } }, res => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end(body);
    });
  }
  assert.equal(await status(), 401);
  assert.equal(await status({ authorization: auth + 'x' }), 401);
  assert.equal(await status({ authorization: [auth, auth] }), 401);
  assert.equal(await status({ authorization: auth, origin: 'https://untrusted.invalid' }), 403);
  assert.equal(await status({ authorization: auth, host: 'untrusted.invalid' }), 403);
  assert.equal(await status({ authorization: auth }), 405);
  assert.equal(await status({ authorization: auth }, 'POST', '/mcp/'), 404);
  assert.equal(await status({ authorization: auth }, 'POST'), 415);
  const headers = { authorization: auth, 'content-type': 'application/json' };
  assert.equal(await status(headers, 'POST', '/mcp', '{'), 400);
  assert.equal(await status(headers, 'POST', '/mcp', 'a'.repeat(1048577)), 413);

  // Simulate the proxy's Host rewrite without binding the production port.
  const proxy = http.createServer((req, res) => {
    const upstream = http.request(url, { method: req.method, headers: { ...req.headers, host: '127.0.0.1:8001' } }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    req.pipe(upstream);
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  t.after(() => proxy.close());
  const client = new Client({ name: 'test', version: '1' });
  const upstream = new URL('http://127.0.0.1:' + proxy.address().port + '/mcp');
  try {
    await client.connect(new StreamableHTTPClientTransport(upstream, {
      requestInit: { headers: { authorization: auth } }
    }));
    assert.equal(client.getServerVersion().name, 'powershell-mcp-server');
    assert.ok((await client.listTools()).tools.some(tool => tool.name === 'execute-powershell'));
  } finally { await client.close(); }
});

test('request cancellation applies only to the associated shell', async () => {
  const { withRequest, createShell } = await import('../src/request.js');
  const controller = new AbortController();
  controller.abort();
  assert.throws(() => withRequest(controller.signal, createShell), { name: 'AbortError' });
});

test('aborting a live request releases its PowerShell session', { timeout: 10000 }, async () => {
  const { withRequest, createShell } = await import('../src/request.js');
  const controller = new AbortController();
  const shell = withRequest(controller.signal, createShell);
  try {
    const result = await shell.invoke('Write-Output ready');
    assert.match(result.raw, /ready/);
    const pending = shell.invoke('Start-Sleep -Seconds 25').catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 100));
    controller.abort();
    await Promise.allSettled([pending, shell.exitPromise]);
    assert.equal(shell.isExited, true);
  } finally {
    await shell.dispose().catch(() => {});
  }
});

test('invalid TLS input never falls back to an HTTP listener', () => {
  assert.throws(() => createListener('a'.repeat(64), { pfx: Buffer.from('invalid') }));
});
