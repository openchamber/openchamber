import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(path.join(path.resolve(consumer), 'consumer.mjs'));
const file = 'lib/terminal/shells.js';
const installed = require.resolve(`@openchamber/web/server/${file}`);
async function exercise(source, platform) {
  const shell = await import(pathToFileURL(source).href);
  const windows = platform === 'win32';
  const paths = windows ? path.win32 : path.posix;
  const env = windows ? { PATH: 'C:\\WindowsApps;C:\\bin', ComSpec: 'C:\\bin\\cmd.exe' } : { SHELL: '/bin/sh', PATH: '/bin' };
  const attempts = [];
  const files = new Set(windows ? ['C:\\bin\\cmd.exe', 'C:\\bin\\bash.exe'] : ['/bin/bash', '/bin/sh', '/opt/fish']);
  const resolver = shell.createTerminalShellResolver({
    fs: {
      promises: { readFile: async () => '# comment\r\n/opt/fish\n/bin/bash\n/bin/sh\n' },
      statSync() { throw Object.assign(new Error('alias'), { code: 'EACCES' }); },
    },
    path: paths, env, platform,
    isExecutable: file => files.has(file),
    searchPathFor(name, dir) {
      attempts.push([name, dir]);
      return paths.join(dir, windows && !name.endsWith('.exe') ? `${name}.exe` : name);
    },
    async probePowerShell(file) { attempts.push(file); return true; },
  });
  const auto = await resolver.resolve('auto', { loginShell: true });
  assert.equal(attempts.length, 0);
  const launches = await Array.fromAsync(shell.terminalShellLaunches(auto, true, platform));
  const choices = await resolver.list();
  const selected = await resolver.resolve(windows ? ' PWSH ' : ' fish ');
  await assert.rejects(resolver.resolve('unsupported'), /Invalid terminal shell/);
  await assert.rejects(resolver.resolve('ksh'), /not available/);
  const commands = [];
  for (const executable of ['cmd.exe', '/bin/bash', '/opt/fish', 'C:\\p\\pwsh.EXE', 'powershell', 'nu', 'sh', 'other']) {
    for (const mode of ['interactive', 'command']) for (const loginShell of [true, false]) {
      try {
        commands.push(shell.buildTerminalShellLaunch(executable, { mode, command: ' echo é ', platform, loginShell }));
      } catch (error) { commands.push(error.message); }
    }
  }
  return { launches, attempts, choices, selected, commands };
}
for (const platform of ['linux', 'win32']) {
  assert.deepEqual(await exercise(installed, platform), await exercise(path.resolve(reference, file), platform));
}
console.log('Lazy shell lookup, Windows alias probes, login preference and command arguments match');
