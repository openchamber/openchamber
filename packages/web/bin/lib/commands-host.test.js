import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createHostCommand } from './commands-host.js';

describe('host command', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses in enterprise mode before starting a server or signing in', async () => {
    vi.stubEnv('OPENCHAMBER_ACCOUNT_API_URL', 'https://api.example.test');
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    vi.stubEnv('OPENCHAMBER_DATA_DIR', path.join(os.tmpdir(), 'openchamber-host-test-absent'));
    const serveCommand = vi.fn();
    const startupStatus = vi.fn();
    const host = createHostCommand({ serveCommand, startupStatus });

    await expect(host({ json: true })).rejects.toMatchObject({
      message: expect.stringContaining("organization's policy turns off OpenChamber accounts"),
      exitCode: 2,
    });
    expect(serveCommand).not.toHaveBeenCalled();
    expect(startupStatus).not.toHaveBeenCalled();
  });
});
