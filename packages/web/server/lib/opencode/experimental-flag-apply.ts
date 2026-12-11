import { z } from 'zod';
import type { OpenCode } from '@opencode/client';
import type { ExperimentalConfigFlag } from './config-v2.js';

type OpenCodeClient = ReturnType<typeof OpenCode.make>;
type ClientFor = (directory: string | null) => OpenCodeClient;

const configEntriesSchema = z.array(z.object({
  path: z.string().optional(),
  info: z.object({ experimental: z.object({ mcp_skills: z.boolean().optional(), mcp_apps: z.boolean().optional() }).optional() }).optional(),
}));

const CONFIRM_DEADLINE_MS = 5_000;
const CONFIRM_POLL_MS = 100;
const IDLE_RETRY_MS = 15_000;
const IDLE_RETRY_LIMIT = 240;

const generations = new Map<ExperimentalConfigFlag, number>();

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const seesFlag = async (client: OpenCodeClient, configPath: string, flag: ExperimentalConfigFlag, enabled: boolean) => {
  const deadline = Date.now() + CONFIRM_DEADLINE_MS;
  while (Date.now() < deadline) {
    const entries = configEntriesSchema.safeParse(await client.config.get());
    if (entries.success && entries.data.find((entry) => entry.path === configPath)?.info?.experimental?.[flag] === enabled) return true;
    await pause(CONFIRM_POLL_MS);
  }
  return false;
};

const runningSessionDirectories = async (clientFor: ClientFor) => {
  const client = clientFor(null);
  const sessions = await Promise.all(Object.keys(await client.session.active()).map((sessionID) => client.session.get({ sessionID })));
  return new Set(sessions.map((session) => session.location.directory));
};

const hasLiveWork = async (client: OpenCodeClient, directory: string, running: ReadonlySet<string>) => {
  if (running.has(directory)) return true;
  const [permissions, forms, terminals] = await Promise.all([client.permission.request.list(), client.form.list(), client.pty.list()]);
  return permissions.data.length > 0 || forms.data.length > 0 || terminals.data.length > 0;
};

type FlagWrite = { configPath: string; flag: ExperimentalConfigFlag; enabled: boolean; generation: number };

const isCurrent = (write: FlagWrite) => generations.get(write.flag) === write.generation;

const rebuildWhenIdle = async (clientFor: ClientFor, directory: string, write: FlagWrite, attempt: number): Promise<void> => {
  if (!isCurrent(write) || attempt > IDLE_RETRY_LIMIT) return;
  const client = clientFor(directory);
  const ready = await seesFlag(client, write.configPath, write.flag, write.enabled) && !await hasLiveWork(client, directory, await runningSessionDirectories(clientFor));
  if (ready && isCurrent(write)) {
    await client.debug.location.evict({ location: { directory } });
    return;
  }
  setTimeout(() => {
    void rebuildWhenIdle(clientFor, directory, write, attempt + 1).catch(() => undefined);
  }, IDLE_RETRY_MS).unref?.();
};

export const applyExperimentalFlag = async (clientFor: ClientFor, configPath: string, flag: ExperimentalConfigFlag, enabled: boolean) => {
  const write = { configPath, flag, enabled, generation: (generations.get(flag) ?? 0) + 1 };
  generations.set(flag, write.generation);
  const locations = await clientFor(null).debug.location.list();
  await Promise.all(locations.map(({ directory }) => rebuildWhenIdle(clientFor, directory, write, 0)));
};
