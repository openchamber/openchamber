import os from 'node:os';
import { isAbsolute } from 'node:path';
import { binding } from '../../native.js';
import { decodeDirectoryHeader } from '../shared/directory-header.js';
import { isRecord } from '../shared/object-guards.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import { directoryReachability, directoryUnreachableError, DIRECTORY_UNREACHABLE } from './index.js';

const checksDisk = binding<(path: string) => boolean>('http.directoryRoute');
const expand = (value: string) => value.trim().replace(/^~(?=$|[\\/])/, () => os.homedir());

export const directoryGate: RequestHandler = async (req, res, next) => {
  if (!checksDisk(req.path)) return next();
  try {
    const dirs: string[] = [];
    for (const data of [req.query, req.body]) {
      if (!isRecord(data)) continue;
      for (const value of [data.directory, data.cwd, data.path].flat()) {
        if (typeof value === 'string' && value.trim()) dirs.push(expand(value));
      }
    }
    if (!(/^\/fs\/mkdir\/?$/.test(req.path) && dirs.some(isAbsolute))) {
      const header = req.get('x-opencode-directory');
      if (header) dirs.unshift(expand(decodeDirectoryHeader(header, 'uri')));
    }
    for (const directory of new Set(dirs)) {
      if (!isAbsolute(directory) || await directoryReachability.check(directory) !== 'unreachable') continue;
      res.status(503).json({ error: directoryUnreachableError(directory).message, code: DIRECTORY_UNREACHABLE, directory });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
};
