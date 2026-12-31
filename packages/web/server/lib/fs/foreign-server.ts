import nodeFsPromises from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';

import { z } from 'zod';

import { whileReachable } from '../directory-reachability/while-reachable.js';
import type { Request, RequestHandler } from '../shared/http-contracts.js';
import { isOutsideFileGranted } from './outside-file-grants.js';

const READS_A_FILE = /^\/fs\/(?:stat|read|raw|preview)\/?$/i;

const AROUND_A_PATH = /^[\s"']+|[\s"']+$/g;

const textsSchema: z.ZodType<string[]> = z.lazy(() => z.union([
  z.string().transform((text) => [text]),
  z.array(textsSchema).transform((items) => items.flat()),
  z.record(z.string(), textsSchema).transform((fields) => Object.values(fields).flat()),
  z.unknown().transform(() => []),
]));
const grantedFileSchema = z.object({ outsideFileGrant: z.string(), path: z.string() });
const settingsFoldersSchema = z.object({
  lastDirectory: z.string().optional().catch(undefined),
  projects: z.array(z.object({ path: z.string() }).nullable().catch(null)).catch([]),
});

const decoded = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const isLoadedByPage = (req: Request) => {
  if (req.get('sec-fetch-mode') === 'no-cors' || req.get('origin') === 'null') return true;
  const destination = req.get('sec-fetch-dest');
  if (destination) return destination !== 'empty';
  return req.get('range') !== undefined || /text\/html|image\/|video\//i.test(String(req.get('accept') ?? ''));
};

export const knownFoldersReader = (env: NodeJS.ProcessEnv, readSettings: () => Promise<object>) => async () => {
  const { lastDirectory, projects } = settingsFoldersSchema.parse(await readSettings());
  return [os.homedir(), env.OPENCHAMBER_DATA_DIR, env.OPENCHAMBER_CHATS_DIR, lastDirectory, ...projects.map((project) => project?.path)]
    .flatMap((folder) => folder?.trim() ? [folder] : []);
};

export interface ForeignServerOptions {
  path?: Pick<typeof nodePath, 'resolve' | 'sep'>;
  normalizeDirectoryPath: (value: string) => string;
  readKnownFolders: () => Promise<readonly string[]>;
  canonicalFolder?: (folder: string) => Promise<string>;
  isGrantedPath?: (token: string, target: string) => boolean;
}

export const createForeignServerRefusal = ({
  path = nodePath,
  normalizeDirectoryPath,
  readKnownFolders,
  canonicalFolder = (folder) => whileReachable(folder, () => nodeFsPromises.realpath(folder)),
  isGrantedPath = isOutsideFileGranted,
}: ForeignServerOptions): RequestHandler => {
  const serverOf = (target: string) => /^\\\\(?!wsl(?:\$|\.localhost)(?:\\(?![\\.])|$))([^\\]+)/i.exec(path.resolve(normalizeDirectoryPath(target.replace(AROUND_A_PATH, ''))))?.[1]?.toLowerCase();

  return async (req, res, next) => {
    if (path.sep !== '\\') return next();
    try {
      const readsFile = READS_A_FILE.test(req.path);
      const loadedByPage = isLoadedByPage(req);
      if (!readsFile && !loadedByPage) return next();
      const named = [...textsSchema.parse(req.query), ...(readsFile ? textsSchema.parse(req.body) : [])]
        .flatMap((target) => serverOf(target) ?? []);
      if (named.length === 0) return next();

      const folder = loadedByPage ? undefined : req.get('x-opencode-directory');
      const granted = grantedFileSchema.safeParse(req.query).data;
      const folders = [...(folder ? [decoded(folder)] : []), path.resolve('.'), ...await readKnownFolders()];
      const known = new Set(folders.map(serverOf));
      if (granted && isGrantedPath(granted.outsideFileGrant, granted.path)) known.add(serverOf(granted.path));
      const allKnown = () => named.every((server) => server !== '?' && server !== '.' && known.has(server));
      if (allKnown()) return next();
      const drives = folders.filter((item) => serverOf(item) === undefined);
      for (const item of await Promise.all(drives.map((drive) => canonicalFolder(drive).catch(() => drive)))) known.add(serverOf(item));
      if (allKnown()) return next();
      return res.status(400).json({ error: 'Path is on a network server outside your projects' });
    } catch (error) {
      return next(error);
    }
  };
};
