import { afterEach, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const directories = [];
afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

const commandPath = (command) => spawnSync('sh', ['-c', `command -v ${command}`], { encoding: 'utf8' }).stdout.trim();
const sourceLoader = new URL('../../scripts/register-server-sources.mjs', import.meta.url).href;
const moduleUrl = new URL('./package-manager.js', import.meta.url).href;

function runChecksTogether(runtime, count, runtimeFlags = []) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-pm-worker-'));
  directories.push(home);
  const bin = path.join(home, 'bin');
  const probeLog = path.join(home, 'probes.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'pnpm'), [
    '#!/bin/sh',
    `echo "$*" >> '${probeLog}'`,
    `${commandPath('sleep')} 0.1`,
    'case "$1" in',
    '  --version) echo 10.0.0 ;;',
    '  list) echo @openchamber/web@1.0.0 ;;',
    'esac',
  ].join('\n'), { mode: 0o755 });

  const script = path.join(home, 'check.mjs');
  fs.writeFileSync(script, `
    process.argv[1] = ${JSON.stringify(path.join(home, '.pnpm', 'openchamber'))};
    globalThis.fetch = async () => Response.json({ latestVersion: '1.0.0', updateAvailable: false });
    if (!process.versions.bun) await import(${JSON.stringify(sourceLoader)});
    const { readFileSync } = await import('node:fs');
    const { checkForUpdates, detectPackageManagerDetails } = await import(${JSON.stringify(moduleUrl)});
    const check = () => checkForUpdates({ currentVersion: '1.0.0', reportUsage: false });
    const started = performance.now();
    let last = started;
    let longestPause = 0;
    const notePause = () => {
      const now = performance.now();
      longestPause = Math.max(longestPause, now - last);
      last = now;
    };
    const ticker = setInterval(notePause, 5);
    const checks = await Promise.all(Array.from({ length: ${count} }, check));
    notePause();
    clearInterval(ticker);
    const elapsed = performance.now() - started;
    const probesAfterChecks = readFileSync(${JSON.stringify(probeLog)}, 'utf8');
    await check();
    const { packageManager, reason } = detectPackageManagerDetails();
    console.log(JSON.stringify({ checked: checks.map((result) => result.packageManager), packageManager, reason, longestPause, elapsed, probesAfterChecks }));
  `);
  const result = spawnSync(commandPath(runtime), [...runtimeFlags, script], { encoding: 'utf8', env: { PATH: bin, HOME: home }, timeout: 20_000 });
  expect(result.status, result.stderr).toBe(0);
  const { probesAfterChecks, ...checked } = JSON.parse(result.stdout.trim().split('\n').at(-1));
  const probes = fs.readFileSync(probeLog, 'utf8');
  expect(probes).toBe(probesAfterChecks);
  return { ...checked, probes: probes.trim().split('\n') };
}

const pnpmAnswer = { checked: ['pnpm', 'pnpm'], packageManager: 'pnpm', reason: 'hinted-visible-install' };

it.skipIf(process.platform === 'win32').each(['bun', 'node'])('keeps the main thread free during the first detection under %s and shares it between checks started together', (runtime) => {
  const alone = runChecksTogether(runtime, 1);
  const together = runChecksTogether(runtime, 2);
  expect(alone.probes.length).toBeGreaterThan(0);
  expect(together).toMatchObject({ ...pnpmAnswer, probes: alone.probes });
  expect(together.longestPause).toBeLessThan(together.elapsed / 2);
});

it.skipIf(process.platform === 'win32')('detects once on the main thread with the same answer when the worker cannot start', () => {
  const alone = runChecksTogether('node', 1);
  const together = runChecksTogether('node', 2, ['--permission', '--allow-fs-read=*', '--allow-child-process']);
  expect(together).toMatchObject({ ...pnpmAnswer, probes: alone.probes });
  expect(together.longestPause).toBeGreaterThan(together.elapsed / 2);
});
