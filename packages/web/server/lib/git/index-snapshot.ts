import { literalPathspec } from './directory-entry.js';

type RawGit = { raw: (args: string[]) => Promise<string> };
type FeedGit = (args: string[], input: string) => Promise<void>;

export type IndexEntrySnapshot = { entries: Array<{ mode: string; oid: string; path: string }>; absentPaths: string[] };

const PATHSPEC_LISTING_LIMIT = 64;
const UNREADABLE_STAGED_PATH = 'A staged path could not be read. Refresh git status and try again.';

const listRecords = async (git: RawGit, command: string[], repoPaths: string[]) => {
  if (repoPaths.some((repoPath) => repoPath.includes('\0') || repoPath.includes('\uFFFD'))) {
    throw new Error(UNREADABLE_STAGED_PATH);
  }
  const narrowed = repoPaths.length <= PATHSPEC_LISTING_LIMIT;
  const output = await git.raw(narrowed ? [...command, '--', ...repoPaths.map(literalPathspec)] : command);
  const wanted = narrowed ? null : new Set(repoPaths);
  const records: Array<{ fields: string[]; path: string }> = [];
  for (const record of output.split('\0')) {
    const tab = record.indexOf('\t');
    if (tab === -1) continue;
    const recordPath = record.slice(tab + 1);
    if (wanted && !wanted.has(recordPath)) continue;
    records.push({ fields: record.slice(0, tab).split(' '), path: recordPath });
  }
  return records;
};

const snapshotOf = (repoPaths: string[], entries: IndexEntrySnapshot['entries']): IndexEntrySnapshot => {
  const present = new Set(entries.map((entry) => entry.path));
  return { entries, absentPaths: repoPaths.filter((repoPath) => !present.has(repoPath)) };
};

export const readIndexEntries = async (git: RawGit, repoPaths: string[]): Promise<IndexEntrySnapshot> => {
  const entries = (await listRecords(git, ['ls-files', '--stage', '-z'], repoPaths)).map(({ fields, path }) => {
    const [mode = '', oid = '', stage] = fields;
    if (stage !== '0') {
      throw new Error('Resolve the merge conflicts before committing.');
    }
    return { mode, oid, path };
  });
  return snapshotOf(repoPaths, entries);
};

export const readHeadEntries = async (git: RawGit, repoPaths: string[]): Promise<IndexEntrySnapshot> => {
  const entries = (await listRecords(git, ['ls-tree', '-r', '-z', '--full-tree', 'HEAD'], repoPaths))
    .map(({ fields: [mode = '', , oid = ''], path }) => ({ mode, oid, path }));
  return snapshotOf(repoPaths, entries);
};

const recordPaths = (output: string) => output.split('\0').filter((record) => record.includes('\t')).map((record) => record.slice(record.indexOf('\t') + 1));

export const hasIndexEntry = async (git: RawGit, repoPath: string) =>
  recordPaths(await git.raw(['ls-files', '--stage', '-z', '--', literalPathspec(repoPath)])).includes(repoPath);

export const assertReadableCommittedSide = async (git: RawGit, committedPath: string, committedReadError?: Error) => {
  const lossy = committedPath.indexOf('\uFFFD');
  const scope = lossy === -1 ? committedPath : committedPath.slice(0, committedPath.lastIndexOf('/', lossy) + 1);
  const committed = await git.raw(['ls-tree', '-r', '-z', '--full-tree', 'HEAD', '--', scope ? literalPathspec(scope) : '.']).catch(async (error) => {
    if ((await git.raw(['rev-parse', '--verify', '--quiet', 'HEAD'])).trim()) throw error;
    await git.raw(['symbolic-ref', '-q', 'HEAD']);
    return '';
  });
  const committedNames = recordPaths(committed).filter((recordPath) => recordPath === committedPath).length;
  if (committedNames > 1) throw new Error(UNREADABLE_STAGED_PATH);
  if (committedReadError !== undefined && committedNames === 1) throw committedReadError;
};

export const unstageIndexEntries = async (git: RawGit, feedGit: FeedGit, staged: IndexEntrySnapshot) => {
  const head = await readHeadEntries(git, [...staged.entries.map((entry) => entry.path), ...staged.absentPaths]);
  const absentFromHead = new Set(head.absentPaths);
  const unknown = staged.absentPaths.filter((repoPath) => absentFromHead.has(repoPath));
  if (unknown.length > 0) {
    throw new Error(`A staged path did not match any file known to git: ${unknown[0]}. Refresh git status and try again.`);
  }
  await restoreIndexEntries(feedGit, head);
};

export const restoreIndexEntries = async (feedGit: FeedGit, snapshot: IndexEntrySnapshot) => {
  if (snapshot.absentPaths.length > 0) {
    await feedGit(['update-index', '-z', '--force-remove', '--stdin'], snapshot.absentPaths.map((repoPath) => `${repoPath}\0`).join(''));
  }
  if (snapshot.entries.length > 0) {
    await feedGit(['update-index', '-z', '--index-info'], snapshot.entries.map((entry) => `${entry.mode} ${entry.oid}\t${entry.path}\0`).join(''));
  }
};
