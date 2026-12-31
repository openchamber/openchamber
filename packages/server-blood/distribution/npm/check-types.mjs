import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const shared = createRequire(new URL('../../../host-shared/package.json', import.meta.url));
const tsc = join(dirname(shared.resolve('typescript/package.json')), 'bin/tsc');
const consumer = mkdtempSync(join(tmpdir(), 'oc-web-types-'));
try {
  const web = join(consumer, 'node_modules/@openchamber/web');
  mkdirSync(web, { recursive: true });
  execFileSync('tar', ['-xzf', resolve(process.argv[2]), '--strip-components=1', '-C', web,
    'package/package.json', 'package/build']);
  const files = globSync('**/*.js', { cwd: join(web, 'build/server') })
    .map(file => file.replaceAll('\\', '/'))
    .filter(file => !/(^|\/)chunk-[^/]+\.js$|^built-in-extensions\//.test(file));
  assert(files.includes('lib/version-order.js'), 'Missing version-order wildcard export');
  const imports = files.map((file, i) =>
    `import type * as M${i} from '@openchamber/web/server/${file}';`);
  const declarations = globSync('**/*.d.ts', { cwd: join(import.meta.dirname, 'subpaths') })
    .map(file => `/// <reference path="./node_modules/@openchamber/web/build/server/${file.replaceAll('\\', '/')}" />`);
  writeFileSync(join(consumer, 'consumer.mts'), [
    ...declarations,
    readFileSync(join(import.meta.dirname, 'ambient-consumer.mts'), 'utf8'),
    ...imports,
    `import type { NodeFetch } from '@openchamber/web/server/lib/dictation/local/node-fetch.js';`,
    `import type { SessionClient } from '@openchamber/web/server/lib/openchamber-sessions/opencode-client-contract.js';`,
    `import type { WorkflowSessionClient } from '@openchamber/web/server/lib/workflows/opencode-client.js';`,
    `export const read = (fetch: NodeFetch, url: string) => fetch(url);`,
    `export const active = (client: SessionClient) => client.session.get;`,
    `export const fork = (client: WorkflowSessionClient) => client.session.fork;`,
    `import { startWebUiServer } from '@openchamber/web';`,
    `import { parseArgs } from '@openchamber/web/server/index.js';`,
    `const server = await startWebUiServer({ port: parseArgs([]).port });`,
    `server.expressApp.get('/', (_req, res) => res.send('ok'));`,
    `server.httpServer.address();`,
  ].join('\n'));
  writeFileSync(join(consumer, 'single.mts'),
    `import type * as Auth from '@openchamber/web/server/lib/client-auth/contracts.js';`);
  for (const file of ['single.mts', 'consumer.mts']) {
    execFileSync(process.execPath, [tsc, '--strict', '--module', 'nodenext', '--target', 'es2022',
      '--noEmit', '--skipLibCheck', 'false', file], { cwd: consumer, stdio: 'inherit' });
  }
  console.log(`Checked TypeScript consumers of the web API and ${files.length} wildcard modules`);
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
