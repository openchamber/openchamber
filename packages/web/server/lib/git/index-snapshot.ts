import { literalPathspec } from './directory-entry.js';

type RawGit = { raw: (args: string[]) => Promise<string> };
type FeedGit = (args: string[], input: string) => Promise<void>;

export type IndexEntrySnapshot = { entries: Array<{ mode: string; oid: string; path: string }>; absentPaths: string[] };

export const readIndexEntries = async (git: RawGit, repoPaths: string[]): Promise<IndexEntrySnapshot> => {
  const output = await git.raw(['ls-files', '--stage', '-z', '--', ...repoPaths.map(literalPathspec)]);
  const entries: IndexEntrySnapshot['entries'] = [];
  for (const record of output.split('\0')) {
    const tab = record.indexOf('\t');
    if (tab === -1) continue;
    const [mode = '', oid = '', stage] = record.slice(0, tab).split(' ');
    if (stage !== '0') {
      throw new Error('Resolve the merge conflicts before committing.');
    }
    entries.push({ mode, oid, path: record.slice(tab + 1) });
  }
  const present = new Set(entries.map((entry) => entry.path));
  return { entries, absentPaths: repoPaths.filter((repoPath) => !present.has(repoPath)) };
};

export const restoreIndexEntries = async (feedGit: FeedGit, snapshot: IndexEntrySnapshot) => {
  if (snapshot.absentPaths.length > 0) {
    await feedGit(['update-index', '-z', '--force-remove', '--stdin'], snapshot.absentPaths.map((repoPath) => `${repoPath}\0`).join(''));
  }
  if (snapshot.entries.length > 0) {
    await feedGit(['update-index', '-z', '--index-info'], snapshot.entries.map((entry) => `${entry.mode} ${entry.oid}\t${entry.path}\0`).join(''));
  }
};
