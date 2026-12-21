import fs from 'fs';
import path from 'path';
import { z } from 'zod';

import type { JsonValue } from '@openchamber/sdk';
import type { WaitArgs } from './wake-message.js';

const FILE_NAME = 'extension-waits.json';
const FILE_VERSION = 1;

export const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{4,128}$/);
const argsSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]));
const waitSchema = z.object({
  id: z.string().regex(/^wait_[A-Za-z0-9-]{8,64}$/),
  sessionID: sessionIdSchema,
  directory: z.string().min(1).nullable(),
  guestId: z.string().min(1).nullable(),
  extensionName: z.string().min(1).nullable().catch(null),
  type: z.string().min(1),
  title: z.string().min(1),
  label: z.string().min(1).nullable(),
  args: argsSchema,
  state: z.unknown(),
  startedAt: z.number().finite().nonnegative(),
  nextCheckAt: z.number().finite().nonnegative(),
  failingSince: z.number().finite().nonnegative().nullable().catch(null),
  wake: z.object({
    outcome: z.enum(['fired', 'ended']),
    summary: z.string().min(1),
    messageID: z.string().nullable(),
  }).nullable(),
});
const storedFileSchema = z.object({ revision: z.number().int().nonnegative().optional(), savedAt: z.number().nonnegative().optional(), waits: z.array(z.unknown()) });
const errorCodeSchema = z.object({ code: z.string() });

export type Wait = Omit<z.output<typeof waitSchema>, 'args'> & { args: WaitArgs };

export const parse = <S extends z.ZodType>(schema: S, value: Parameters<S['safeParse']>[0]): z.output<S> | null => {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const parseJson = (text: string): JsonValue | undefined => {
  try {
    const value: JsonValue = JSON.parse(text);
    return value;
  } catch {
    return undefined;
  }
};

const resumeFailureWindow = (wait: Wait, savedAt: number | undefined, loadedAt: number) => {
  if (wait.failingSince === null) return;
  const elapsed = Math.max(0, (savedAt ?? wait.failingSince) - wait.failingSince);
  wait.failingSince = Math.max(0, loadedAt - elapsed);
};

export function createWaitFile({ dataDir, now, warn }: { dataDir: string; now: () => number; warn: (message: string) => void }) {
  const filePath = path.join(dataDir, FILE_NAME);

  const read = async (): Promise<{ waits: Wait[]; revision: number }> => {
    let raw;
    try {
      raw = await fs.promises.readFile(filePath, 'utf8');
    } catch (error) {
      if (parse(errorCodeSchema, error)?.code === 'ENOENT') return { waits: [], revision: 0 };
      throw error;
    }
    const stored = parse(storedFileSchema, parseJson(raw));
    if (!stored) {
      const backup = `${filePath}.corrupt-${now()}`;
      await fs.promises.rename(filePath, backup).catch(() => undefined);
      warn(`[extension-waits] file was unreadable and moved to ${backup}`);
      return { waits: [], revision: 0 };
    }
    const waits = stored.waits.map((value) => parse(waitSchema, value)).filter((wait) => wait !== null);
    const loadedAt = now();
    for (const wait of waits) resumeFailureWindow(wait, stored.savedAt, loadedAt);
    return { waits, revision: stored.revision ?? 0 };
  };

  const write = async (waits: Wait[], revision: number) => {
    const payload = JSON.stringify({ version: FILE_VERSION, revision, savedAt: now(), waits });
    await fs.promises.mkdir(dataDir, { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
    await fs.promises.rename(tmpPath, filePath);
  };

  return { read, write };
}
