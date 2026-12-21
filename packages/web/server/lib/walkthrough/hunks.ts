import crypto from 'crypto';
import { parseDiffHeaderPaths, readGitName } from '../git/patch-paths.js';

export interface DiffHunk {
  id: string;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  added: number;
  deleted: number;
  patch: string;
  body: string;
}

export interface DiffFile {
  path: string;
  key: string;
  legacyPath: string | undefined;
  oldPath: string | null;
  status: 'added' | 'deleted' | 'renamed' | 'modified';
  binary: boolean;
  headerText: string;
  hunks: DiffHunk[];
}

interface PendingHunk extends Omit<DiffHunk, 'id' | 'patch' | 'body'> {
  lines: string[];
}

const isPatchText = (value: unknown): value is string => typeof value === 'string';

const FILE_HEADER = /^diff --git /;
const LEGACY_FILE_HEADER = /^diff --git (?:"?a\/(.+?)"?) (?:"?b\/(.+?)"?)$/;
const HUNK_HEADER = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(.*)$/;

const shortHash = (value: string) => crypto.createHash('sha1').update(value).digest('hex').slice(0, 8);

const shown = (side?: { name: string | null; key: string }) => (side ? side.name ?? `"${side.key}"` : '');

const renameSide = (lines: string[], marker: string) => {
  const line = lines.find((entry) => entry.startsWith(marker));
  return line === undefined ? undefined : readGitName(line.slice(marker.length));
};

const statusFromHeaderLines = (lines: string[]): DiffFile['status'] => {
  if (lines.some((line) => line.startsWith('new file mode'))) return 'added';
  if (lines.some((line) => line.startsWith('deleted file mode'))) return 'deleted';
  if (lines.some((line) => line.startsWith('rename from'))) return 'renamed';
  return 'modified';
};

const isBinaryHeader = (lines: string[]) => lines.some((line) => line.startsWith('Binary files ') || line.startsWith('GIT binary patch'));

export function parseDiffFiles(patch: string | undefined, scope = 'diff') {
  const text = isPatchText(patch) ? patch : '';
  if (!text.trim()) return { files: [] };

  const lines = text.split(/\r?\n/);
  const files: DiffFile[] = [];
  let current: (DiffFile & { hunkDigests: Map<string, number> }) | null = null;
  let headerLines: string[] = [];
  let hunk: PendingHunk | null = null;

  const closeHunk = () => {
    if (!current || !hunk) return;
    const body = hunk.lines.join('\n');
    const digest = shortHash(`${hunk.header}\n${body}`);
    const seen = current.hunkDigests.get(digest) ?? 0;
    current.hunkDigests.set(digest, seen + 1);
    const suffix = seen === 0 ? '' : `-${seen + 1}`;

    current.hunks.push({
      id: `${scope}:${current.key}:${digest}${suffix}`,
      header: hunk.header,
      oldStart: hunk.oldStart,
      oldLines: hunk.oldLines,
      newStart: hunk.newStart,
      newLines: hunk.newLines,
      added: hunk.added,
      deleted: hunk.deleted,
      patch: `${current.headerText}\n${hunk.header}\n${body}\n`,
      body,
    });
    hunk = null;
  };

  const finishHeader = () => {
    if (!current) return;
    current.status = statusFromHeaderLines(headerLines);
    current.headerText = headerLines.join('\n');
    const from = renameSide(headerLines, 'rename from ') ?? renameSide(headerLines, 'copy from ');
    const to = renameSide(headerLines, 'rename to ') ?? renameSide(headerLines, 'copy to ');
    if (!from || !to) return;
    Object.assign(current, { path: shown(to), key: to.key, oldPath: shown(from) });
  };

  const closeFile = () => {
    if (hunk) closeHunk();
    else finishHeader();
    if (!current) return;
    current.binary = current.binary || isBinaryHeader(headerLines);
    const { hunkDigests: _hunkDigests, ...file } = current;
    files.push(file);
    current = null;
  };

  for (const line of lines) {
    if (FILE_HEADER.test(line)) {
      closeFile();
      headerLines = [line];
      const paths = parseDiffHeaderPaths(line);
      current = {
        path: shown(paths?.to) || shown(paths?.from),
        key: paths?.to.key || paths?.from.key || '',
        legacyPath: LEGACY_FILE_HEADER.exec(line)?.[2],
        oldPath: paths && paths.from.key !== paths.to.key ? shown(paths.from) : null,
        status: 'modified',
        binary: false,
        headerText: line,
        hunks: [],
        hunkDigests: new Map(),
      };
      continue;
    }

    if (!current) continue;

    const hunkMatch = HUNK_HEADER.exec(line);
    if (hunkMatch) {
      if (hunk) closeHunk();
      else finishHeader();
      hunk = {
        header: line,
        oldStart: Number.parseInt(hunkMatch[1] ?? '', 10),
        oldLines: hunkMatch[2] === undefined ? 1 : Number.parseInt(hunkMatch[2], 10),
        newStart: Number.parseInt(hunkMatch[3] ?? '', 10),
        newLines: hunkMatch[4] === undefined ? 1 : Number.parseInt(hunkMatch[4], 10),
        added: 0,
        deleted: 0,
        lines: [],
      };
      continue;
    }

    if (!hunk) {
      headerLines.push(line);
      continue;
    }

    hunk.lines.push(line);
    if (line.startsWith('+')) hunk.added += 1;
    else if (line.startsWith('-')) hunk.deleted += 1;
  }

  closeFile();

  return {
    files: files.filter((file) => file.path),
  };
}

export function indexHunks(files: DiffFile[]) {
  const index = new Map<string, DiffHunk & Pick<DiffFile, 'path' | 'status'>>();
  for (const file of files) {
    for (const hunk of file.hunks) {
      index.set(hunk.id, { ...hunk, path: file.path, status: file.status });
    }
  }
  return index;
}

export function listHunkIds(files: DiffFile[]) {
  const ids: string[] = [];
  for (const file of files) {
    for (const hunk of file.hunks) ids.push(hunk.id);
  }
  return ids;
}
