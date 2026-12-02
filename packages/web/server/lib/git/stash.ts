import type { SimpleGit } from 'simple-git';
import { isGitString } from './input-guards.js';

type OpenRepository = (directory: string) => Promise<{ git: Pick<SimpleGit, 'raw'> }>;

const STASH_COMMIT_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const STASH_POSITION = /^stash@\{\d+\}$/;
const FIELD_SEPARATOR = '\x1f';

type StashOptions = { ref?: unknown };

const requestedRef = ({ ref }: StashOptions) => {
  if (ref === undefined) return 'stash@{0}';
  const trimmed = isGitString(ref) ? ref.trim() : '';
  if (!STASH_POSITION.test(trimmed) && !STASH_COMMIT_HASH.test(trimmed)) {
    throw Object.assign(new Error('Invalid stash reference'), { statusCode: 400 });
  }
  return trimmed;
};

export function createStashOperations(openRepository: OpenRepository) {
  async function listStashes(directory: string) {
    const { git } = await openRepository(directory);
    const output = await git.raw(['stash', 'list', '--format=%gd%x1f%H%x1f%cr%x1f%gs']);
    return String(output || '')
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => {
        const [ref = '', hash = '', relativeTime = '', ...messageParts] = line.split(FIELD_SEPARATOR);
        return { ref: ref.trim(), message: messageParts.join(FIELD_SEPARATOR).trim(), relativeTime, hash };
      })
      .filter((entry) => entry.ref);
  }

  async function currentPosition(directory: string, ref: string) {
    if (!STASH_COMMIT_HASH.test(ref)) return ref;
    const [entry, ...others] = (await listStashes(directory)).filter((stash) => stash.hash === ref);
    if (!entry) throw new Error('This stash is no longer in the list');
    if (others.length) throw new Error('This stash is listed more than once; use git to pick the entry');
    return entry.ref;
  }

  async function stashApply(directory: string, options: StashOptions = {}) {
    const { git } = await openRepository(directory);
    const ref = requestedRef(options);
    await git.raw(['stash', 'apply', '--index', ref]).catch(async () => {
      await git.raw(['stash', 'apply', ref]);
    });
    return { success: true, ref };
  }

  async function stashDrop(directory: string, options: StashOptions = {}) {
    const { git } = await openRepository(directory);
    const ref = requestedRef(options);
    await git.raw(['stash', 'drop', await currentPosition(directory, ref)]);
    return { success: true, ref };
  }

  async function stashPop(directory: string, options: StashOptions = {}) {
    const ref = requestedRef(options);
    await currentPosition(directory, ref);
    await stashApply(directory, { ref });
    await stashDrop(directory, { ref });
    return { success: true, ref };
  }

  return { listStashes, stashApply, stashDrop, stashPop };
}
