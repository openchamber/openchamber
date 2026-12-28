import {
  HARNESS_INSTANCE_ID_PATTERN,
  type HarnessInstanceConfig,
} from './types';

export type HarnessDraft = {
  originalId: string | null;
  id: string;
  kind: string;
  label: string;
  command: string;
  env: string;
  enabled: boolean;
  order: string;
};

export const draftFromConfig = (config: HarnessInstanceConfig): HarnessDraft => ({
  originalId: config.id,
  id: config.id,
  kind: config.kind,
  label: config.label ?? '',
  command: (config.command ?? []).join('\n'),
  env: Object.entries(config.env ?? {}).map(([key, value]) => `${key}=${value}`).join('\n'),
  enabled: config.enabled !== false,
  order: config.order !== undefined ? String(config.order) : '',
});

const parseEnv = (value: string): Record<string, string> | null => {
  const env: Record<string, string> = {};
  for (const rawLine of value.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) return null;
    const key = line.slice(0, separator).trim();
    if (!key) return null;
    env[key] = line.slice(separator + 1);
  }
  return env;
};

const parseCommand = (value: string): string[] => value
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line.length > 0);

export const draftToConfig = (draft: HarnessDraft): HarnessInstanceConfig | null => {
  const id = draft.id.trim();
  const kind = draft.kind.trim();
  if (!HARNESS_INSTANCE_ID_PATTERN.test(id) || !kind) return null;
  const command = parseCommand(draft.command);
  const env = parseEnv(draft.env);
  if (env === null) return null;
  const order = draft.order.trim() === '' ? undefined : Number(draft.order);
  if (order !== undefined && !Number.isFinite(order)) return null;
  const config: HarnessInstanceConfig = { id, kind, enabled: draft.enabled };
  if (draft.label.trim()) config.label = draft.label.trim();
  if (command.length > 0) config.command = command;
  if (Object.keys(env).length > 0) config.env = env;
  if (order !== undefined) config.order = order;
  return config;
};

export const harnessStatusClass = (status: string): string => {
  if (status === 'ready') return 'text-[var(--status-success)]';
  if (status === 'error' || status === 'unavailable') return 'text-[var(--status-error)]';
  return 'text-[var(--status-warning)]';
};
