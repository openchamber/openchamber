import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { prepareManagedOpenCodeEnv, withManagedOpenCodeProxy } from './managed-opencode-env.js';
import { managedOpenCodeSpawnEnv } from './managed-proxy-env.js';
import { connectSharedOpenCodeService } from './shared-service.js';

const childNames = (command: string[], env: NodeJS.ProcessEnv): string[] => JSON.parse(execFileSync(command[0]!, [
  ...command.slice(1, -3), process.execPath, '-e', 'console.log(JSON.stringify(Object.keys(process.env)))',
], { env, encoding: 'utf8' }));
const leaked = (names: string[]) => names.filter(name => /^OPENCHAMBER_UI_PASSWORD(_FILE)?$/i.test(name));
const tail = ['opencode', 'serve', '--service'];

test('no OpenCode launch hands the UI password to the child', async () => {
  const previous = process.env.OPENCHAMBER_UI_PASSWORD;
  process.env.OPENCHAMBER_UI_PASSWORD = 'host';
  try {
    const host = { ...process.env, OPENCHAMBER_UI_PASSWORD_FILE: '/host/file', OPENCODE_PASSWORD: 'child' };
    const prepared = prepareManagedOpenCodeEnv(host);
    const web = managedOpenCodeSpawnEnv(prepared, { env: { OpenChamber_UI_Password: 'override' } });
    for (const env of [web.env, withManagedOpenCodeProxy(prepared)]) {
      const names = childNames(['/usr/bin/env', ...tail], env);
      expect(leaked(names)).toEqual([]);
      expect(names).toContain('OPENCODE_PASSWORD');
    }
    let shared: string[] = ['OPENCHAMBER_UI_PASSWORD'];
    await connectSharedOpenCodeService({
      binary: '/fixture/opencode', platform: 'linux', enterpriseMode: false, env: host,
      discoverService: async () => undefined, readCliVersion: async () => { throw new Error('no CLI'); },
      ensureService: async (options) => {
        // The client merges this process's environment under the given one.
        shared = childNames([...options?.command ?? []], { ...process.env, ...options?.env });
        return { url: 'http://127.0.0.1:1' };
      },
    });
    expect(leaked(shared)).toEqual([]);
    expect(host.OPENCHAMBER_UI_PASSWORD).toBe('host');
  } finally {
    if (previous === undefined) delete process.env.OPENCHAMBER_UI_PASSWORD;
    else process.env.OPENCHAMBER_UI_PASSWORD = previous;
  }
});
