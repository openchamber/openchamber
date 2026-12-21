import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';

import { optOutOfPowerThrottling } from './power-throttling.js';

describe('Windows power throttling of the model process', () => {
  it('does nothing outside Windows', () => {
    const calls = [];
    expect(optOutOfPowerThrottling({ platform: 'darwin', run: (...args) => { calls.push(args); } })).toBeNull();
    expect(calls).toEqual([]);
  });

  it('asks one hidden PowerShell to switch throttling off for this process', () => {
    const calls = [];
    const child = Object.assign(new EventEmitter(), { unref() {} });
    optOutOfPowerThrottling({ platform: 'win32', pid: 4242, run: (...args) => { calls.push(args); return child; } });
    const [[program, args, options]] = calls;
    expect(program).toBe('powershell.exe');
    expect(args.slice(0, 5)).toEqual(['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand']);
    const script = Buffer.from(args[5], 'base64').toString('utf16le');
    expect(script).toContain('SetProcessInformation(process, 4, ref state, 12)');
    expect(script).toContain('exit [OpenChamberPower]::Off(4242)');
    expect(options).toEqual({ stdio: 'ignore', windowsHide: true });
    expect(() => child.emit('error', new Error('no powershell'))).not.toThrow();
  });
});
