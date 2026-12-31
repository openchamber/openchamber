import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const shared = createRequire(new URL('../../../host-shared/package.json', import.meta.url));
const tsc = join(dirname(shared.resolve('typescript/package.json')), 'bin/tsc');
const inventory = readFileSync(new URL('./exports-cc3aa12a9.jsonl', import.meta.url), 'utf8')
  .trim().split('\n').map(line => JSON.parse(line)).filter(([path]) => path.endsWith('.d.ts'));
assert.equal(inventory.length, 1686);
const exportCount = inventory.reduce((count, [, names]) => count + names.length, 0);
assert.equal(exportCount, 9008);
assert(process.argv.length > 2, 'Pass one or more packed web archives');

for (const archive of process.argv.slice(2)) {
  const consumer = mkdtempSync(join(tmpdir(), 'web-contracts-'));
  try {
    const web = join(consumer, 'node_modules/@openchamber/web');
    mkdirSync(web, { recursive: true });
    execFileSync('tar', ['-xzf', resolve(archive), '--no-same-owner', '--strip-components=1', '-C', web,
      'package/package.json', 'package/build']);
    const api = '@openchamber/web/server';
    const check = (name, lines) => {
      writeFileSync(join(consumer, name), lines.join('\n'));
      execFileSync(process.execPath, [tsc, '--strict', '--module', 'nodenext', '--target', 'es2022',
        '--noEmit', '--skipLibCheck', 'false', name], { cwd: consumer, stdio: 'inherit' });
    };
    check('gitlab.mts', [
      `import { createGitLabClient } from '${api}/lib/gitlab/client.js';`,
      `createGitLabClient({ origin: 'https://example.test', token: undefined }).Projects.show(1);`,
    ]);
    check('sockets.mts', [
      `import type { UpstreamSocket } from '${api}/lib/nodes/upstream-socket.js';`,
      `export function listen(socket: UpstreamSocket) {`,
      `  socket.onMessage(({ data }) => socket.send({ data, binary: typeof data !== 'string' }));`,
      `  socket.onClose((code, reason) => socket.close(code, reason));`,
      `}`,
    ]);
    const imports = inventory.flatMap(([file, names], i) => {
      if (!names.length) return [];
      const bindings = names.map((name, j) => `${name} as M${i}_${j}`);
      return [`import type { ${bindings.join(', ')} } from '${api}/${file.slice(0, -5)}.js';`];
    });
    check('modules.mts', [
      ...imports,
      `import { startWebUiServer } from '@openchamber/web';`,
      `import { parseArgs } from '${api}/index.js';`,
      `import { runGitCommand } from '${api}/lib/git/service.js';`,
      `import type { GitCommandOptions, GitOptions } from '${api}/lib/git/service-contracts.js';`,
      `import { toPublicInlineWidgets } from '${api}/lib/guests/links.js';`,
      `import type { CredentialProcessControls } from '${api}/lib/git/credential-contracts.js';`,
      `import type { Octokit } from '${api}/lib/github/contracts.js';`,
      `import type { NodeFetch } from '${api}/lib/dictation/local/node-fetch.js';`,
      `import type { SessionClient } from '${api}/lib/openchamber-sessions/opencode-client-contract.js';`,
      `import type { WorkflowSessionClient } from '${api}/lib/workflows/opencode-client.js';`,
      `export const reader = async (fetch: NodeFetch, url: string) => (await fetch(url)).body?.getReader();`,
      `export const active = (client: SessionClient) => client.session.get;`,
      `export const fork = (client: WorkflowSessionClient) => client.session.fork;`,
      `export const load = (client: Octokit) => client.rest.repos.get({owner: 'a', repo: 'b'});`,
      `export const controls: CredentialProcessControls = {`,
      `  attachChild(child) { child.stdout?.pause(); }, detachChild(child) { child.unref(); }`,
      `};`,
      `const local: GitOptions = { network: false };`,
      `const options: GitCommandOptions = { network: local.network, input: new Uint8Array(0) };`,
      `const git = await runGitCommand('.', ['status'], options);`,
      `git.stdout.trim();`,
      `const widget = toPublicInlineWidgets([{ name: 'status', description: 'Status', args: [] }])[0];`,
      `widget.name.toUpperCase();`,
      `const server = await startWebUiServer({ port: parseArgs([]).port });`,
      `server.expressApp.get('/', (req, res) => res.send(req.path));`,
      `server.httpServer.address();`,
    ]);
    check('opt-in.mts', [
      ...inventory.map(([file]) => `/// <reference path="./node_modules/@openchamber/web/build/server/${file}" />`),
      readFileSync(new URL('./ambient-consumer.mts', import.meta.url), 'utf8'),
      `import './modules.mjs';`,
    ]);
    console.log(`${archive}: ${inventory.length} declarations, ${exportCount} names, standalone, combined and opt-in consumers passed`);
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
}
