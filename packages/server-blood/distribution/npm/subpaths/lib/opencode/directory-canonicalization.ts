import { realpath as callback } from 'node:fs';
import { realpath as native } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { binding } from '../../native.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { withSessionLocation } from '../openchamber-sessions/session-location-gate.js';
import { createRealpathCache } from '../path-realpath-cache.js';
import { isRecord, isString } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/opencode/directory-canonicalization.js';
export type * from '../../../contracts/lib/opencode/directory-canonicalization.js';

const resolveLinks: API.CanonicalizeDirectory = promisify(callback);
export const isInsideDirectory: typeof API.isInsideDirectory = (directory, root) => {
  if (!isString(root) || !root) return false;
  const relative = path.relative(path.resolve(root), path.resolve(directory));
  return !relative.startsWith('..') && !path.isAbsolute(relative);
};
export const createSessionDirectoryCanonicalizer: typeof API.createSessionDirectoryCanonicalizer = ({
  sharesFilesystem, realpath = async directory => {
    await directoryReachability.assertReachable(directory);
    return resolveLinks(directory);
  },
}) => {
  const canonicalize: API.CanonicalizeDirectory = async directory =>
    path.isAbsolute(directory) ? realpath(directory).catch(() => directory) : directory;
  return () => sharesFilesystem() ? canonicalize : null;
};
export const canonicalizeWith: typeof API.canonicalizeWith = async (canonicalize, directory) =>
  canonicalize ? canonicalize(directory) : directory;

type Drive = { spelling: string; target: string };
type Move = { sessionID: string; directory: string };
const relocate = (spelling: string, target: string, directory: string) => path.join(spelling, path.relative(target, directory));
const moves = binding<(sessions: { id: string; location: { directory: string } }[], projects: readonly string[], drives: Drive[],
  inside: typeof isInsideDirectory, map: typeof relocate) => Move[]>('core.driveMoves');
const deadline = () => ({ signal: AbortSignal.timeout(10000) });
export const relocateSessionsFromDriveTargets: typeof API.relocateSessionsFromDriveTargets = async ({
  projects, client, platform = process.platform, resolve = resolveLinks, resolveTarget = directory => native(directory),
  checkDirectory = directoryReachability.check,
}) => {
  if (platform !== 'win32') return 0;
  const drives = (await Promise.all(projects.map(async directory => {
    if (await checkDirectory(directory) === 'unreachable') return null;
    const [spelling, target] = await Promise.all([resolve(directory), resolveTarget(directory)]).catch(() => []);
    return spelling && target && spelling !== target ? { spelling, target } : null;
  }))).filter(drive => drive !== null).sort((a, b) => b.target.length - a.target.length);
  if (!drives.length) return 0;
  const queued: Move[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.session.list(cursor ? { cursor } : { limit: 200 }, deadline());
    queued.push(...moves(page.data, projects, drives, isInsideDirectory, relocate));
    cursor = page.cursor.next ?? undefined;
  } while (cursor);
  const active = await client.session.active(deadline());
  let moved = 0;
  for (const move of queued) {
    if (Object.hasOwn(active, move.sessionID)) continue;
    try {
      await withSessionLocation(move.sessionID, () => client.session.move(move, deadline()));
      moved++;
    } catch (error) {
      console.warn(`[sessions] could not move session ${move.sessionID} back to its project folder:`, error instanceof Error ? error.message : error);
    }
  }
  if (moved) console.info(`[openchamber-sessions] moved ${moved} session(s) from a mapped drive's network path back to their project folder`);
  return moved;
};

const objectValue = <T>(value: T): value is T & { directory?: unknown; location?: unknown; status?: unknown } =>
  isRecord(value) || Array.isArray(value);
export const canonicalizeMoveBodyDirectory: typeof API.canonicalizeMoveBodyDirectory = async (body, canonicalize) => {
  if (!objectValue(body) || !isString(body.directory)) return body;
  const directory = await canonicalize(body.directory);
  return directory === body.directory ? body : { ...body, directory };
};
export const canonicalizeCreateBodyDirectory: typeof API.canonicalizeCreateBodyDirectory = async (body, canonicalize, chatsRoot) => {
  if (!objectValue(body)) return body;
  const location = body.location;
  if (!objectValue(location) || !isString(location.directory) || isInsideDirectory(location.directory, chatsRoot)) return body;
  const directory = await canonicalize(location.directory);
  return directory === location.directory ? body : { ...body, location: { ...location, directory } };
};
export const readCanonicalCreateBody: typeof API.readCanonicalCreateBody = async (read, canonicalize, chatsRoot) => {
  let value;
  try { value = await read(); }
  catch (error) {
    if (objectValue(error) && error.status === 413) return { refusal: { status: 413, body: { error: 'Session create body is too large' } } };
    return { refusal: { status: 400, body: { error: 'Session create body is not valid JSON' } } };
  }
  return { body: await canonicalizeCreateBodyDirectory(value, canonicalize, chatsRoot) };
};
export const createDirectoryQueryCanonicalizer: typeof API.createDirectoryQueryCanonicalizer = ({
  realpath, checkDirectory = directoryReachability.check, ...options
} = {}) => {
  const cache = createRealpathCache({ fallbackOnError: true, realpath, ...options });
  return async request => {
    if (!request.includes('directory=')) return request;
    const url = new URL(request, 'http://localhost');
    const directory = url.searchParams.get('directory');
    if (!directory || await checkDirectory(directory) === 'unreachable') return request;
    const canonical = await cache.resolve(directory);
    if (!canonical || canonical === directory) return request;
    url.searchParams.set('directory', canonical);
    return url.pathname + url.search;
  };
};
