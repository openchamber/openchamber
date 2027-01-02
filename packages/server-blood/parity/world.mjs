// The stand-in for everything outside this machine: usage providers, Apple, Google, web push.
// One address per server under test, so a request in its log always names who sent it.
//   node world.mjs <key.pem> <cert.pem> <control port file> <address ...>
// HTTPS with HTTP/1.1 and HTTP/2, because Apple speaks only HTTP/2. The names come from the
// hosts file the stand gives each server. Control: GET /<n> takes the log, PUT /<n> sets the answers.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer as createHttp } from 'node:http';
import { createSecureServer } from 'node:http2';
import { connect } from 'node:net';

const [keyPath, certPath, portFile, ...addresses] = process.argv.slice(2);
// Headers a client library adds by itself. They say nothing about the server.
const quiet = new Set(['host', 'connection', 'content-length', 'accept-encoding', 'accept-language', 'sec-fetch-mode', 'transfer-encoding', 'keep-alive', 'te']);
const worlds = addresses.map((address) => ({ address, log: [], answers: {} }));
// Ports of connections that came through the stand-in proxy.
const tunnels = new Set();

const serve = (world) => async (req, res) => {
  const chunks = [];
  try { for await (const chunk of req) chunks.push(chunk); } catch { return; }
  const body = Buffer.concat(chunks);
  const host = String(req.headers[':authority'] ?? req.headers.host ?? '').replace(/:443$/, '');
  const url = `https://${host}${req.url}`;
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([name]) => !name.startsWith(':') && !quiet.has(name)).sort(([a], [b]) => (a < b ? -1 : 1)));
  const text = body.toString('utf8');
  // npm looks for a newer npm by itself when the old server runs `npm ls`, only on a machine that has npm.
  const own = req.url === '/npm' && host === 'registry.npmjs.org' && headers['npm-command'] === 'ls';
  if (!own) world.log.push({ method: req.method, url, headers, body: text.includes('\ufffd') ? `base64:${body.toString('base64')}` : text, http: req.httpVersionMajor,
    ...(tunnels.has(`${world.address}:${(req.stream?.session?.socket ?? req.socket).remotePort}`) ? { proxy: true } : {}) });
  // The exact address first, then the one without its query. A list answers one request after another.
  const key = [`${req.method} ${url}`, `${req.method} ${url.split('?')[0]}?*`, `${req.method} https://${host}/*`].find((name) => Object.hasOwn(world.answers, name));
  let answer = key === undefined ? undefined : world.answers[key];
  if (Array.isArray(answer)) answer = answer.length > 1 ? answer.shift() : answer[0];
  // One address that answers by what was asked, like GraphQL: the first case whose text is in the body.
  if (answer?.cases) answer = answer.cases.find((item) => text.includes(item.has));
  if (answer === undefined) answer = { status: 404, text: 'The stand-in knows nothing here' };
  if (answer.wait) await new Promise((done) => setTimeout(done, answer.wait));
  if (answer.drop) { (req.stream ?? req.socket).destroy(); return; }
  const out = { ...(answer.json !== undefined ? { 'content-type': 'application/json' } : {}), ...answer.headers };
  const payload = answer.base64 !== undefined ? Buffer.from(answer.base64, 'base64') : answer.json !== undefined ? JSON.stringify(answer.json) : answer.text ?? '';
  try {
    res.writeHead(answer.status ?? 200, out);
    // Breaks off after the first part, which has time to arrive.
    if (answer.part) { res.write(payload); setTimeout(() => (req.stream ?? req.socket).destroy(), 300); return; }
    // Its first half, and the rest this much later.
    if (answer.slow) { const half = Buffer.from(payload); res.write(half.subarray(0, half.length >> 1)); setTimeout(() => res.end(half.subarray(half.length >> 1)), answer.slow); return; }
    res.end(payload);
  } catch { /* the caller left */ }
};
const tls = { key: readFileSync(keyPath), cert: readFileSync(certPath), allowHTTP1: true };
await Promise.all(addresses.map((address, i) => new Promise((done, fail) => createSecureServer(tls, serve(worlds[i])).on('error', fail).listen(443, address, done))));
// http://proxy.example.com:3128 opens tunnels to the stand-in itself, whatever name is asked.
await Promise.all(addresses.map((address, i) => new Promise((done, fail) => createHttp((_req, res) => { res.statusCode = 405; res.end(); }).on('connect', (_req, socket, head) => {
  const line = connect({ port: 443, host: address, localAddress: address }, () => {
    tunnels.add(`${address}:${line.localPort}`);
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    line.write(head);
    line.pipe(socket).pipe(line);
  });
  for (const end of [line, socket]) end.on('error', () => { line.destroy(); socket.destroy(); });
}).on('error', fail).listen(3128, address, done))));
const control = createHttp(async (req, res) => {
  // Another server on this machine looks for dev servers and asks GET / of every port. That takes no log.
  const world = /^\/\d+$/.test(req.url) ? worlds[Number(req.url.slice(1))] : undefined;
  if (!world) { res.statusCode = 404; res.end(); return; }
  if (req.method === 'PUT') {
    let text = '';
    for await (const chunk of req) text += chunk;
    world.answers = JSON.parse(text);
    world.log.length = 0;
    res.end('{}');
    return;
  }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(world.log.splice(0)));
});
control.listen(0, '127.0.0.1', () => writeFileSync(portFile, String(control.address().port)));
