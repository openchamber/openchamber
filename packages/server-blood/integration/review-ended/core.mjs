import { createServer } from 'node:http';
import { appendFileSync, writeFileSync } from 'node:fs';

const auth = `Basic ${Buffer.from(`opencode:${process.env.OPENCODE_PASSWORD}`).toString('base64')}`;
const location = { directory: '/tmp/opencode/project' };
const feeds = new Set();
const pages = new Map();
function complete(sessionID, id) {
  const event = { type: 'session.execution.succeeded', id, location, created: Date.now(), data: { sessionID } };
  for (const delay of [100, 200, 1250]) setTimeout(() => {
    for (const feed of feeds) feed.write(`data: ${JSON.stringify(event)}\n\n`);
    writeFileSync(`/tmp/home/${id}-${delay}`, String(feeds.size));
  }, delay);
}
process.on('SIGUSR2', () => complete('ses_independent', 'evt_independent'));
writeFileSync('/tmp/home/core-pid', String(process.pid));
createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const reply = (data, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
  if (req.headers.authorization !== auth) return reply({}, 401);
  if (pathname === '/api/event') {
    feeds.add(res);
    res.on('close', () => feeds.delete(res));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    return res.write(': connected\n\n');
  }
  if (pathname === '/api/info') return reply({ version: '2.6.7' });
  if (pathname === '/api/session/active') return reply({ data: {} });
  if (['/api/session/ses_independent', '/api/session/ses_parallel'].includes(pathname)) {
    return reply({ location, data: { id: pathname.split('/').at(-1), location, time: {} } });
  }
  if (['/api/session', '/api/credential', '/api/model', '/api/plugin'].includes(pathname)) return reply({ data: [] });
  const match = /^\/api\/session\/(ses_(source|review)_(on|off|native|focused|disputed|failed))(?:\/(message|synthetic|prompt))?$/.exec(pathname);
  if (!match) return reply({}, 404);
  const [, id, role, mode, action] = match;
  const openchamber = role === 'source' ? { reviewSessionID: `ses_review_${mode}` }
    : { kind: 'review', originalSessionID: `ses_source_${mode}` };
  if (!action) return reply({ location, data: { id, title: id, location, time: {}, metadata: { openchamber } } });
  if (action === 'message') return reply({ location, data: pages.get(id) ?? [], cursor: {} });
  let body = '';
  for await (const chunk of req) body += chunk;
  const message = JSON.parse(body);
  if (action === 'prompt') {
    const step = role === 'source' ? 'fix' : pages.has(id) || !['on', 'off'].includes(mode) ? 'verify' : 'finding';
    const verdict = mode === 'disputed' ? 'disputed' : 'no_remaining_findings';
    const text = { finding: 'One finding', fix: 'Fixed', verify: `FINAL_REVIEW_STATUS: ${verdict}` }[step];
    appendFileSync(`/tmp/home/${mode}-steps`, `${step}:${id}\n`);
    const time = { created: Date.now() };
    pages.set(id, [
      { type: 'idle', id: `idle_${mode}_${step}`, outcome: mode === 'failed' ? 'failed' : 'succeeded', time },
      { type: 'assistant', time, content: [{ type: 'text', text }], error: mode === 'failed' ? { message: 'Fixture failure' } : undefined },
      { type: 'user', id: message.id, time },
      ...(pages.get(id) ?? []),
    ]);
    complete(id, `evt_${mode}_${step}`);
    if (mode === 'on' && step === 'finding') complete('ses_parallel', 'evt_parallel');
  }
  reply({ data: { id: message.id } });
}).listen(0, '127.0.0.1', function () {
  console.log(`opencode server listening on http://127.0.0.1:${this.address().port}`);
});
