import { describe, expect, it } from 'vitest';

import { pressureReason } from './pressure.js';

const GiB = 1024 ** 3;

const baseProbes = {
  loadavg: () => [0, 0, 0],
  availableParallelism: () => 8,
  totalmem: () => 16 * GiB,
  constrainedMemory: () => 0,
  availableMemory: () => 16 * GiB,
};

describe('heavy-runs pressureReason', () => {
  it('admits Windows jobs when available memory is between reserve and 2x reserve without probing page file', () => {
    const reason = pressureReason({
      ...baseProbes,
      platform: 'win32',
      freemem: () => 2.2 * GiB,
    });
    expect(reason).toBeNull();
  });

  it('rejects Windows jobs when available memory falls below the 2 GiB reserve', () => {
    const reason = pressureReason({
      ...baseProbes,
      platform: 'win32',
      freemem: () => 1.8 * GiB,
    });
    expect(reason).toBe('low available memory');
  });

  it('still rejects Linux jobs below 2x reserve when more than 1 GiB of swap is in use', () => {
    const meminfo = [
      `MemAvailable: ${Math.round(3 * 1024 * 1024)} kB`,
      `SwapTotal: ${Math.round(4 * 1024 * 1024)} kB`,
      `SwapFree: ${Math.round(2 * 1024 * 1024)} kB`,
    ].join('\n');
    const reason = pressureReason({
      ...baseProbes,
      platform: 'linux',
      readMeminfo: () => meminfo,
    });
    expect(reason).toBe('low available memory with swap in use');
  });

  it('admits Linux jobs in the 2-4 GiB band when swap usage is within 1 GiB', () => {
    const meminfo = [
      `MemAvailable: ${Math.round(3 * 1024 * 1024)} kB`,
      `SwapTotal: ${Math.round(4 * 1024 * 1024)} kB`,
      `SwapFree: ${Math.round(3.5 * 1024 * 1024)} kB`,
    ].join('\n');
    const reason = pressureReason({
      ...baseProbes,
      platform: 'linux',
      readMeminfo: () => meminfo,
    });
    expect(reason).toBeNull();
  });

  it('reports macOS memory pressure when vm pressure level exceeds 1', () => {
    expect(pressureReason({
      ...baseProbes,
      platform: 'darwin',
      readDarwinPressure: () => '2\n',
    })).toBe('macOS memory pressure');
    expect(pressureReason({
      ...baseProbes,
      platform: 'darwin',
      readDarwinPressure: () => '1\n',
    })).toBeNull();
  });

  it('reports high CPU load when 1-minute load average exceeds 1.2x parallelism', () => {
    expect(pressureReason({
      ...baseProbes,
      platform: 'linux',
      loadavg: () => [10, 8, 6],
      availableParallelism: () => 8,
    })).toBe('high CPU load');
  });

  it('respects constrained container memory when computing available memory and reserve', () => {
    expect(pressureReason({
      ...baseProbes,
      platform: 'win32',
      freemem: () => 8 * GiB,
      constrainedMemory: () => 5 * GiB,
      availableMemory: () => 0.8 * GiB,
    })).toBe('low available memory');
  });
});
