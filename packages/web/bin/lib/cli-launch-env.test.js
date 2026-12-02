import { describe, expect, it } from 'vitest';

import { INJECTED_ENV_KEY } from '../../server/lib/injected-env.js';
import { captureLaunchEnv, readLaunchEnv, restoreLaunchEnv } from './cli-launch-env.js';

describe('launch settings an instance keeps across restart and update', () => {
  it('keeps OpenChamber, OpenCode and Node launch settings and never a secret', () => {
    expect(captureLaunchEnv({
      OPENCHAMBER_NODE_BINARY: '/opt/node22/bin/node',
      OPENCODE_BINARY: '/usr/local/bin/opencode',
      NODE_OPTIONS: '--max-old-space-size=4096',
      OPENCHAMBER_UI_PASSWORD: 'hunter2',
      OPENCODE_SERVER_PASSWORD: 'lease',
      OPENCHAMBER_AGENT_TOOL_TOKEN: 'token',
      OPENAI_API_KEY: 'sk-secret',
      PATH: '/usr/bin',
    })).toEqual({
      OPENCHAMBER_NODE_BINARY: '/opt/node22/bin/node',
      OPENCODE_BINARY: '/usr/local/bin/opencode',
      NODE_OPTIONS: '--max-old-space-size=4096',
    });
  });

  it('restores exactly the launch settings, leaving secrets, other variables and injected ones alone', () => {
    const env = {
      OPENCODE_BINARY: '/from/this/shell/opencode',
      OPENCHAMBER_DATA_DIR: '/shell/data',
      OPENCODE_CONFIG: '/injected/config.json',
      [INJECTED_ENV_KEY]: 'OPENCODE_CONFIG',
      OPENCODE_SERVER_PASSWORD: 'kept',
      PATH: '/usr/bin',
    };
    restoreLaunchEnv(env, { OPENCHAMBER_NODE_BINARY: '/opt/node22/bin/node' });
    expect(env).toEqual({
      OPENCHAMBER_NODE_BINARY: '/opt/node22/bin/node',
      OPENCODE_CONFIG: '/injected/config.json',
      [INJECTED_ENV_KEY]: 'OPENCODE_CONFIG',
      OPENCODE_SERVER_PASSWORD: 'kept',
      PATH: '/usr/bin',
    });
  });

  it('reads launch settings back from an instance file and ignores one it did not write', () => {
    expect(readLaunchEnv(undefined)).toBeUndefined();
    expect(readLaunchEnv(['x'])).toBeUndefined();
    expect(readLaunchEnv({ OPENCODE_PORT: 4096 })).toBeUndefined();
    expect(readLaunchEnv({ OPENCHAMBER_NODE_BINARY: '/n', PATH: '/p', OPENCHAMBER_UI_PASSWORD: 'x' })).toEqual({ OPENCHAMBER_NODE_BINARY: '/n' });
  });
});
