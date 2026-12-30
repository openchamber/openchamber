import { afterEach, expect, it, vi } from 'vitest';
import { parseArgs } from './cli-args.js';
import { EXIT_CODE } from './cli-errors.js';
import { createTunnelCommand } from './commands-tunnel.js';
import { hashUiPassword } from '../../server/lib/ui-auth/ui-password-hash.js';

afterEach(() => vi.unstubAllEnvs());

function tunnelStart(serveCommand) {
  const command = createTunnelCommand({ serveCommand });
  const { options } = parseArgs(['tunnel', 'start', '--mode', 'quick', '--json']);
  return command(options, 'start');
}

it.each([undefined, 'example-password'])('refuses to auto-start with a password file and fallback %j', async (fallback) => {
  vi.stubEnv('OPENCHAMBER_UI_PASSWORD_FILE', '/run/secrets/openchamber_ui_password');
  vi.stubEnv('OPENCHAMBER_UI_PASSWORD', fallback);
  const serveCommand = vi.fn();

  await expect(tunnelStart(serveCommand)).rejects.toMatchObject({
    exitCode: EXIT_CODE.AUTH_CONFIG_ERROR,
    message: expect.stringMatching(/OPENCHAMBER_UI_PASSWORD_FILE.*sign in.*start the tunnel from the UI/),
  });
  expect(serveCommand).not.toHaveBeenCalled();
});

it('refuses to auto-start with a hashed UI password and no plaintext credential', async () => {
  vi.stubEnv('OPENCHAMBER_UI_PASSWORD_FILE', undefined);
  vi.stubEnv('OPENCHAMBER_UI_PASSWORD', hashUiPassword('secret', { N: 1024 }));
  const serveCommand = vi.fn();
  const command = createTunnelCommand({ serveCommand });
  const { options } = parseArgs(['tunnel', 'start', '--mode', 'quick', '--json', '--port', '45698']);

  await expect(command(options, 'start')).rejects.toMatchObject({
    exitCode: EXIT_CODE.AUTH_CONFIG_ERROR,
    message: expect.stringMatching(/hashed UI password.*plaintext.*--ui-password/),
  });
  expect(serveCommand).not.toHaveBeenCalled();
});

it('still auto-starts with a generated password when no password is configured', async () => {
  vi.stubEnv('OPENCHAMBER_UI_PASSWORD_FILE', undefined);
  vi.stubEnv('OPENCHAMBER_UI_PASSWORD', undefined);
  const startupError = new Error('Test server did not start');
  const serveCommand = vi.fn().mockRejectedValue(startupError);

  await expect(tunnelStart(serveCommand)).rejects.toBe(startupError);
  expect(serveCommand).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    uiPassword: expect.stringMatching(/^[A-Za-z2-9]{16}$/),
  }));
});
