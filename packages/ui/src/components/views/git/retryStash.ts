import type { GitAPI } from '@/lib/api/types';
import { generateUuid } from '@/lib/uuid';
import type { InVisit } from './gitActionRuntime';

export type RetryStash = { pending: boolean; hash: string | undefined };

export const createRetryStash = (git: Pick<GitAPI, 'listGitStashes' | 'stashGitChanges' | 'applyGitStash' | 'dropGitStash'>, directory: string, operation: string, branchLabel: string, inVisit: InVisit) => {
  const message = `Auto-stash before ${operation} with ${branchLabel} [${generateUuid().slice(0, 8)}]`;
  let listed: Set<string> | undefined;
  const newStashesWithMessage = async () => (await inVisit(git.listGitStashes(directory).catch(() => null)))?.stashes.filter((entry) => !listed?.has(entry.hash) && entry.message.endsWith(`: ${message}`));
  return {
    async push(identify: boolean): Promise<RetryStash> {
      listed = new Set((await inVisit(git.listGitStashes(directory))).stashes.map((entry) => entry.hash));
      const pushed = await inVisit(git.stashGitChanges(directory, { message }));
      const found = identify ? await newStashesWithMessage() : undefined;
      return { pending: pushed.created, hash: found?.length === 1 ? found[0].hash : undefined };
    },
    mayHaveStashed: async () => listed !== undefined && (await newStashesWithMessage())?.length !== 0,
    async restore(hash: string): Promise<{ dropped: true } | { dropped: false; error: unknown }> {
      await inVisit(git.applyGitStash(directory, { ref: hash }));
      try {
        await inVisit(git.dropGitStash(directory, { ref: hash }));
        return { dropped: true };
      } catch (error) {
        return { dropped: false, error };
      }
    },
  };
};
