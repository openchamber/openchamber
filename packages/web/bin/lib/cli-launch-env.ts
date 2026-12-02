import { z } from 'zod';
import { injectedEnvKeys } from '../../server/lib/injected-env.js';
import type { JsonValue } from '../../server/lib/shared/json-values.js';

const LAUNCH_SETTING_PREFIXES = ['OPENCHAMBER_', 'OPENCODE_'];
const LAUNCH_SETTING_NAMES = new Set(['NODE_BINARY', 'NODE_OPTIONS']);
const SECRET_NAME = /PASSWORD|TOKEN|SECRET|KEY|CREDENTIAL/i;

const launchEnvSchema = z.record(z.string(), z.string());

export type LaunchEnv = z.infer<typeof launchEnvSchema>;

const isLaunchSetting = (name: string) => (
  (LAUNCH_SETTING_NAMES.has(name) || LAUNCH_SETTING_PREFIXES.some((prefix) => name.startsWith(prefix)))
  && !SECRET_NAME.test(name)
);

const launchSettingsOf = (entries: [string, string | undefined][]) => launchEnvSchema.parse(Object.fromEntries(
  entries.filter((entry): entry is [string, string] => entry[1] !== undefined && isLaunchSetting(entry[0])),
));

export const captureLaunchEnv = (env: NodeJS.ProcessEnv) => launchSettingsOf(Object.entries(env));

export const readLaunchEnv = (value: JsonValue | undefined) => {
  const parsed = z.record(z.string(), z.string().optional()).safeParse(value);
  return parsed.success ? launchSettingsOf(Object.entries(parsed.data)) : undefined;
};

export const restoreLaunchEnv = (env: NodeJS.ProcessEnv, launchEnv: LaunchEnv) => {
  const injected = injectedEnvKeys(env);
  for (const name of Object.keys(env)) {
    if (isLaunchSetting(name) && !injected.has(name)) delete env[name];
  }
  Object.assign(env, launchEnv);
};
