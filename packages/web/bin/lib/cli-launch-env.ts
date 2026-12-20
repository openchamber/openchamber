import { accountRelayOrigin } from '@openchamber/account-core';
import { z } from 'zod';
import { resolveOpenCodeEnvConfig } from '../../server/lib/opencode/env-config.js';
import type { JsonValue } from '../../server/lib/shared/json-values.js';

const LAUNCH_SETTINGS = new Set([
  'NODE_BINARY',
  'OPENCHAMBER_NODE_BINARY',
  'OPENCHAMBER_BUN_BINARY',
  'OPENCHAMBER_GIT_BINARY',
  'OPENCHAMBER_WSL_BINARY',
  'OPENCODE_BINARY',
  'OPENCHAMBER_DATA_DIR',
  'OPENCHAMBER_CHATS_DIR',
  'OPENCHAMBER_UI_PASSWORD_FILE',
  'OPENCODE_CONFIG',
  'OPENCODE_CONFIG_DIR',
  'OPENCODE_SERVER_DIR',
  'OPENCODE_HOST',
  'OPENCODE_HOSTNAME',
  'OPENCODE_PORT',
  'OPENCODE_SKIP_START',
  'OPENCHAMBER_SKIP_OPENCODE_START',
  'OPENCHAMBER_ACCOUNT_API_URL',
  'OPENCHAMBER_ACCOUNT_RELAY_URL',
]);

const SILENT = { warn: () => {}, error: () => {} };

const savedOpenCodeHost = (value: string) => {
  const host = resolveOpenCodeEnvConfig({ env: { OPENCODE_HOST: value }, logger: SILENT }).configuredOpenCodeHost;
  if (!host) return null;
  const { protocol, hostname } = new URL(host.origin);
  return `${protocol}//${hostname}:${host.port}`;
};

const launchEnvSchema = z.record(z.string(), z.string());

export type LaunchEnv = z.infer<typeof launchEnvSchema>;

const launchSettingName = (name: string, platform: NodeJS.Platform) => {
  const canonical = platform === 'win32' ? name.toUpperCase() : name;
  return LAUNCH_SETTINGS.has(canonical) ? canonical : null;
};

const launchSettingsOf = (entries: [string, string | undefined][], platform: NodeJS.Platform) => {
  const settings = new Map<string, string>();
  for (const [name, value] of entries) {
    const setting = launchSettingName(name, platform);
    if (setting === null || value === undefined) continue;
    if (setting === 'OPENCHAMBER_ACCOUNT_RELAY_URL') {
      settings.set(setting, value.trim() ? accountRelayOrigin('', value) ?? 'invalid' : '');
      continue;
    }
    const saved = setting === 'OPENCODE_HOST' ? savedOpenCodeHost(value) : value;
    if (saved !== null) settings.set(setting, saved);
  }
  return launchEnvSchema.parse(Object.fromEntries(settings));
};

export const captureLaunchEnv = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform) => (
  launchSettingsOf(Object.entries(env), platform)
);

export const readLaunchEnv = (value: JsonValue | undefined, platform: NodeJS.Platform = process.platform) => {
  const parsed = z.record(z.string(), z.string().optional()).safeParse(value);
  return parsed.success ? launchSettingsOf(Object.entries(parsed.data), platform) : undefined;
};

export const withLaunchEnv = async <Result>(
  launchEnv: LaunchEnv | undefined,
  run: () => Promise<Result>,
  { env = process.env, platform = process.platform }: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {},
) => {
  if (launchEnv === undefined) return run();
  const saved = Object.entries(env).filter(([name]) => launchSettingName(name, platform) !== null);
  for (const [name] of saved) delete env[name];
  Object.assign(env, launchEnv);
  try {
    return await run();
  } finally {
    for (const name of Object.keys(env)) {
      if (launchSettingName(name, platform) !== null) delete env[name];
    }
    for (const [name, value] of saved) env[name] = value;
  }
};
