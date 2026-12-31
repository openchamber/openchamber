import { z } from 'zod';
import { binding } from '../../native.js';
import { directoryExists } from './reachable-disk.js';
import { readGitConfigValue, runGitCommand, setWorktreeTaskTitle, toTaskTitle, writeGitConfigValue } from './service.js';

type Tasks = typeof import('../../../contracts/lib/git/task-title-session.js');
const linked = binding<(output: string) => string | null>('git.linkedTitle');
export const setLinkedTaskTitle: Tasks['setLinkedTaskTitle'] = async (directory, { title, by, session }) => {
  const task = await setWorktreeTaskTitle(directory, { title, by });
  if (task.applied && session && by === 'agent') {
    await writeGitConfigValue(directory, `branch.${task.branch}.openchamberTitleSession`, `${session} ${task.title}`);
  }
  return task;
};
export const followSessionTaskTitle: Tasks['followSessionTaskTitle'] = async (directory, session, title) => {
  if (!session || !toTaskTitle(title) || !await directoryExists(directory)) return null;
  const result = await runGitCommand(directory, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--abbrev-ref', 'HEAD']);
  const key = result.success && linked(result.stdout);
  if (!key) return null;
  const last = await readGitConfigValue(directory, key);
  const current = toTaskTitle(await readGitConfigValue(directory, key.replace(/openchamberTitleSession$/, 'description')));
  return current && last === `${session} ${current}` ? setLinkedTaskTitle(directory, { by: 'agent', session, title }) : null;
};
const change = z.object({
  type: z.literal('session.updated'),
  properties: z.object({ info: z.object({ id: z.string().min(1), title: z.string() }) }),
});
let queue = Promise.resolve();
export const followRenamedSession: Tasks['followRenamedSession'] = (event, read) => {
  const id = change.safeParse(event).data?.properties.info.id;
  if (!id) return;
  queue = queue.then(async () => {
    const { location, title } = await read(id);
    if (location.directory && title) await followSessionTaskTitle(location.directory, id, title);
  }).catch(error => console.warn('Failed to carry a session rename into its worktree task:', error instanceof Error ? error.message : String(error)));
};
