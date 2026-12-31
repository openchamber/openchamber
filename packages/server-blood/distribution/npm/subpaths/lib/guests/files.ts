import fs from 'node:fs/promises';
import path from 'node:path';
import type { Stats, Dirent } from 'node:fs';
import { GUEST_FILE_CONTENT_MAX, GUEST_FILE_LIST_MAX, GUEST_FILE_PATH_MAX, guestFileScope } from '@openchamber/sdk';
import { binding } from '../../native.js';
import { hasErrorCode } from './input-guards.js';
import type * as API from '../../../contracts/lib/guests/files.js';

export const expandHome = binding<typeof API.expandHome>('spaces.expandHome');
export const globToRegExp = binding<typeof API.globToRegExp>('spaces.filePattern');
const valid = binding<(input: string, limit: number) => boolean>('spaces.validFile');
const fail = (code: string, message: string) => ({ ok: false, code, message } as const);
const bad = (message: string) => fail('BAD_PATH', message);
const missing = <Code,>(code: Code) => code === 'ENOENT' || code === 'ENOTDIR';
const posix = (name: string, paths: typeof path) => paths.sep === '/' ? name : name.split(paths.sep).join('/');
export const resolveGuestFolders: typeof API.resolveGuestFolders = (folders, home, paths = path) => {
  const roots = new Set<string>();
  for (const folder of folders) {
    const expanded = expandHome(folder, home);
    if (!paths.isAbsolute(expanded)) return null;
    roots.add(paths.resolve(expanded));
  }
  return [...roots];
};
export const matchesFilesystemPattern: typeof API.matchesFilesystemPattern = (file, patterns, home, paths = path) => {
  const candidate = posix(file, paths);
  return patterns.some(pattern => globToRegExp(expandHome(pattern, home)).test(candidate));
};
async function canonical(absolute: string, io: typeof fs, paths: typeof path) {
  const rest: string[] = [];
  let name = absolute;
  for (;;) {
    try {
      const base = await io.realpath(name);
      return rest.length ? paths.join(base, ...rest) : base;
    } catch (error) {
      if (!hasErrorCode(error) || !missing(error.code)) throw error;
    }
    const parent = paths.dirname(name);
    if (parent === name) return absolute;
    rest.unshift(paths.basename(name));
    name = parent;
  }
}
export const resolveGuestFilePath: typeof API.resolveGuestFilePath = async ({
  path: file, projectDirectory, homeDir, patterns = [], fsPromises: io = fs, nodePath: paths = path,
}) => {
  if (!valid(file, GUEST_FILE_PATH_MAX)) return bad('File path is malformed or leaves its scope.');
  if (guestFileScope(file) === 'project') {
    if (!projectDirectory) return fail('NO_DIRECTORY', 'No project is open.');
    const root = await io.realpath(projectDirectory).catch(() => null);
    if (root === null) return fail('NO_DIRECTORY', 'The open project directory is not available.');
    const absolute = await canonical(paths.resolve(root, file), io, paths);
    if (absolute !== root && !absolute.startsWith(root.endsWith(paths.sep) ? root : root + paths.sep)) {
      return bad('File path leaves the open project.');
    }
    return { ok: true, scope: 'project', absolute };
  }
  const absolute = await canonical(paths.resolve(expandHome(file, homeDir)), io, paths);
  const allowed = await Promise.all(patterns.map(async pattern => {
    const segments = expandHome(pattern, homeDir).split('/');
    const start = segments.findIndex(segment => /[*?]/.test(segment));
    const rest = start < 0 ? [] : segments.splice(start);
    const base = posix(await canonical(paths.resolve(segments.join('/') || '/'), io, paths), paths);
    return rest.length ? `${base.replace(/\/+$/, '')}/${rest.join('/')}` : base;
  }));
  if (!matchesFilesystemPattern(absolute, allowed, homeDir, paths)) {
    return bad('File path is not covered by a declared filesystem pattern.');
  }
  return { ok: true, scope: 'filesystem', absolute };
};
function kind(entry: Stats | Dirent, listing = false): 'file' | 'directory' | 'other' {
  if (listing && entry.isSymbolicLink()) return 'other';
  return entry.isFile() ? 'file' : entry.isDirectory() ? 'directory' : 'other';
}
const large = (subject: string) => fail('FILE_TOO_LARGE', `${subject} is over ${GUEST_FILE_CONTENT_MAX} characters.`);
async function write(file: string, content: string, io: typeof fs, paths: typeof path) {
  await io.mkdir(paths.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await io.writeFile(temp, content, 'utf8');
    await io.rename(temp, file);
  } catch (error) {
    await io.unlink(temp).catch(() => undefined);
    throw error;
  }
}
export const runGuestFileOperation: typeof API.runGuestFileOperation = async options => {
  const { grants, op, content, fsPromises: io = fs, nodePath: paths = path } = options;
  const project = guestFileScope(options.path) === 'project';
  if (!grants?.includes(project ? 'files' : 'filesystem')) {
    return fail('NOT_GRANTED', project ? 'This extension has not been allowed to read and write project files.'
      : 'This extension has not been allowed to read and write files outside the project.');
  }
  try {
    const resolved = await resolveGuestFilePath(options);
    if (!resolved.ok) return resolved;
    const file = resolved.absolute;
    if (op === 'write') {
      if (content == null) return bad('Write needs content.');
      if (content.length > GUEST_FILE_CONTENT_MAX) return large('Content');
      await write(file, content, io, paths);
      return { ok: true, result: { written: true } };
    }
    if (op === 'list') {
      const files = await io.readdir(file, { withFileTypes: true });
      const entries = files.map(entry => ({ name: entry.name, kind: kind(entry, true) }))
        .sort((a, b) => a.name === b.name ? 0 : a.name < b.name ? -1 : 1).slice(0, GUEST_FILE_LIST_MAX);
      return { ok: true, result: { entries } };
    }
    if (op === 'stat') {
      const info = await io.stat(file).catch((error: NodeJS.ErrnoException) => {
        if (missing(error.code)) return null;
        throw error;
      });
      if (!info) return { ok: true, result: { kind: 'missing', size: 0, mtime: 0 } };
      return { ok: true, result: { kind: kind(info), size: info.size, mtime: Math.floor(info.mtimeMs) } };
    }
    if (op !== 'read') return bad('Unknown file operation.');
    const info = await io.stat(file);
    if (info.isDirectory()) return bad('That path is a directory.');
    if (info.size > GUEST_FILE_CONTENT_MAX) return large('File');
    const text = await io.readFile(file, 'utf8');
    return text.length > GUEST_FILE_CONTENT_MAX ? large('File') : { ok: true, result: { content: text } };
  } catch (error) {
    const code = hasErrorCode(error) ? error.code : undefined;
    if (code === 'ENOENT') return fail('NOT_FOUND', 'No file at that path.');
    if (code === 'EACCES' || code === 'EPERM') return fail('DENIED', 'The operating system refused access to that path.');
    if (code === 'EISDIR' || code === 'ENOTDIR') return bad('That path is not the right kind of entry for this operation.');
    throw error;
  }
};
