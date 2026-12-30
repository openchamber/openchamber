import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { describe, expect, it } from 'vitest';

const moduleUrl = new URL('./end-process.ts', import.meta.url).href;

describe('ending the foreground server', () => {
  it.skipIf(process.platform === 'win32').each(['SIGTERM', 'SIGINT'])('leaves through %s itself, after the exit handlers, so a stuck process.exit cannot hold it', async (signal) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', `
      const { endProcess } = await import(${JSON.stringify(moduleUrl)});
      process.exit = () => {};
      setInterval(() => {}, 1000);
      process.on('exit', () => process.stdout.write('cleaned up'));
      process.on('${signal}', () => endProcess(1, '${signal}'));
      process.stderr.write('ready');
    `], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.once('data', () => child.kill(signal));
    try {
      expect(await once(child, 'close')).toEqual([null, signal]);
      expect(output).toBe('cleaned up');
    } finally {
      child.kill('SIGKILL');
    }
  });
});
