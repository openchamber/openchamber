import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git', `${name}.js`)));
const { createGitRepositoryCredentialRuntime: create } = await load('repository-credential-runtime');
const { createHttpsCredentialReference } = await load('credential-resolver');
const home = await fs.mkdtemp(join(tmpdir(), "git-repo-'"));
const server = createServer();
try {
  const instance = 'https://example.invalid';
  const endpoint = { displayUrl: `${instance}/project.git`, fingerprint: 'one' };
  const remote = { name: 'origin', fetch: endpoint, push: endpoint };
  const credentialId = createHttpsCredentialReference({
    provider: 'gitlab', instance, credentialId: 'fixture', credentialRevision: 3, providerUserId: `${instance}#3`,
  });
  const grant = { ...remote, credentialId, mode: 'managed', readiness: 'ready' };
  const binding = { remotes: [grant] };
  const trace = [];
  const runtime = create({
    dataDir: home, fsPromises: fs, getActivePort: () => server.address()?.port,
    readBinding: async cwd => { assert.equal(cwd, home); return { binding, repository: { remotes: [remote] } }; },
    credentialResolver: { async resolve(input) {
      assert.equal(input.credentialId, credentialId);
      trace.push(input.endpoint);
      return { transport: 'https', username: 'test', password: 'synthetic' };
    } },
  });
  await assert.rejects(runtime.publish(), /port is unavailable/);
  runtime.registerRoutes({ post(path, handler) {
    server.on('request', async (req, res) => {
      assert.equal(req.url, path);
      res.set = res.setHeader;
      res.status = code => { res.statusCode = code; return res; };
      res.json = value => { trace.push(value.mode); res.end(JSON.stringify(value)); };
      const data = [];
      for await (const chunk of req) data.push(chunk);
      req.body = JSON.parse(Buffer.concat(data).toString());
      await handler(req, res);
    });
  } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  await runtime.publish();
  const file = join(home, 'git-credential-endpoint.json');
  const { url } = JSON.parse(await fs.readFile(file, 'utf8'));
  const denied = await fetch(url, { method: 'POST', body: '{}' });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('cache-control'), 'no-store');
  const query = 'protocol=https\nhost=example.invalid\npath=project.git/info/lfs\n\n';
  const run = (binary, args) => {
    const task = promisify(execFile)(binary, args, {
      cwd: home, env: { ...process.env, HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' }, timeout: 10000,
    });
    task.child.stdin.end(query);
    return task.then(result => result.stdout);
  };
  const fill = await run('git', ['-c', `credential.helper=${runtime.helperCommand()}`, '-c', 'credential.useHttpPath=true', 'credential', 'fill']);
  assert.ok(fill.includes('password=synthetic'));
  const helper = name => run(process.execPath, [resolve(process.argv[2], `build/server/lib/git/repository-credential-helper${name}.js`), file, 'get']);
  grant.readiness = 'unavailable';
  assert.equal(await helper(''), '');
  grant.readiness = 'ready';
  remote.push = { ...endpoint, fingerprint: 'changed' };
  assert.equal(await helper('-runtime'), '');
  assert.deepEqual(trace.slice(1), ['managed', 'none', 'none']);
  console.log(JSON.stringify(trace));
} finally {
  server.close();
  await fs.rm(home, { recursive: true, force: true });
}
