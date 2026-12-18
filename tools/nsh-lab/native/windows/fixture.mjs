import http from 'node:http';

const server = http.createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  console.log(`${request.method} ${path}`);
  if (path.endsWith('/event')) {
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    response.write(`data: ${JSON.stringify({ type: 'server.connected', properties: {} })}\n\n`);
    const heartbeat = setInterval(() => response.write(': heartbeat\n\n'), 2500);
    response.once('close', () => clearInterval(heartbeat));
    return;
  }
  if (request.method !== 'GET') {
    response.writeHead(405).end();
    return;
  }
  if (path === '/windows-proof') {
    response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Windows proof page</title><h1>Windows WebView2 proof page</h1>');
    return;
  }
  const list = /\/(?:session|sessions|agent|providers|project|projects|permission|question)$/.test(path);
  const payload = path === '/health' ? { ok: true, healthy: true } : list ? [] : {};
  response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(payload));
});
server.listen(57129, '127.0.0.1', () => console.log('Listening on 127.0.0.1:57129'));
