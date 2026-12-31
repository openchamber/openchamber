import { randomUUID } from 'node:crypto';
import { mkdir, realpath, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { binding } from '../../native.js';
import { createProjectIdFromPath } from '../projects/project-id.js';
import { asNonEmptyString } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/scheduled-tasks/chats-scope.js';

export const CHATS_SCOPE_PUBLIC_ID = 'openchamber:chats';
const defaults = binding<(doc: Parameters<typeof API.readChatsDefaults>[0], trim: typeof asNonEmptyString) =>
  ReturnType<typeof API.readChatsDefaults>>('tasks.defaults');
export const readChatsDefaults: typeof API.readChatsDefaults = doc => defaults(doc, asNonEmptyString);
async function follow(root: string) {
  const suffix = [];
  let dir = root;
  for (;;) {
    try { return path.join(await realpath(dir), ...suffix); } catch {
      const parent = path.dirname(dir);
      if (parent === dir) return root;
      suffix.unshift(path.basename(dir));
      dir = parent;
    }
  }
}
function under(root: string, dir: string) {
  const relative = path.relative(root, path.resolve(dir));
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}
export const createChatsScope: typeof API.createChatsScope = directory => {
  const root = path.resolve(directory);
  const id = createProjectIdFromPath(root);
  let actual = root;
  const refreshRealRoot = async () => (actual = await follow(root));
  void refreshRealRoot();
  return {
    root, id, refreshRealRoot,
    contains: dir => under(root, dir) || (actual !== root && under(actual, dir)),
    toPublicID: key => key === id ? CHATS_SCOPE_PUBLIC_ID : key,
    toStorageID: key => key === CHATS_SCOPE_PUBLIC_ID ? id : key,
    async createChatDirectory(now = new Date()) {
      const date = [now.getFullYear(), ...[now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0'))].join('-');
      const target = path.join(root, date, `session-${randomUUID()}`);
      await mkdir(target, { recursive: true });
      return target;
    },
    discardChatDirectory: dir => rmdir(dir).catch(() => undefined),
  };
};
