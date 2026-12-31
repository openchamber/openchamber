import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { areRemoteMachineFilesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { isInsideOrSameDirectory } from '../git/repository-paths.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import type * as API from '../../../contracts/lib/browser-control/uploads.js';
export type { UploadFile, UploadTicket } from '../../../contracts/lib/browser-control/uploads.js';

export class UploadRefusedError extends Error {}
const list = z.array(z.string().trim().min(1)).min(1);
const maxBytes = 25 * 1024 * 1024;
const tooLarge = () => new UploadRefusedError('The files are larger than an upload may be (25 MB together)');
export const resolveUploadFiles: typeof API.resolveUploadFiles = async ({ paths, directory, tempDirectory = path.join(os.tmpdir(), 'opencode') }) => {
  const { data } = list.safeParse(paths);
  if (!data) throw new UploadRefusedError('paths is required: the files to upload, each a non-empty string');
  if (data.length > 10) throw new UploadRefusedError('At most 10 files go in one upload');
  if (!directory) throw new UploadRefusedError('An upload needs the session folder to read files from');
  const roots = await Promise.all([directory, tempDirectory].map(root => fs.realpath(root).catch(() => null)));
  const files: API.UploadFile[] = [];
  let total = 0;
  for (const name of data) {
    const file = await fs.realpath(path.resolve(directory, name)).catch(() => { throw new UploadRefusedError(`${name} does not exist`); });
    if (!roots.some(root => root && isInsideOrSameDirectory(root, file))) {
      throw new UploadRefusedError(`${name} is outside this session's folder and ${tempDirectory}; only files there can be uploaded`);
    }
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new UploadRefusedError(`${name} is not a file`);
    if (total + stat.size > maxBytes) throw tooLarge();
    const bytes = await fs.readFile(file);
    total += bytes.length;
    if (total > maxBytes) throw tooLarge();
    files.push({ name: path.basename(file), path: file, size: bytes.length, bytes });
  }
  return files;
};
export const createUploadStore: typeof API.createUploadStore = ({ now = () => Date.now() } = {}) => {
  const uploads = new Map<string, { files: API.UploadFile[]; expiresAt: number }>();
  function prune() {
    const at = now();
    for (const [token, { expiresAt }] of uploads) if (expiresAt <= at) uploads.delete(token);
  }
  return {
    put(files) {
      prune();
      const token = randomBytes(24).toString('base64url');
      uploads.set(token, { files, expiresAt: now() + 120000 });
      return { token, files: files.map(({ name, size }) => ({ name, size })) };
    },
    get(token, index) {
      prune();
      return Number.isInteger(index) && index >= 0 ? uploads.get(token)?.files[index] ?? null : null;
    },
  };
};
export const registerUploadRoute: typeof API.registerUploadRoute = (app, { store }) => {
  app.get('/api/browser-control/uploads/:token/:index', (req, res) => {
    if (isHubRequest(req) && areRemoteMachineFilesBlocked()) { res.status(403).json({ error: REMOTE_MACHINE_FILES_BLOCKED_ERROR }); return; }
    const file = store.get(String(req.params.token || ''), Number(req.params.index));
    if (!file) { res.status(404).json({ error: 'No such upload, or it expired' }); return; }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(file.bytes);
  });
};
