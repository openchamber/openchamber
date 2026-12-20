import { describe, expect, it } from 'vitest';

import { captureLaunchEnv, readLaunchEnv, withLaunchEnv } from './cli-launch-env.js';

describe('launch settings an instance keeps across restart and update', () => {
  it('keeps the binaries, folders and OpenCode address it started with, never config content, options or secrets', () => {
    expect(captureLaunchEnv({
      OPENCHAMBER_NODE_BINARY: '/opt/node22/bin/node',
      OPENCODE_BINARY: '/usr/local/bin/opencode',
      OPENCHAMBER_DATA_DIR: '/srv/openchamber',
      OPENCHAMBER_UI_PASSWORD_FILE: '/run/secrets/ui_password',
      OPENCHAMBER_UI_PASSWORD: 'example-password',
      OPENCODE_CONFIG_CONTENT: '{"provider":{"openai":{"options":{"apiKey":"sk-secret"}}}}',
      NODE_OPTIONS: '--import ./preload.mjs',
      OPENCHAMBER_ENTERPRISE_MODE: '1',
      OPENCODE_SERVER_PASSWORD: 'lease',
      PATH: '/usr/bin',
    }, 'linux')).toEqual({
      OPENCHAMBER_NODE_BINARY: '/opt/node22/bin/node',
      OPENCODE_BINARY: '/usr/local/bin/opencode',
      OPENCHAMBER_DATA_DIR: '/srv/openchamber',
      OPENCHAMBER_UI_PASSWORD_FILE: '/run/secrets/ui_password',
    });
  });

  it('keeps skip-start with the external OpenCode address, without the credentials an address carries', () => {
    expect(captureLaunchEnv({ OPENCODE_HOST: ' https://user:secret@opencode.internal:4096', OPENCODE_SKIP_START: 'true' }, 'linux')).toEqual({ OPENCODE_HOST: 'https://opencode.internal:4096', OPENCODE_SKIP_START: 'true' });
    expect(captureLaunchEnv({ OPENCODE_HOST: 'https://user:secret@opencode.internal:443' }, 'linux')).toEqual({ OPENCODE_HOST: 'https://opencode.internal:443' });
    expect(captureLaunchEnv({ OPENCODE_HOST: 'https:///user:secret@opencode.internal:4096' }, 'linux')).toEqual({ OPENCODE_HOST: 'https://opencode.internal:4096' });
    expect(captureLaunchEnv({ OPENCODE_HOST: 'https://u:s@\topencode.internal:4096' }, 'linux').OPENCODE_HOST ?? '').not.toContain('s@');
    expect(captureLaunchEnv({ OPENCODE_HOST: 'not a url' }, 'linux')).toEqual({});
  });

  it('leaves folder paths exactly as they were', () => {
    expect(captureLaunchEnv({ OPENCHAMBER_DATA_DIR: 'C:\\@acme\\openchamber' }, 'win32')).toEqual({ OPENCHAMBER_DATA_DIR: 'C:\\@acme\\openchamber' });
    expect(captureLaunchEnv({ OPENCODE_HOST: 'https://opencode.internal:4096', OPENCODE_PORT: '4096' }, 'linux')).toEqual({ OPENCODE_HOST: 'https://opencode.internal:4096', OPENCODE_PORT: '4096' });
  });

  it('keeps the account API and relay together across restarts', () => {
    expect(captureLaunchEnv({
      OPENCHAMBER_ACCOUNT_API_URL: 'https://api.example.test',
      OPENCHAMBER_ACCOUNT_RELAY_URL: 'https://relay.example.test/path',
    })).toEqual({
      OPENCHAMBER_ACCOUNT_API_URL: 'https://api.example.test',
      OPENCHAMBER_ACCOUNT_RELAY_URL: 'https://relay.example.test',
    });
    expect(captureLaunchEnv({ OPENCHAMBER_ACCOUNT_RELAY_URL: 'https://user:secret@relay.example.test' }))
      .toEqual({ OPENCHAMBER_ACCOUNT_RELAY_URL: 'invalid' });
  });

  it('reads a Windows variable whatever its case, and only exact names elsewhere', () => {
    expect(captureLaunchEnv({ openchamber_node_binary: 'C:\\node22\\node.exe' }, 'win32')).toEqual({ OPENCHAMBER_NODE_BINARY: 'C:\\node22\\node.exe' });
    expect(captureLaunchEnv({ openchamber_node_binary: '/opt/node22/bin/node' }, 'linux')).toEqual({});
  });

  it('starts with exactly the saved settings and gives the shell its own back afterwards', async () => {
    const env = { OPENCODE_BINARY: '/from/this/shell/opencode', OPENCHAMBER_ENTERPRISE_MODE: '1', PATH: '/usr/bin' };
    const seen = await withLaunchEnv({ OPENCHAMBER_NODE_BINARY: '/opt/node22/bin/node' }, async () => ({ ...env }), { env, platform: 'linux' });
    expect(seen).toEqual({ OPENCHAMBER_NODE_BINARY: '/opt/node22/bin/node', OPENCHAMBER_ENTERPRISE_MODE: '1', PATH: '/usr/bin' });
    expect(env).toEqual({ OPENCODE_BINARY: '/from/this/shell/opencode', OPENCHAMBER_ENTERPRISE_MODE: '1', PATH: '/usr/bin' });
  });

  it('leaves the shell alone for an instance file without saved settings', async () => {
    const env = { OPENCODE_BINARY: '/from/this/shell/opencode' };
    expect(await withLaunchEnv(undefined, async () => ({ ...env }), { env, platform: 'linux' })).toEqual(env);
  });

  it('reads launch settings back from an instance file and ignores one it did not write', () => {
    expect(readLaunchEnv(undefined, 'linux')).toBeUndefined();
    expect(readLaunchEnv(['x'], 'linux')).toBeUndefined();
    expect(readLaunchEnv({ OPENCODE_PORT: 4096 }, 'linux')).toBeUndefined();
    expect(readLaunchEnv({ OPENCHAMBER_NODE_BINARY: '/n', PATH: '/p', OPENCODE_CONFIG_CONTENT: '{}' }, 'linux')).toEqual({ OPENCHAMBER_NODE_BINARY: '/n' });
  });
});
