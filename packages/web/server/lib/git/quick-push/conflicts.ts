import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { getRepositoryRoot, runGitCommand, withGitIndexMutationQueue } from '../service.js';
import {
  QuickPushConflictError,
  type QuickPushConflictBlock,
  type QuickPushConflictChangeKind,
  type QuickPushConflictFileDetail,
  type QuickPushConflictFileEntry,
  type QuickPushConflictResolution,
  type QuickPushConflictState,
  type QuickPushGitOperation,
} from './types.js';

const DEFAULT_MAX_CONTENT_BYTES = 50 * 1024 * 1024;

type QuickPushPreviewBlock = Omit<QuickPushConflictBlock, 'oursStartLine' | 'baseStartLine' | 'theirsStartLine'>;

interface QuickPushConflictPreview {
  previewText: string;
  previewBlocks: QuickPushPreviewBlock[];
}

interface NodeErrorLike {
  code?: string;
}

const hasNodeErrorCode = (value: unknown): value is NodeErrorLike => value !== null && value !== undefined;

const contentTooLargeError = (label: string, options?: ErrorOptions): QuickPushConflictError => (
  new QuickPushConflictError('CONTENT_TOO_LARGE', `File content exceeds the content limit${label ? ` (${label})` : ''}`, options)
);

const maxContentBytesOf = (options: { maxContentBytes?: number }): number => (
  Number.isFinite(options.maxContentBytes) && Number(options.maxContentBytes) > 0
    ? Number(options.maxContentBytes)
    : DEFAULT_MAX_CONTENT_BYTES
);

export interface QuickPushOperationSnapshot {
  operation: QuickPushGitOperation | null;
  headInfo: string;
  refSha: string;
}

export interface QuickPushConflictFileDetailOptions {
  maxContentBytes?: number;
}

const isMissingRefExit = (exitCode: number | null): boolean => exitCode === 1;

const toRepoPath = (value: string): string => value.replace(/\\/g, '/');

const readOptionalRef = async (directory: string, ref: string): Promise<string> => {
  const result = await runGitCommand(directory, ['rev-parse', '--verify', '--quiet', ref]);
  if (result.success) return result.stdout.trim();
  if (isMissingRefExit(result.exitCode)) return '';
  throw new QuickPushConflictError('READ_FAILED', result.message || `Failed to read ${ref}`);
};

const gitPathExists = async (directory: string, gitPath: string): Promise<boolean> => {
  const result = await runGitCommand(directory, ['rev-parse', '--path-format=absolute', '--git-path', gitPath]);
  if (!result.success) {
    throw new QuickPushConflictError('READ_FAILED', result.message || `Failed to resolve ${gitPath}`);
  }
  const absolutePath = result.stdout.trim();
  if (!absolutePath) return false;
  try {
    await fs.stat(absolutePath);
    return true;
  } catch (error) {
    if (hasNodeErrorCode(error) && error.code === 'ENOENT') return false;
    throw error;
  }
};

export const readQuickPushOperation = async (directory: string): Promise<QuickPushOperationSnapshot> => {
  const mergeHead = await readOptionalRef(directory, 'MERGE_HEAD');
  if (mergeHead) {
    return { operation: 'merge', headInfo: `MERGE_HEAD: ${mergeHead}`, refSha: mergeHead };
  }

  const cherryPickHead = await readOptionalRef(directory, 'CHERRY_PICK_HEAD');
  if (cherryPickHead) {
    return { operation: 'cherry-pick', headInfo: `CHERRY_PICK_HEAD: ${cherryPickHead}`, refSha: cherryPickHead };
  }

  const revertHead = await readOptionalRef(directory, 'REVERT_HEAD');
  if (revertHead) {
    return { operation: 'revert', headInfo: `REVERT_HEAD: ${revertHead}`, refSha: revertHead };
  }

  const rebaseInProgress = await gitPathExists(directory, 'rebase-merge')
    || await gitPathExists(directory, 'rebase-apply');
  if (rebaseInProgress) {
    const rebaseHead = await readOptionalRef(directory, 'REBASE_HEAD');
    return { operation: 'rebase', headInfo: rebaseHead ? `REBASE_HEAD: ${rebaseHead}` : '', refSha: rebaseHead };
  }

  return { operation: null, headInfo: '', refSha: '' };
};

interface ConflictStageEntry {
  path: string;
  stage: number;
}

const parseStageEntries = (stdout: string): ConflictStageEntry[] => {
  const entries: ConflictStageEntry[] = [];
  for (const record of String(stdout || '').split('\0')) {
    if (!record) continue;
    const tabIndex = record.indexOf('\t');
    if (tabIndex === -1) continue;
    const meta = record.slice(0, tabIndex).split(/\s+/);
    if (meta.length < 3) continue;
    const stage = Number(meta[2]);
    if (!Number.isInteger(stage)) continue;
    entries.push({ stage, path: toRepoPath(record.slice(tabIndex + 1)) });
  }
  return entries;
};

const readStageEntries = async (directory: string): Promise<ConflictStageEntry[]> => {
  const result = await runGitCommand(directory, ['--literal-pathspecs', 'ls-files', '-u', '-z']);
  if (!result.success) {
    throw new QuickPushConflictError('READ_FAILED', result.message || 'Failed to list unmerged stages');
  }
  return parseStageEntries(result.stdout);
};

export const readQuickPushConflictFiles = async (directory: string): Promise<string[]> => {
  const entries = await readStageEntries(directory);
  return Array.from(new Set(entries.map((entry) => entry.path))).sort((left, right) => left.localeCompare(right));
};

const listConflictStageNumbers = async (repoRoot: string, repoPath: string): Promise<Set<number>> => {
  const result = await runGitCommand(repoRoot, ['--literal-pathspecs', 'ls-files', '-u', '-z', '--', repoPath]);
  if (!result.success) {
    throw new QuickPushConflictError('READ_FAILED', result.message || `Failed to list conflict stages for ${repoPath}`);
  }
  return new Set(parseStageEntries(result.stdout).filter((entry) => entry.path === repoPath).map((entry) => entry.stage));
};

const resolveConflictFileStatus = (
  stages: Set<number>,
  hasBase: boolean,
): Pick<QuickPushConflictFileEntry, 'local' | 'remote'> => {
  if (stages.has(2) && stages.has(3)) {
    const label: QuickPushConflictChangeKind = hasBase ? 'modified' : 'added';
    return { local: label, remote: label };
  }
  if (stages.has(2)) {
    return { local: hasBase ? 'modified' : 'added', remote: 'deleted' };
  }
  if (stages.has(3)) {
    return { local: 'deleted', remote: hasBase ? 'modified' : 'added' };
  }
  return { local: 'deleted', remote: 'deleted' };
};

const resolveRefName = async (repoRoot: string, ref: string): Promise<string> => {
  const result = await runGitCommand(repoRoot, ['name-rev', '--name-only', ref]);
  const raw = result.success ? result.stdout.trim() : '';
  return raw
    .replace(/^refs\/heads\//, '')
    .replace(/^refs\/remotes\//, '')
    .replace(/^remotes\//, '');
};

export const getQuickPushConflictState = async (
  directory: string,
): Promise<QuickPushConflictState> => {
  const repoRoot = await getRepositoryRoot(directory);
  const entries = await readStageEntries(repoRoot);

  const stagesByPath = new Map<string, Set<number>>();
  for (const entry of entries) {
    const stages = stagesByPath.get(entry.path) ?? new Set<number>();
    stages.add(entry.stage);
    stagesByPath.set(entry.path, stages);
  }

  const files: QuickPushConflictFileEntry[] = Array.from(stagesByPath.entries())
    .map(([filePath, stages]) => ({
      path: filePath,
      ...resolveConflictFileStatus(stages, stages.has(1)),
      isBinary: false,
      resolved: false,
    }))
    .sort((left, right) => left.path.localeCompare(right.path));

  const operationSnapshot = await readQuickPushOperation(repoRoot);
  const target = await runGitCommand(repoRoot, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const targetBranch = target.success && target.stdout.trim() ? target.stdout.trim() : 'HEAD';
  const sourceBranch = operationSnapshot.refSha
    ? await resolveRefName(repoRoot, operationSnapshot.refSha)
    : '';

  return {
    operation: operationSnapshot.operation,
    sourceBranch,
    targetBranch,
    headInfo: operationSnapshot.headInfo,
    files,
  };
};

const normalizeConflictPath = async (
  directory: string,
  filePath: string,
): Promise<{ repoRoot: string; repoPath: string }> => {
  const raw = String(filePath || '').trim();
  if (!raw) {
    throw new QuickPushConflictError('INVALID_PATH', 'A conflict file path is required');
  }
  const repoRoot = await getRepositoryRoot(directory);
  const absolutePath = path.resolve(repoRoot, raw);
  const relative = path.relative(repoRoot, absolutePath);
  const firstSegment = relative.split(path.sep)[0];
  if (!relative || firstSegment === '..' || path.isAbsolute(relative)) {
    throw new QuickPushConflictError('INVALID_PATH', `Path is outside repository: ${raw}`);
  }
  return { repoRoot, repoPath: toRepoPath(relative) };
};

const readStageContent = async (
  repoRoot: string,
  stage: number,
  repoPath: string,
  maxContentBytes: number,
): Promise<{ exists: boolean; text: string }> => {
  const result = await runGitCommand(
    repoRoot,
    ['show', `:${stage}:${repoPath}`],
    { maxBuffer: maxContentBytes },
  );
  if (result.maxBufferExceeded) {
    throw contentTooLargeError(`conflict stage ${stage}: ${repoPath}`);
  }
  if (!result.success) {
    throw new QuickPushConflictError('READ_FAILED', result.message || `Failed to read conflict stage ${stage} of ${repoPath}`);
  }
  return { exists: true, text: String(result.stdout || '') };
};

const readFileAtRef = async (
  repoRoot: string,
  ref: string,
  repoPath: string,
  maxContentBytes: number,
): Promise<{ exists: boolean; text: string }> => {
  const result = await runGitCommand(
    repoRoot,
    ['show', `${ref}:${repoPath}`],
    { maxBuffer: maxContentBytes },
  );
  if (result.maxBufferExceeded) {
    throw contentTooLargeError(`${ref}:${repoPath}`);
  }
  if (!result.success) {
    return { exists: false, text: '' };
  }
  return { exists: true, text: String(result.stdout || '') };
};

interface ConflictMarkerLabels {
  ours?: string;
  base?: string;
  theirs?: string;
}

const markerLine = (line: string, marker: string, label: string | undefined): boolean => {
  if (!line.startsWith(marker)) return false;
  const rest = line.slice(marker.length).trim();
  return label === undefined || rest === label;
};

const parseConflictMarkerBlocks = (text: string, labels: ConflictMarkerLabels = {}): QuickPushPreviewBlock[] => {
  const lines = String(text || '').split('\n');
  const blocks: QuickPushPreviewBlock[] = [];
  let cursor = 0;

  while (cursor < lines.length) {
    const currentLine = lines[cursor];
    if (currentLine === undefined || !markerLine(currentLine, '<<<<<<<', labels.ours)) {
      cursor += 1;
      continue;
    }

    const startLine = cursor + 1;
    const oursLines: string[] = [];
    const baseLines: string[] = [];
    const theirsLines: string[] = [];
    let section = 'ours';
    let endLine = 0;

    for (let index = cursor + 1; index < lines.length; index += 1) {
      const line = lines[index];
      if (line === undefined) continue;
      if (markerLine(line, '>>>>>>>', labels.theirs)) {
        endLine = index + 1;
        break;
      }
      if (markerLine(line, '|||||||', labels.base)) {
        section = 'base';
        continue;
      }
      if (/^=======\s*$/.test(line)) {
        section = 'theirs';
        continue;
      }
      if (section === 'ours') oursLines.push(line);
      else if (section === 'base') baseLines.push(line);
      else theirsLines.push(line);
    }

    if (!endLine) break;

    blocks.push({
      startLine,
      endLine,
      oursText: oursLines.join('\n'),
      baseText: baseLines.join('\n'),
      theirsText: theirsLines.join('\n'),
    });
    cursor = endLine;
  }

  return blocks;
};

const normalizeConflictLine = (line: string): string => line.replace(/\r$/, '').replace(/\s+$/, '');

const findBlockLine = (fileLines: string[], blockLines: string[]): number => {
  for (let index = 0; index <= fileLines.length - blockLines.length; index += 1) {
    let matched = true;
    for (let offset = 0; offset < blockLines.length; offset += 1) {
      if (fileLines[index + offset] !== blockLines[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) return index + 1;
  }
  return 0;
};

const findConflictBlockLineInFile = (fileText: string, blockText: string): number => {
  if (!blockText) return 0;
  const fileLines = String(fileText || '').split('\n');
  const blockLines = blockText.split('\n');
  while (blockLines.length > 0 && blockLines[0] === '') blockLines.shift();
  while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') blockLines.pop();
  if (blockLines.length === 0) return 0;

  const exact = findBlockLine(fileLines, blockLines);
  if (exact > 0) return exact;
  return findBlockLine(fileLines.map(normalizeConflictLine), blockLines.map(normalizeConflictLine));
};

const splitBlockTextLines = (text: string): string[] => (
  String(text || '').length === 0 ? [] : String(text).split('\n')
);

const appendLines = (target: string[], source: string[]): void => {
  for (let index = 0; index < source.length; index += 1) {
    const line = source[index];
    if (line !== undefined) target.push(line);
  }
};

const buildConflictPreview = (
  mergedText: string,
  blocks: QuickPushPreviewBlock[],
): QuickPushConflictPreview => {
  const lines = String(mergedText || '').split('\n');
  const previewLines: string[] = [];
  const previewBlocks: QuickPushPreviewBlock[] = [];
  let cursor = 0;

  for (const block of blocks) {
    appendLines(previewLines, lines.slice(cursor, block.startLine - 1));
    const baseLines = splitBlockTextLines(block.baseText);
    const startLine = previewLines.length + 1;
    appendLines(previewLines, baseLines);
    previewBlocks.push({
      ...block,
      startLine,
      endLine: startLine + baseLines.length - 1,
    });
    cursor = block.endLine;
  }
  appendLines(previewLines, lines.slice(cursor));

  return { previewText: previewLines.join('\n'), previewBlocks };
};

const runThreeWayMergeFile = async (
  repoRoot: string,
  oursText: string,
  baseText: string,
  theirsText: string,
  maxContentBytes: number,
): Promise<string | null> => {
  let tempDir = '';
  try {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-quick-push-merge-'));
    const oursPath = path.join(tempDir, 'ours');
    const basePath = path.join(tempDir, 'base');
    const theirsPath = path.join(tempDir, 'theirs');
    await Promise.all([
      fs.writeFile(oursPath, oursText, 'utf8'),
      fs.writeFile(basePath, baseText, 'utf8'),
      fs.writeFile(theirsPath, theirsText, 'utf8'),
    ]);
    const result = await runGitCommand(repoRoot, [
      'merge-file', '-p', '--diff3',
      '-L', 'ours', '-L', 'base', '-L', 'theirs',
      oursPath, basePath, theirsPath,
    ], { maxBuffer: maxContentBytes });
    if (result.maxBufferExceeded) {
      throw contentTooLargeError('merge preview');
    }
    if (result.exitCode !== null && result.exitCode >= 128) return null;
    if (!result.success && result.exitCode === null) return null;
    return String(result.stdout || '');
  } catch (error) {
    if (error instanceof QuickPushConflictError) throw error;
    return null;
  } finally {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
};

const isConflictMarkerLine = (line: string): boolean => (
  /^<<<<<<<(?:\s|$)/.test(line) || /^>>>>>>>(?:\s|$)/.test(line)
);

const EMPTY_LINES: ReadonlySet<string> = new Set();

const hasConflictMarkers = (
  text: string,
  literalLines: ReadonlySet<string> = EMPTY_LINES,
): boolean => String(text || '')
  .split(/\r?\n/)
  .map(normalizeConflictLine)
  .some((line) => isConflictMarkerLine(line) && !literalLines.has(line));

const readWorkingTreeResult = async (
  absolutePath: string,
  maxContentBytes: number,
): Promise<{ isBinary: boolean; resultText: string }> => {
  try {
    const stat = await fs.stat(absolutePath);
    if (stat.size > maxContentBytes) {
      throw contentTooLargeError(`working tree: ${absolutePath}`);
    }
    const buffer = await fs.readFile(absolutePath);
    if (buffer.indexOf(0) !== -1) {
      return { isBinary: true, resultText: '' };
    }
    return { isBinary: false, resultText: buffer.toString('utf8') };
  } catch (error) {
    if (error instanceof QuickPushConflictError) throw error;
    if (hasNodeErrorCode(error) && error.code === 'ENOENT') return { isBinary: false, resultText: '' };
    throw new QuickPushConflictError('READ_FAILED', 'Failed to read the merge result from the working tree', { cause: error });
  }
};

export const getQuickPushConflictFileDetail = async (
  directory: string,
  filePath: string,
  options: QuickPushConflictFileDetailOptions = {},
): Promise<QuickPushConflictFileDetail> => {
  const maxContentBytes = maxContentBytesOf(options);
  const { repoRoot, repoPath } = await normalizeConflictPath(directory, filePath);

  const stageNumbers = await listConflictStageNumbers(repoRoot, repoPath);
  const readStage = async (stage: number) => (
    stageNumbers.has(stage)
      ? readStageContent(repoRoot, stage, repoPath, maxContentBytes)
      : { exists: false, text: '' }
  );
  const [base, unmergedOurs, unmergedTheirs] = await Promise.all([
    readStage(1),
    readStage(2),
    readStage(3),
  ]);
  let ours = unmergedOurs;
  let theirs = unmergedTheirs;

  const working = await readWorkingTreeResult(path.join(repoRoot, repoPath), maxContentBytes);
  let isBinary = working.isBinary;
  let resultText = working.resultText;

  const hasUnmergedStages = base.exists || ours.exists || theirs.exists;
  if (!hasUnmergedStages) {
    const mergeHead = await readOptionalRef(repoRoot, 'MERGE_HEAD');
    if (mergeHead) {
      const [headSide, mergeSide] = await Promise.all([
        readFileAtRef(repoRoot, 'HEAD', repoPath, maxContentBytes),
        readFileAtRef(repoRoot, 'MERGE_HEAD', repoPath, maxContentBytes),
      ]);
      ours = headSide;
      theirs = mergeSide;
    }
  }

  if (!isBinary) {
    isBinary = base.text.includes('\u0000') || ours.text.includes('\u0000') || theirs.text.includes('\u0000');
  }

  const mergedText = isBinary || !hasUnmergedStages
    ? null
    : await runThreeWayMergeFile(repoRoot, ours.text, base.text, theirs.text, maxContentBytes);

  let previewText = '';
  let blocks: QuickPushConflictBlock[] = [];

  if (!isBinary && mergedText !== null) {
    const preview = buildConflictPreview(mergedText, parseConflictMarkerBlocks(mergedText, {
      ours: 'ours',
      base: 'base',
      theirs: 'theirs',
    }));
    previewText = preview.previewText;
    blocks = preview.previewBlocks.map((block) => ({
      ...block,
      baseStartLine: findConflictBlockLineInFile(base.text, block.baseText),
      oursStartLine: findConflictBlockLineInFile(ours.text, block.oursText),
      theirsStartLine: findConflictBlockLineInFile(theirs.text, block.theirsText),
    }));
  } else if (!isBinary) {
    previewText = resultText;
    blocks = parseConflictMarkerBlocks(resultText).map((block) => ({
      ...block,
      baseStartLine: 0,
      oursStartLine: findConflictBlockLineInFile(ours.text, block.oursText),
      theirsStartLine: findConflictBlockLineInFile(theirs.text, block.theirsText),
    }));
  }

  if (isBinary) {
    resultText = '';
  }

  return {
    path: repoPath,
    isBinary,
    resultText,
    previewText,
    baseText: isBinary ? '' : base.text,
    oursText: isBinary ? '' : ours.text,
    theirsText: isBinary ? '' : theirs.text,
    baseExists: base.exists,
    oursExists: ours.exists,
    theirsExists: theirs.exists,
    hasUnmergedStages,
    blocks,
  };
};

const isPathTrackedInIndex = async (repoRoot: string, repoPath: string): Promise<boolean> => {
  const result = await runGitCommand(repoRoot, ['--literal-pathspecs', 'ls-files', '--', repoPath]);
  return result.success && result.stdout.trim().length > 0;
};

const deleteConflictPath = async (repoRoot: string, repoPath: string): Promise<void> => {
  const removed = await runGitCommand(repoRoot, ['rm', '-f', '--', repoPath]);
  const staged = await runGitCommand(repoRoot, ['add', '-A', '--', repoPath]);
  const [unmerged, tracked] = await Promise.all([
    runGitCommand(repoRoot, ['--literal-pathspecs', 'ls-files', '-u', '-z', '--', repoPath]),
    runGitCommand(repoRoot, ['--literal-pathspecs', 'ls-files', '--', repoPath]),
  ]);
  const stillUnmerged = !unmerged.success || String(unmerged.stdout || '').length > 0;
  const stillTracked = !tracked.success || String(tracked.stdout || '').trim().length > 0;
  if (stillUnmerged || stillTracked) {
    const detail = (staged.success ? '' : staged.message) || (removed.success ? '' : removed.message);
    throw new QuickPushConflictError('WRITE_FAILED', detail || `Failed to remove the conflicted file ${repoPath}`);
  }
};

const verifyResolved = async (repoRoot: string, repoPath: string): Promise<void> => {
  const remaining = await listConflictStageNumbers(repoRoot, repoPath);
  if (remaining.size > 0) {
    throw new QuickPushConflictError('WRITE_FAILED', `Failed to resolve the conflict for ${repoPath}`);
  }
};

export const resolveQuickPushConflictFile = async (
  directory: string,
  filePath: string,
  resolution: QuickPushConflictResolution,
  options: { maxContentBytes?: number } = {},
): Promise<void> => {
  const maxContentBytes = maxContentBytesOf(options);
  const { repoRoot, repoPath } = await normalizeConflictPath(directory, filePath);

  await withGitIndexMutationQueue(directory, async () => {
    const side = resolution.side;

    if (side === 'result') {
      const stageNumbers = await listConflictStageNumbers(repoRoot, repoPath);
      if (stageNumbers.size === 0) {
        const tracked = await isPathTrackedInIndex(repoRoot, repoPath);
        const operation = await readQuickPushOperation(repoRoot);
        if (!tracked || !operation.operation) {
          throw new QuickPushConflictError('NOT_CONFLICTED', 'File is not part of an unresolved conflict');
        }
      }
      if (resolution.content === undefined) {
        throw new QuickPushConflictError('WRITE_FAILED', 'content is required when resolving the merge result');
      }
      const literalMarkerLines = new Set<string>();
      for (const stage of stageNumbers) {
        const staged = await runGitCommand(repoRoot, ['show', `:${stage}:${repoPath}`]);
        if (!staged.success) continue;
        for (const line of staged.stdout.split(/\r?\n/)) {
          const normalized = normalizeConflictLine(line);
          if (isConflictMarkerLine(normalized)) literalMarkerLines.add(normalized);
        }
      }
      if (hasConflictMarkers(resolution.content, literalMarkerLines)) {
        throw new QuickPushConflictError('CONFLICT_MARKERS', 'Merge result still contains conflict markers');
      }
      if (Buffer.byteLength(resolution.content, 'utf8') > maxContentBytes) {
        throw contentTooLargeError(`merge result: ${repoPath}`);
      }
      const absolutePath = path.join(repoRoot, repoPath);
      await fs.mkdir(path.dirname(absolutePath), { recursive: true });
      await fs.writeFile(absolutePath, resolution.content, 'utf8');
      const added = await runGitCommand(repoRoot, ['add', '--', repoPath]);
      if (!added.success) {
        throw new QuickPushConflictError('WRITE_FAILED', added.message || `Failed to stage ${repoPath}`);
      }
      await verifyResolved(repoRoot, repoPath);
      return;
    }

    if (side === 'delete') {
      const stageNumbers = await listConflictStageNumbers(repoRoot, repoPath);
      if (stageNumbers.size === 0) {
        throw new QuickPushConflictError('NOT_CONFLICTED', 'File is not part of an unresolved conflict');
      }
      await deleteConflictPath(repoRoot, repoPath);
      return;
    }

    const stage = side === 'ours' ? 2 : 3;
    const stageNumbers = await listConflictStageNumbers(repoRoot, repoPath);
    if (stageNumbers.size === 0) {
      throw new QuickPushConflictError('NOT_CONFLICTED', 'File has no unresolved conflict stages');
    }
    if (!stageNumbers.has(stage)) {
      await deleteConflictPath(repoRoot, repoPath);
      return;
    }

    const checkout = await runGitCommand(repoRoot, ['checkout', `--${side}`, '--', repoPath]);
    if (!checkout.success) {
      throw new QuickPushConflictError('WRITE_FAILED', checkout.message || `Failed to accept the ${side} side`);
    }
    const added = await runGitCommand(repoRoot, ['add', '--', repoPath]);
    if (!added.success) {
      throw new QuickPushConflictError('WRITE_FAILED', added.message || `Failed to stage ${repoPath}`);
    }
    await verifyResolved(repoRoot, repoPath);
  });
};

export const revertQuickPushConflictResolution = async (
  directory: string,
  filePath: string,
): Promise<void> => {
  const { repoRoot, repoPath } = await normalizeConflictPath(directory, filePath);

  await withGitIndexMutationQueue(directory, async () => {
    const restored = await runGitCommand(repoRoot, ['checkout', '-m', '--', repoPath]);
    if (!restored.success) {
      throw new QuickPushConflictError('REVERT_FAILED', restored.message || 'Failed to restore the conflict');
    }
    const remaining = await listConflictStageNumbers(repoRoot, repoPath);
    if (remaining.size === 0) {
      throw new QuickPushConflictError('REVERT_FAILED', 'No conflict state to restore for this file');
    }
  });
};
