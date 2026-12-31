import { z } from 'zod';
import { binding } from '../../native.js';
import type { InsideSpaceTaskNamingOptions } from '../../../contracts/lib/spaces/task-title.js';
import { readSpaceSettingFile, writeSpaceSettingFile } from './space-setting-file.js';

export const SPACE_TASK_TITLE_EVENT = 'openchamber:space-task-title.updated';
export const SPACE_TASK_TITLE_ROUTE = '/api/openchamber/space-task-title';
export const spaceTaskTitleSchema = z.object({ title: z.string().min(1).max(120), by: z.enum(['user', 'agent']) });
const fileSchema = z.object({ title: z.string().max(120) });
export const sanitizeSpaceTaskTitle = binding<(value: unknown) => string>('spaces.placeTitle');
const choose = binding<(stored: string, proposed: string) => {
  named: boolean; task: string; title: string; reason?: string;
}>('spaces.nameTask');

export function createInsideSpaceTaskNaming({ agentFile, userFile, announce }: InsideSpaceTaskNamingOptions) {
  const readTitle = async (file: string) => sanitizeSpaceTaskTitle((await readSpaceSettingFile(file, fileSchema))?.title);
  const read = async () => ({ title: await readTitle(agentFile) });
  let queue: Promise<unknown> = Promise.resolve();
  function name(directory: string, raw: string) {
    const write = queue.then(async () => {
      const spaceId = /^\/spaces\/([0-9a-f]{12})(?:\/|$)/.exec(directory)?.[1];
      if (!spaceId) return null;
      const choice = choose(await readTitle(userFile), sanitizeSpaceTaskTitle(raw));
      if (choice.named) {
        await writeSpaceSettingFile(agentFile, { title: choice.title }, fileSchema);
        announce({ type: SPACE_TASK_TITLE_EVENT, properties: { spaceId, title: choice.title } });
      }
      return choice;
    });
    queue = write.catch(() => undefined);
    return write;
  }
  return { read, name };
}
