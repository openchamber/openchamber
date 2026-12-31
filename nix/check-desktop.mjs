import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const home = mkdtempSync(join(homedir(), 'oc-nix-desktop-'));
const desktop = spawn(process.argv[2], ['--remote-debugging-pipe', '--disable-gpu', ...process.argv.slice(3)], {
  cwd: home,
  env: { HOME: home, DISPLAY: process.env.DISPLAY, XAUTHORITY: process.env.XAUTHORITY, PATH: process.env.PATH },
  stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'],
});
const exited = once(desktop, 'close');
// Chromium's debugging pipe sends NUL-delimited JSON on fd 4.
let pending = '';
let ready = false;
let pipeError;
desktop.stdio[3].on('error', error => { pipeError = error; });
desktop.stdio[4].setEncoding('utf8').on('data', chunk => {
  const messages = (pending + chunk).split('\0');
  pending = messages.pop();
  for (const message of messages) {
    const targets = JSON.parse(message).result?.targetInfos ?? [];
    if (targets.some(page => page.type === 'page' && page.url.startsWith('openchamber-ui://app/index.html')
      && page.title.includes('OpenChamber'))) ready = true;
  }
});
try {
  for (let id = 1; id <= 180 && !ready; id++) {
    if (pipeError) throw pipeError;
    if (desktop.exitCode !== null || desktop.signalCode) throw new Error('Desktop exited before opening the UI');
    desktop.stdio[3].write(JSON.stringify({ id, method: 'Target.getTargets' }) + '\0');
    await delay(500);
  }
  if (!ready) throw new Error('Installed desktop did not open the OpenChamber UI');
  console.log('Installed desktop opened the packaged UI');
} finally {
  desktop.kill();
  const force = setTimeout(() => desktop.kill('SIGKILL'), 10000);
  try {
    await exited;
  } finally {
    clearTimeout(force);
    rmSync(home, { recursive: true, force: true });
  }
}
