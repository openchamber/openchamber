// The local stand-in for everything outside: the world.mjs answers of a stand (OAuth, an API,
// zip downloads) and a Git smart-HTTP server whose HTTPS address is rewritten by the scene's gitconfig.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export type Answer = { status?: number; text?: string; json?: unknown; base64?: string; headers?: Record<string, string>; wait?: number; drop?: boolean } | Answer[];
export type Answers = Record<string, Answer>;

export const defaultWorldAnswers = (zip64: string): Answers => ({
  'GET https://github.com/oauth/authorize?*': { status: 200, text: '<html>authorize</html>', headers: { 'content-type': 'text/html' } },
  'POST https://github.com/oauth/token': [
    { status: 200, json: { access_token: 'access-one', refresh_token: 'refresh-one', token_type: 'bearer', expires_in: 3600 } },
    { status: 200, json: { access_token: 'access-two', refresh_token: 'refresh-two', token_type: 'bearer', expires_in: 3600 } },
  ],
  'POST https://github.com/oauth/deny': { status: 400, json: { error: 'access_denied', error_description: 'The user refused' } },
  'POST https://github.com/oauth/refresh': [
    { status: 200, json: { access_token: 'access-refreshed', refresh_token: 'refresh-next', token_type: 'bearer', expires_in: 3600 } },
    { status: 400, json: { error: 'invalid_grant' } },
  ],
  'GET https://api.github.com/user': { status: 200, json: { login: 'octo' } },
  'GET https://api.github.com/ext/echo?*': [
    { status: 200, json: { ok: 'echo' } },
    { status: 200, json: { ok: 'second' } },
  ],
  'GET https://api.github.com/ext/echo': { status: 200, json: { ok: 'echo-no-query' } },
  'POST https://api.github.com/ext/echo?*': { status: 200, json: { ok: 'posted' } },
  'PUT https://api.github.com/ext/echo?*': { status: 200, json: { ok: 'put' } },
  'PATCH https://api.github.com/ext/echo?*': { status: 200, json: { ok: 'patched' } },
  'DELETE https://api.github.com/ext/echo?*': { status: 200, json: { ok: 'deleted' } },
  'GET https://api.github.com/ext/refresh?*': [
    { status: 401, json: { error: 'expired' } },
    { status: 200, json: { ok: 'refreshed' } },
  ],
  'GET https://api.github.com/ext/fail?*': { status: 500, json: { error: 'broken' } },
  'GET https://api.github.com/ext/big?*': { status: 200, base64: Buffer.alloc(8_000_001, 0x61).toString('base64') },
  'GET https://api.github.com/ext/redirect?*': { status: 302, headers: { location: 'https://api.github.com/ext/echo' } },
  'GET https://github.com/acme/guest/archive/main.zip': { status: 200, base64: zip64, headers: { 'content-type': 'application/zip' } },
  'GET https://github.com/acme/guest/archive/moved.zip': { status: 302, headers: { location: '/acme/guest/archive/main.zip' } },
  'GET https://github.com/acme/guest/archive/broken.zip': { status: 200, base64: Buffer.from('not a zip').toString('base64'), headers: { 'content-type': 'application/zip' } },
  'GET https://github.com/acme/guest/archive/slow.zip': { status: 200, base64: zip64, wait: 200, headers: { 'content-type': 'application/zip' } },
  'GET https://github.com/*': { status: 404, text: 'not found' },
});

export const putWorld = async (control: string, answers: Answers) => {
  const response = await fetch(control, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(answers) });
  if (!response.ok) throw new Error(`world refused answers: ${response.status}`);
};
export const takeWorldLog = async (control: string) => (await fetch(control)).json() as Promise<Array<{ method: string; url: string; headers: Record<string, string>; body: string; http: number }>>;

export type RepoFiles = Record<string, string>;

// A real sshd of this machine with a key made for this run. It only gives the repositories of the scene.
async function startSsh(root: string, serve: string) {
  const dir = path.join(root, 'ssh');
  mkdirSync(dir, { mode: 0o700 });
  for (const name of ['host', 'person']) spawnSync('/usr/bin/ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'parity', '-f', path.join(dir, name)]);
  const give = path.join(dir, 'give.sh');
  writeFileSync(give, `#!/bin/bash\n[[ $SSH_ORIGINAL_COMMAND =~ ^git-upload-pack\\ \\'?/?([A-Za-z0-9._-]+\\.git)\\'?$ ]] || { echo 'not served' >&2; exit 1; }\nexec git -c safe.directory='*' upload-pack "${serve}/\${BASH_REMATCH[1]}"\n`, { mode: 0o700 });
  const port = await new Promise<number>((done) => { const probe = net.createServer().listen(0, '127.0.0.1', () => { const at = probe.address(); probe.close(() => done(typeof at === 'object' && at ? at.port : 0)); }); });
  const config = path.join(dir, 'sshd_config');
  writeFileSync(config, `Port ${port}\nListenAddress 127.0.0.1\nHostKey ${dir}/host\nAuthorizedKeysFile ${dir}/person.pub\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nUsePAM no\nStrictModes no\nPidFile none\nForceCommand ${give}\n`);
  // A stand with a network of its own runs as root there, and sshd of root wants a system set up for it.
  const person = process.getuid?.() === 0 ? readFileSync('/proc/self/uid_map', 'utf8').trim().split(/\s+/)[1] ?? '0' : String(process.getuid?.());
  const user = spawnSync('id', ['-un', person]).stdout.toString().trim();
  const command = ['/usr/sbin/sshd', '-D', '-e', '-f', config];
  if (process.getuid?.() === 0) command.unshift('unshare', '-U', `--map-user=${person}`);
  const child = spawn(command[0] as string, command.slice(1), { stdio: ['ignore', 'ignore', process.env.PARITY_DEBUG ? 'inherit' : 'ignore'] });
  return { port, user, key: readFileSync(path.join(dir, 'person'), 'utf8'), stop() { child.kill(); } };
}

export function startGitWorld() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ext-git-'));
  const serve = path.join(root, 'serve');
  const work = path.join(root, 'work');
  mkdirSync(serve, { recursive: true });
  mkdirSync(work, { recursive: true });
  const git = (args: string[], cwd: string, more: NodeJS.ProcessEnv = {}) => {
    const result = spawnSync('/usr/bin/git', args, { cwd, env: {
      ...process.env, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
      GIT_AUTHOR_NAME: 'Parity', GIT_AUTHOR_EMAIL: 'parity@example.invalid', GIT_COMMITTER_NAME: 'Parity', GIT_COMMITTER_EMAIL: 'parity@example.invalid',
      GIT_AUTHOR_DATE: '2026-01-02T03:04:05Z', GIT_COMMITTER_DATE: '2026-01-02T03:04:05Z', ...more,
    }, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr || result.stdout}`);
    return result.stdout.trim();
  };
  const commit = (name: string, files: RepoFiles) => {
    const tree = path.join(work, name);
    const bare = path.join(serve, `${name}.git`);
    if (!existsSync(path.join(tree, '.git'))) {
      mkdirSync(tree, { recursive: true });
      git(['init', '--quiet', '--template=', '--initial-branch=main'], tree);
    }
    for (const entry of readdirSync(tree)) if (entry !== '.git') rmSync(path.join(tree, entry), { recursive: true, force: true });
    for (const [relative, text] of Object.entries(files)) {
      const full = path.join(tree, relative);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
    git(['add', '-A'], tree);
    git(['commit', '--quiet', '--allow-empty', '-m', 'version'], tree);
    if (!existsSync(bare)) mkdirSync(bare, { recursive: true });
    if (!existsSync(path.join(bare, 'HEAD'))) git(['init', '--quiet', '--bare', '--template=', '--initial-branch=main', bare], root);
    git(['push', '--quiet', '--force', bare, 'HEAD:refs/heads/main'], tree);
  };
  const reset = () => {
    rmSync(serve, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
    mkdirSync(serve, { recursive: true });
    mkdirSync(work, { recursive: true });
  };
  const parseTarget = (urlPath: string) => {
    const decoded = decodeURIComponent(urlPath);
    const match = /^\/([A-Za-z0-9._-]+\.git)(\/.*)?$/.exec(decoded);
    if (!match) return null;
    return { pathInfo: `/${match[1]}${match[2] ?? ''}` };
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const target = parseTarget(url.pathname);
    if (!target) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found\n'); return; }
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const env: NodeJS.ProcessEnv = {
        PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: root, GIT_PROJECT_ROOT: serve, GIT_HTTP_EXPORT_ALL: '1',
        PATH_INFO: target.pathInfo, REQUEST_METHOD: req.method ?? 'GET', QUERY_STRING: url.searchParams.toString(),
        CONTENT_TYPE: String(req.headers['content-type'] ?? ''), CONTENT_LENGTH: String(body.length), REMOTE_ADDR: '127.0.0.1', REMOTE_USER: '',
        HTTP_GIT_PROTOCOL: String(req.headers['git-protocol'] ?? ''), GIT_PROTOCOL: String(req.headers['git-protocol'] ?? ''),
      };
      const child = spawn('/usr/bin/git', ['http-backend'], { env, stdio: ['pipe', 'pipe', 'pipe'] });
      const out: Buffer[] = [];
      child.stdout.on('data', (chunk) => out.push(Buffer.from(chunk)));
      child.stderr.resume();
      child.on('error', () => { res.writeHead(500); res.end('git http-backend failed\n'); });
      child.stdin.end(body);
      child.on('close', () => {
        const output = Buffer.concat(out);
        let split = output.indexOf('\r\n\r\n');
        let separator = 4;
        if (split < 0) { split = output.indexOf('\n\n'); separator = 2; }
        if (split < 0) { res.writeHead(500); res.end('bad backend answer\n'); return; }
        const headers: Record<string, string | string[]> = {};
        let status = 200;
        for (const line of output.subarray(0, split).toString('latin1').split(/\r?\n/)) {
          const colon = line.indexOf(':');
          if (colon <= 0) continue;
          const name = line.slice(0, colon).trim();
          const value = line.slice(colon + 1).trim();
          if (name.toLowerCase() === 'status') { status = Number.parseInt(value, 10) || 200; continue; }
          const previous = headers[name];
          headers[name] = previous === undefined ? value : Array.isArray(previous) ? [...previous, value] : [previous, value];
        }
        res.writeHead(status, headers);
        res.end(output.subarray(split + separator));
      });
    });
  });
  return {
    root,
    async listen() {
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      const ssh = await startSsh(root, serve);
      return {
        port,
        ssh,
        url: `http://127.0.0.1:${port}/`,
        commit,
        reset,
        stop() { ssh.stop(); server.close(); server.closeAllConnections?.(); rmSync(root, { recursive: true, force: true }); },
      };
    },
  };
}

export const gitConfigFor = (port: number) => `[url "http://127.0.0.1:${port}/"]\n\tinsteadOf = https://ghe.example.com/\n`;
