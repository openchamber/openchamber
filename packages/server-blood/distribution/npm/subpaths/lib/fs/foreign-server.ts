import { realpath } from 'node:fs/promises';
import os from 'node:os';
import paths from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { problem } from '../../fs-boundary.js';
import { whileReachable } from '../directory-reachability/while-reachable.js';
import { isOutsideFileGranted } from './outside-file-grants.js';
import type * as contract from '../../../contracts/lib/fs/foreign-server.js';

const allowed = binding<(requested: string[], servers: Set<string | undefined>) => boolean>('fs.allowServers');
const settings = z.object({
  lastDirectory: z.string().optional().catch(undefined),
  projects: z.array(z.object({ path: z.string() }).nullable().catch(null)).catch([]),
});
export const knownFoldersReader: typeof contract.knownFoldersReader = (env, read) => async () => {
  const data = settings.parse(await read());
  return [os.homedir(), env.OPENCHAMBER_DATA_DIR, env.OPENCHAMBER_CHATS_DIR, data.lastDirectory,
    ...data.projects.map(project => project?.path)].filter((value): value is string => !!value?.trim());
};
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
}
export const createForeignServerRefusal: typeof contract.createForeignServerRefusal = ({
  path = paths, normalizeDirectoryPath, readKnownFolders, isGrantedPath = isOutsideFileGranted,
  canonicalFolder = dir => whileReachable(dir, () => realpath(dir)),
}) => {
  function server(value: string) {
    const absolute = path.resolve(normalizeDirectoryPath(value.replace(/^[\s"']+|[\s"']+$/g, '')));
    return /^\\\\(?!wsl(?:\$|\.localhost)(?:\\(?![\\.])|$))([^\\]+)/i.exec(absolute)?.[1]?.toLowerCase();
  }
  return async (req, res, next) => {
    if (path.sep !== '\\') return next();
    try {
      const read = /^\/fs\/(?:stat|read|raw|preview)\/?$/i.test(req.path);
      const page = req.get('sec-fetch-mode') === 'no-cors' || req.get('origin') === 'null' ||
        (req.get('sec-fetch-dest') ? req.get('sec-fetch-dest') !== 'empty' :
          req.get('range') !== undefined || /text\/html|image\/|video\//i.test(String(req.get('accept') ?? '')));
      if (!read && !page) return next();
      const named = strings(read ? [req.query, req.body] : req.query).map(server).filter((s): s is string => !!s);
      if (!named.length) return next();
      const folders: string[] = [];
      const header = !page && req.get('x-opencode-directory');
      if (header) {
        try { folders.push(decodeURIComponent(header)); } catch { folders.push(header); }
      }
      folders.push(path.resolve('.'), ...await readKnownFolders());
      const known = new Set(folders.map(server));
      const { outsideFileGrant, path: file } = req.query;
      if (typeof outsideFileGrant === 'string' && typeof file === 'string' && isGrantedPath(outsideFileGrant, file)) known.add(server(file));
      if (allowed(named, known)) return next();
      const drives = folders.filter(dir => !server(dir));
      for (const dir of await Promise.all(drives.map(dir => canonicalFolder(dir).catch(() => dir)))) known.add(server(dir));
      return allowed(named, known) ? next() : problem(res, 400, 'Path is on a network server outside your projects');
    } catch (error) { return next(error); }
  };
};
