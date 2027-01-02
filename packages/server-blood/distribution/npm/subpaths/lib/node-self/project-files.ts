import fsp from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isGitIgnored } from '../git/ignored-paths.js';
import { ProjectFilePathError, readProjectFile, stageProjectFile } from './project-files-disk.js';
import type * as API from '../../../contracts/lib/node-self/project-files.js';

export const MAX_PROJECT_FILES = 100;
export const MAX_PROJECT_FILE_BYTES = 1024 * 1024;
export const MAX_PROJECT_FILES_TOTAL_BYTES = 8 * MAX_PROJECT_FILE_BYTES;
export const NON_REPLACING_PROJECT_FILES_ROUTE = '/api/openchamber/node/projects/files/copy';
const names = z.array(z.string());
export const copiedProjectFilesSchema = z.object({ written: z.array(z.string()), kept: z.array(z.string()) });
export const projectFilesSchema = z.object({
  directory: z.string().trim().min(1).max(4096),
  files: z.array(z.object({
    path: z.string().min(1).max(1000),
    content: z.string().max(4 * Math.ceil(MAX_PROJECT_FILE_BYTES / 3)).regex(/^[A-Za-z0-9+/]*={0,2}$/),
    mode: z.number().int().min(0).max(0o7777).optional(),
  })).min(1).max(MAX_PROJECT_FILES),
});
export type ProjectFilesRequest = z.output<typeof projectFilesSchema>;
type Copied = z.output<typeof copiedProjectFilesSchema>;
type Git = Parameters<typeof API.carryProjectFiles>[2];
const manifest = 'openchamber-carried-files.json';
const pending = new Map<string, Promise<Copied>>();
export class ProjectFilesError extends Error {
  constructor(readonly code: string, message: string, readonly statusCode = 400) { super(message); }
}
export const relativeProjectPath = binding<typeof API.relativeProjectPath>('spaces.projectRelative');
export function fileModeOf(mode = 0o644) {
  const executable = mode & 0o111;
  return mode & 0o077 ? (executable ? 0o755 : 0o644) : (executable ? 0o700 : 0o600);
}
async function paths(directory: string, git: Git) {
  const result = await git(directory, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel'], { timeoutMs: 2000 });
  const fail = () => new ProjectFilesError('project_git_missing', 'Could not locate Git metadata for this project');
  if (!result.success) throw fail();
  const [dir, common, top] = await Promise.all(result.stdout.trimEnd().split(/\r?\n/).map(entry => fsp.realpath(entry)));
  if (!dir || !common || !top) throw fail();
  return { dir, top, excluded: [dir, common] };
}
export const readIgnoredProjectFile: typeof API.readIgnoredProjectFile = async (directory, path, git) => {
  const root = await fsp.realpath(directory);
  return readProjectFile(root, path, MAX_PROJECT_FILE_BYTES, (await paths(root, git)).excluded);
};
async function inventory(dir: string) {
  const file = await readProjectFile(dir, manifest, MAX_PROJECT_FILE_BYTES, []);
  if (!file) return [];
  try { return names.parse(JSON.parse(file.content.toString('utf8'))).flatMap(name => relativeProjectPath(name) ?? []); }
  catch { return []; }
}
function projectError(error: Error): never {
  if (error instanceof ProjectFilePathError) throw new ProjectFilesError('path_outside_project', error.message);
  throw error;
}
function decode(file: ProjectFilesRequest['files'][number]) {
  const name = relativeProjectPath(file.path);
  if (!name) throw new ProjectFilesError('invalid_path', `${file.path} is not a path inside the project`);
  const bytes = Buffer.from(file.content, 'base64');
  if (bytes.length > MAX_PROJECT_FILE_BYTES) throw new ProjectFilesError('file_too_large', `${name} is larger than 1 MB`, 413);
  return { name, bytes, mode: fileModeOf(file.mode) };
}
export const writeProjectFiles: typeof API.writeProjectFiles = async ({ directory, files }, { isIgnored, git }) => {
  const entries = files.map(decode);
  if (entries.reduce((sum, item) => sum + item.bytes.length, 0) > MAX_PROJECT_FILES_TOTAL_BYTES) {
    throw new ProjectFilesError('files_too_large', 'The files are larger than 8 MB together', 413);
  }
  const root = await fsp.realpath(directory).catch(() => null);
  if (!root) throw new ProjectFilesError('directory_not_found', 'There is no such project folder on this machine', 404);
  const { dir, top, excluded } = await paths(root, git);
  const prefix = relative(top, root).split(sep).join('/');
  const run = (pending.get(dir) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    for (const { name } of entries) {
      if (!await isIgnored(root, name)) {
        throw new ProjectFilesError('path_not_ignored', `${name} is not ignored by git in this project, so it is not written`);
      }
    }
    const carried = new Set(await inventory(dir).catch(projectError));
    for (const { name } of entries) carried.add(prefix ? `${prefix}/${name}` : name);
    const data = Buffer.from(JSON.stringify([...carried].sort()));
    if (data.length > MAX_PROJECT_FILE_BYTES) throw new ProjectFilesError('files_too_large', 'The list of carried files is larger than 1 MB', 413);
    await stageProjectFile(dir, manifest, [], data, 0o600, true).catch(projectError);
    const result: Copied = { written: [], kept: [] };
    for (const { name, bytes, mode } of entries) {
      const state = await stageProjectFile(root, name, excluded, bytes, mode, false).catch(projectError);
      result[state].push(name);
    }
    return result;
  }).finally(() => { if (pending.get(dir) === run) pending.delete(dir); });
  pending.set(dir, run);
  return run;
};
export const carryProjectFiles: typeof API.carryProjectFiles = async (project, worktree, git, logger = console) => {
  if (resolve(project) === resolve(worktree)) return;
  const source = await paths(project, git).catch(() => null);
  if (!source) return;
  const files = await inventory(source.dir).catch(() => []);
  if (!files.length) return;
  const destination = await paths(worktree, git).catch(() => null);
  if (!destination) return;
  for (const name of files) {
    try {
      if (!await isGitIgnored(git, destination.top, name, 2000)) continue;
      const file = await readProjectFile(source.top, name, MAX_PROJECT_FILE_BYTES, source.excluded);
      if (file) await stageProjectFile(destination.top, name, destination.excluded, file.content, file.mode & 0o777, false);
    } catch (error) {
      logger.warn?.(`[project-files] ${name} was not copied into the new worktree: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
};
