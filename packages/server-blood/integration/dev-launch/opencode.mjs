import { createServer } from 'node:http';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const auth = `Basic ${Buffer.from(`opencode:${process.env.OPENCODE_PASSWORD}`).toString('base64')}`;
createServer(async (request, response) => {
  const reply = (status, data) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(data));
  };
  if (request.headers.authorization !== auth) return reply(401, {});
  const { pathname } = new URL(request.url, 'http://opencode');
  if (pathname === '/api/event') {
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    return response.write(': connected\n\n');
  }
  if (pathname === '/api/info') return reply(200, { version: '2.6.7' });
  if (existsSync('/tmp/home/review-root')) {
    const directory = readFileSync('/tmp/home/review-root', 'utf8');
    const original = 'ses_source';
    const reviewer = 'ses_review';
    const location = { directory };
    for (const id of [original, reviewer]) {
      if (pathname === `/api/session/${id}`) {
        const openchamber = id === original ? { reviewSessionID: reviewer } : { kind: 'review', originalSessionID: original };
        return reply(200, { location, data: { id, location, time: {}, metadata: { openchamber } } });
      }
      if (pathname === `/api/session/${id}/message`) return reply(200, { location, data: [], cursor: {} });
      if (request.method === 'POST' && [`/api/session/${id}/synthetic`, `/api/session/${id}/prompt`].includes(pathname)) {
        let body = '';
        for await (const chunk of request) body += chunk;
        const value = JSON.parse(body);
        appendFileSync('/tmp/home/review-posts', JSON.stringify({ pathname, value }) + '\n');
        return reply(pathname.endsWith('/prompt') ? 503 : 200, { data: { id: value.id } });
      }
    }
  }
  if (pathname === '/api/session/active') return reply(200, { data: {} });
  if (['/api/session', '/api/credential', '/api/model', '/api/plugin'].includes(pathname)) return reply(200, { data: [] });
  return reply(404, {});
}).listen(0, '127.0.0.1', function listening() {
  console.log(`opencode server listening on http://127.0.0.1:${this.address().port}`);
});
process.on('SIGTERM', () => process.exit(0));
