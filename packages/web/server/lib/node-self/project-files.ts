import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';
import { ProjectFilePathError, readProjectFile, stageProjectFile } from './project-files-disk.js';
import type { runGitCommand } from '../git/service.js';

export const MAX_PROJECT_FILES = 100;
export const MAX_PROJECT_FILE_BYTES = 1024 * 1024;
export const MAX_PROJECT_FILES_TOTAL_BYTES = 8 * 1024 * 1024;

const CARRIED_LIST = 'openchamber-carried-files.json';
type Git = typeof runGitCommand;

export class ProjectFilesError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export const projectFilesSchema = z.object({
  directory: z.string().trim().min(1).max(4_096),
  files: z.array(z.object({
    path: z.string().min(1).max(1_000),
    content: z.string().max(Math.ceil(MAX_PROJECT_FILE_BYTES / 3) * 4).regex(BASE64),
    mode: z.number().int().min(0).max(0o7777).optional(),
  })).min(1).max(MAX_PROJECT_FILES),
});
export type ProjectFilesRequest = z.infer<typeof projectFilesSchema>;

export const relativeProjectPath = (value: string) => {
  const normalized = value.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-z]:/i.test(normalized) || normalized.includes('\0')) return null;
  const segments = normalized.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.length === 0 || segments.some((segment) => segment === '..')) return null;
  if (segments.some((segment) => segment.includes(':') || [...segment].some((character) => character.charCodeAt(0) < 32) || /[. ]$/u.test(segment) || /^(?:\.git|git~1)$/i.test(segment))) return null;
  return segments.join('/');
};

export const fileModeOf = (mode = 0o644) => {
  const base = mode & 0o111 ? 0o755 : 0o644;
  return mode & 0o077 ? base : base & 0o700;
};

const gitPaths = async (directory: string, git: Git) => {
  const result = await git(directory, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel'], { timeoutMs: 2_000 });
  if (!result.success) throw new ProjectFilesError('project_git_missing', 'Could not locate Git metadata for this project');
  const [gitDir, commonDir, top] = await Promise.all(result.stdout.trimEnd().split(/\r?\n/).map((entry) => fs.promises.realpath(entry)));
  if (!gitDir || !commonDir || !top) throw new ProjectFilesError('project_git_missing', 'Could not locate Git metadata for this project');
  return { gitDir, excluded: [gitDir, commonDir], top };
};

export async function readIgnoredProjectFile(directory: string, relative: string, git: Git) {
  const root = await fs.promises.realpath(directory);
  const { excluded } = await gitPaths(root, git);
  return readProjectFile(root, relative, MAX_PROJECT_FILE_BYTES, excluded);
}

const readCarried = async (gitDir: string) => {
  const saved = await readProjectFile(gitDir, CARRIED_LIST, MAX_PROJECT_FILE_BYTES, []);
  if (!saved) return [];
  try {
    return z.array(z.string()).parse(JSON.parse(saved.content.toString('utf8'))).flatMap((entry) => relativeProjectPath(entry) ?? []);
  } catch {
    throw new ProjectFilesError('invalid_carried_files', 'The list of carried files could not be read');
  }
};

const asProjectError = (error: Error) => {
  if (error instanceof ProjectFilePathError) throw new ProjectFilesError('path_outside_project', error.message);
  throw error;
};

const writing = new Map<string, Promise<unknown>>();

export async function writeProjectFiles({ directory, files }: ProjectFilesRequest, { isIgnored, git, checkPolicy }: {
  isIgnored: (root: string, relative: string) => Promise<boolean>;
  git: Git;
  checkPolicy?: () => void;
}) {
  const decoded = files.map((file) => {
    const relative = relativeProjectPath(file.path);
    if (!relative) throw new ProjectFilesError('invalid_path', `${file.path} is not a path inside the project`);
    const content = Buffer.from(file.content, 'base64');
    if (content.length > MAX_PROJECT_FILE_BYTES) throw new ProjectFilesError('file_too_large', `${relative} is larger than 1 MB`, 413);
    return { relative, content, mode: fileModeOf(file.mode) };
  });
  if (decoded.reduce((total, file) => total + file.content.length, 0) > MAX_PROJECT_FILES_TOTAL_BYTES) throw new ProjectFilesError('files_too_large', 'The files are larger than 8 MB together', 413);
  const root = await fs.promises.realpath(directory).catch(() => null);
  if (!root) throw new ProjectFilesError('directory_not_found', 'There is no such project folder on this machine', 404);
  const { gitDir, excluded, top } = await gitPaths(root, git);
  const prefix = path.relative(top, root).split(path.sep).join('/');
  const assertIgnored = async (relative: string) => {
    if (!await isIgnored(root, relative)) throw new ProjectFilesError('path_not_ignored', `${relative} is not ignored by git in this project, so it is not written`);
    checkPolicy?.();
  };
  const run = (writing.get(gitDir) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    for (const { relative } of decoded) await assertIgnored(relative);
    const carried = new Set(await readCarried(gitDir).catch(asProjectError));
    const paths = decoded.map((file) => prefix ? `${prefix}/${file.relative}` : file.relative);
    if (Buffer.byteLength(JSON.stringify([...new Set([...carried, ...paths])])) > MAX_PROJECT_FILE_BYTES) {
      throw new ProjectFilesError('files_too_large', 'The list of carried files is larger than 1 MB', 413);
    }
    const saveCarried = () => stageProjectFile(gitDir, CARRIED_LIST, [], Buffer.from(JSON.stringify([...carried].sort())), 0o600, true).catch(asProjectError);
    await saveCarried();
    for (const file of decoded) {
      await stageProjectFile(root, file.relative, excluded, file.content, file.mode, true, () => assertIgnored(file.relative)).catch(asProjectError);
      carried.add(prefix ? `${prefix}/${file.relative}` : file.relative);
      await saveCarried();
    }
    return { written: decoded.map((file) => file.relative) };
  }).finally(() => { if (writing.get(gitDir) === run) writing.delete(gitDir); });
  writing.set(gitDir, run);
  return run;
}

export async function carryProjectFiles(projectDirectory: string, worktreeDirectory: string, git: Git, logger: Pick<Console, 'warn'> = console) {
  if (path.resolve(projectDirectory) === path.resolve(worktreeDirectory)) return;
  const source = await gitPaths(projectDirectory, git).catch(() => null);
  if (!source) return;
  const relatives = await readCarried(source.gitDir).catch(() => []);
  if (relatives.length === 0) return;
  const destination = await gitPaths(worktreeDirectory, git).catch(() => null);
  if (!destination) return;
  const ignored = async (directory: string, relative: string) => (await git(directory, ['check-ignore', '-q', '--', relative], { timeoutMs: 2_000 })).success;
  for (const relative of relatives) {
    try {
      if (!await ignored(source.top, relative) || !await ignored(destination.top, relative)) continue;
      const file = await readProjectFile(source.top, relative, MAX_PROJECT_FILE_BYTES, source.excluded);
      if (file) await stageProjectFile(destination.top, relative, destination.excluded, file.content, file.mode & 0o777, false, async () => {
        if (!await ignored(destination.top, relative)) throw new ProjectFilesError('path_not_ignored', `${relative} is not ignored by the worktree`);
      });
    } catch (error) {
      logger.warn?.(`[project-files] ${relative} was not copied into the new worktree: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
