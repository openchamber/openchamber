import { afterEach, describe, expect, it, vi } from 'vitest';

const loadModule = async () => {
  vi.resetModules();
  return import('./bundled-opencode-server.js');
};

describe('resolvePackageBundledOpenCodeServerDir', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.skipIf(process.platform !== 'linux')('reads the process report once and reuses the answer', async () => {
    const getReport = vi.spyOn(process.report, 'getReport').mockReturnValue({ header: {} });

    const { resolvePackageBundledOpenCodeServerDir } = await loadModule();

    resolvePackageBundledOpenCodeServerDir();
    resolvePackageBundledOpenCodeServerDir();

    expect(getReport).toHaveBeenCalledTimes(1);
  });
});
