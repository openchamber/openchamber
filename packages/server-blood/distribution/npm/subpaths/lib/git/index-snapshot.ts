import { binding } from '../../native.js';
import { literalPathspec } from './directory-entry.js';
import type { IndexEntrySnapshot } from '../../../contracts/lib/git/index-snapshot.js';
export type { IndexEntrySnapshot };
type API = typeof import('../../../contracts/lib/git/index-snapshot.js');
const snapshot = binding<(raw: string, paths: string[], head: boolean) => IndexEntrySnapshot>('git.indexSnapshot');
const input = binding<(entries: IndexEntrySnapshot['entries']) => string>('git.indexFeed');
const hits = binding<(raw: string, path: string, count: true) => number>('git.indexMode');
const unreadable = () => new Error('A staged path could not be read. Refresh git status and try again.');
async function read(git: Parameters<API['readIndexEntries']>[0], paths: string[], head: boolean) {
  if (paths.some(path => /[\0\ufffd]/.test(path))) throw unreadable();
  const args = head ? ['ls-tree', '-r', '-z', '--full-tree', 'HEAD'] : ['ls-files', '--stage', '-z'];
  if (paths.length <= 64) args.push('--', ...paths.map(literalPathspec));
  return snapshot(await git.raw(args), paths, head);
}
export const readIndexEntries: API['readIndexEntries'] = (git, paths) => read(git, paths, false);
export const readHeadEntries: API['readHeadEntries'] = (git, paths) => read(git, paths, true);
export const hasIndexEntry: API['hasIndexEntry'] = async (git, path) =>
  hits(await git.raw(['ls-files', '--stage', '-z', '--', literalPathspec(path)]), path, true) > 0;
export const assertReadableCommittedSide: API['assertReadableCommittedSide'] = async (git, path, error) => {
  const loss = path.indexOf('\ufffd');
  const target = loss < 0 ? path : path.slice(0, path.lastIndexOf('/', loss) + 1);
  const result = await git.raw(['ls-tree', '-r', '-z', '--full-tree', 'HEAD', '--', target ? literalPathspec(target) : '.'])
    .catch(async failure => {
      if ((await git.raw(['rev-parse', '--verify', '--quiet', 'HEAD'])).trim()) throw failure;
      await git.raw(['symbolic-ref', '-q', 'HEAD']);
      return '';
    });
  const count = hits(result, path, true);
  if (count > 1) throw unreadable();
  if (count && error !== undefined) throw error;
};
export const restoreIndexEntries: API['restoreIndexEntries'] = async (feed, { entries, absentPaths }) => {
  if (absentPaths.length) await feed(['update-index', '-z', '--force-remove', '--stdin'], `${absentPaths.join('\0')}\0`);
  if (entries.length) await feed(['update-index', '-z', '--index-info'], input(entries));
};
export const unstageIndexEntries: API['unstageIndexEntries'] = async (git, feed, { entries, absentPaths }) => {
  const head = await readHeadEntries(git, [...entries.map(row => row.path), ...absentPaths]);
  const absent = new Set(head.absentPaths);
  const unknown = absentPaths.find(path => absent.has(path));
  if (unknown !== undefined) throw new Error(`A staged path did not match any file known to git: ${unknown}. Refresh git status and try again.`);
  await restoreIndexEntries(feed, head);
};
