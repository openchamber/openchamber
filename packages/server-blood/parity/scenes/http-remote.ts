// Local smart-HTTP Git remote for parity scenes.
// Serves bare repositories through `git http-backend` on 127.0.0.1.
// URL /s/<fixture>/<repo>.git maps to <root>/<fixture>/<repo>.git.
// A URL path starting /p/ is used as an absolute sandbox path.
// URL /auth/... requires Basic parity:secret, or the token of the GitLab stand-in.
// /api/v4/user answers like a GitLab that knows one token. URL /closed/... refuses every login.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const port = Number(arg('--port') ?? process.env.PARITY_HTTP_PORT ?? 18765);
const root = arg('--root') ?? process.cwd();
const portFile = arg('--port-file');
const pidFile = arg('--pid-file');
const watch = arg('--watch');

const basic = (login: string) => `Basic ${Buffer.from(login).toString('base64')}`;
const LAB_TOKEN = 'glpat-parity-token-0001';
const expectedAuth = [basic('parity:secret'), basic(`oauth2:${LAB_TOKEN}`)];

const parseTarget = (urlPath: string) => {
  const decoded = decodeURIComponent(urlPath).replace(/^\/auth(?=\/)/, '');
  const fsPath = decoded.startsWith('/p/') ? decoded : path.join(root, decoded.replace(/^\/s\//, ''));
  const match = /^(.*\.git)(\/.*)?$/.exec(fsPath);
  if (!match || !match[1]) return null;
  const repository = match[1];
  const rest = match[2] ?? '';
  return {
    projectRoot: path.dirname(repository),
    pathInfo: `/${path.basename(repository)}${rest}`,
    repository,
  };
};

const readBody = (req: http.IncomingMessage) => new Promise<Buffer>((resolve, reject) => {
  const chunks: Buffer[] = [];
  req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});

const backend = async (req: http.IncomingMessage, res: http.ServerResponse) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const pathname = url.pathname;
  if (pathname.startsWith('/api/v4/')) {
    const known = req.headers.authorization === `Bearer ${LAB_TOKEN}`;
    const user = { id: 41, username: 'parity', name: 'Parity', email: 'parity@example.invalid', avatar_url: null };
    const found = pathname === '/api/v4/user' ? user : pathname === '/api/v4/version' ? { version: '17.0.0' } : null;
    res.writeHead(!known ? 401 : found ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(known && found ? found : { message: 'refused' }));
    return;
  }
  if (pathname.startsWith('/closed/') || (pathname.startsWith('/auth/') && !expectedAuth.includes(req.headers.authorization ?? ''))) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="parity"', 'Content-Type': 'text/plain' });
    res.end('Authentication required\n');
    return;
  }
  const target = parseTarget(pathname);
  if (!target) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found\n');
    return;
  }
  // Optional per-fixture delay lets a scene cancel an operation while its transfer is waiting.
  const delayFile = path.join(path.dirname(target.repository), '.http-delay');
  if (fs.existsSync(delayFile)) {
    const delay = Number.parseInt(fs.readFileSync(delayFile, 'utf8').trim(), 10);
    if (Number.isFinite(delay) && delay > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(delay, 30_000)));
  }
  const body = req.method === 'GET' || req.method === 'HEAD' ? Buffer.alloc(0) : await readBody(req);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_PROJECT_ROOT: target.projectRoot,
    GIT_HTTP_EXPORT_ALL: '1',
    PATH_INFO: target.pathInfo,
    REQUEST_METHOD: req.method ?? 'GET',
    QUERY_STRING: url.searchParams.toString(),
    CONTENT_TYPE: String(req.headers['content-type'] ?? ''),
    CONTENT_LENGTH: String(body.length),
    REMOTE_ADDR: '127.0.0.1',
    REMOTE_USER: pathname.startsWith('/auth/') ? 'parity' : '',
    HTTP_GIT_PROTOCOL: String(req.headers['git-protocol'] ?? ''),
    GIT_PROTOCOL: String(req.headers['git-protocol'] ?? ''),
  };
  const child = spawn('git', ['http-backend'], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  const chunks: Buffer[] = [];
  const errors: Buffer[] = [];
  child.stdout.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
  child.stderr.on('data', (chunk) => errors.push(Buffer.from(chunk)));
  child.stdin.end(body);
  const code = await new Promise<number | null>((resolve) => {
    child.on('close', (exit) => resolve(exit));
    child.on('error', () => resolve(-1));
  });
  if (code === -1) {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end(Buffer.concat(errors).toString('utf8') || 'git http-backend failed\n');
    return;
  }
  const output = Buffer.concat(chunks);
  let split = output.indexOf('\r\n\r\n');
  let separator = 4;
  if (split < 0) {
    split = output.indexOf('\n\n');
    separator = 2;
  }
  if (split < 0) {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end(Buffer.concat(errors).toString('utf8') || 'git http-backend failed\n');
    return;
  }
  const headerText = output.subarray(0, split).toString('latin1');
  const payload = output.subarray(split + separator);
  const headers: Record<string, string | string[]> = {};
  let status = 200;
  for (const line of headerText.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (name.toLowerCase() === 'status') {
      const parsed = Number.parseInt(value, 10);
      if (Number.isFinite(parsed)) status = parsed;
      continue;
    }
    const previous = headers[name];
    if (previous === undefined) headers[name] = value;
    else headers[name] = Array.isArray(previous) ? [...previous, value] : [previous, value];
  }
  res.writeHead(status, headers);
  res.end(payload);
};

const server = http.createServer((req, res) => {
  void backend(req, res).catch((error) => {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end(`http-remote failed: ${String(error)}\n`);
  });
});

server.listen(port, '127.0.0.1', () => {
  const address = server.address();
  const actual = typeof address === 'object' && address ? address.port : port;
  if (portFile) fs.writeFileSync(portFile, String(actual));
  if (pidFile) fs.writeFileSync(pidFile, String(process.pid));
  process.stdout.write(`http-remote listening on http://127.0.0.1:${actual}\n`);
});

if (watch) {
  setInterval(() => {
    if (!fs.existsSync(watch)) process.exit(0);
  }, 500).unref();
}
