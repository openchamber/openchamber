import { binding } from '../../native.js';
import { field, mount, problem, prune, text } from '../../fs-boundary.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { FsRouteDependencies } from '../../../contracts/lib/fs/routes.js';
import type { CapturedCommandResult } from '../../../contracts/lib/fs/exec-command.js';
import type { CommandResult } from '../../../contracts/lib/fs/exec-jobs.js';
import { createRealpathCache } from '../path-realpath-cache.js';
import { whileReachable } from '../directory-reachability/while-reachable.js';
import { spawnGit } from '../git-process/index.js';
import { redactGitText } from '../git/redaction.js';
import { canonicalDirectoryPath } from './canonical-path.js';
import { containedMkdirPath, containedRenamePaths, isPathWithinRoot } from './workspace-target.js';
import { createFsSearchRuntime, createGitCheckIgnoreTimeoutMs, listGitIgnoredNames, listUntrackedFolders, readIgnoredFoldersWithin } from './search.js';
import { findGitDirectories } from './git-directories.js';
import { createContentSearchRuntime, CONTENT_SEARCH_DEFAULT_LIMIT, CONTENT_SEARCH_MAX_QUERY_LENGTH } from './content-search.js';
import { registerFindByNameRoute } from './find-by-name-route.js';
import { registerTextFileRoutes } from './text-file-routes.js';
import { registerRemovalRoutes } from './removal-routes.js';
import { registerRevealRoutes } from './reveal-routes.js';
import { readTextFile } from './text-read.js';
import { setPreviewHeaders, setRawFileHeaders } from './file-response-headers.js';
import { injectPreviewBridge } from './preview-bridge.js';
import { resolveByteRange } from './byte-range.js';
import { createExecJobStore } from './exec-jobs.js';
import { runCommandInDirectory } from './exec-command.js';
import { EXEC_JOB_MAX_OUTPUT_BYTES } from './exec-output.js';

type Target = { ok: true; resolved: string; base: string } | { ok: false; error: string };
type Within = (file: string, root: string) => boolean;
type Cached = { sequence: number; at: number; result: CapturedCommandResult };
const resolve = binding<(paths: FsRouteDependencies['path'], value: unknown, roots: string[], allowed: Within, outside?: boolean) => Target>('fs.resolve');
const mime = binding<(ext: string) => string>('fs.mime');
const gitRead = binding<(command: string) => boolean>('fs.gitRead');
const cache = binding<(entries: Map<string, Cached>, id: string, entry: Cached) => void>('fs.cache');
const searchOptions = binding<(query: Request['query'], fallback: number) =>
  { limit: number; includeHidden: boolean; respectGitignore: boolean }>('fs.searchOptions');
const code = (error: unknown) => field(error, 'code');
const missing = (error: unknown) => {
  if (code(error) === 'ENOENT') return null;
  throw error;
};
function denied(error: unknown): error is { code: 'EACCES' | 'EPERM' } {
  return typeof error === 'object' && (code(error) === 'EACCES' || code(error) === 'EPERM');
}
const permission = (res: Response, msg: string) => problem(res, 403, msg, 'os-permission');
const notDir = (res: Response) => problem(res, 400, 'Specified path is not a directory', 'not-directory');
const noDir = (res: Response) => problem(res, 404, 'Directory not found', 'not-found');
const fail = (res: Response, error: unknown, action: string) => {
  console.error(`Failed to ${action}:`, error);
  return problem(res, 500, field(error, 'message') || `Failed to ${action}`);
};
const configured = (name: string, fallback: number, zero = false) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && (n > 0 || (zero && n === 0)) ? n : fallback;
};

export function registerFsRoutes(app: Parameters<typeof registerTextFileRoutes>[0], deps: FsRouteDependencies) {
  const { path, os, fsPromises: fs, normalizeDirectoryPath: normalize, resolveProjectDirectory: project,
    openchamberUserConfigRoot: config, managedChatsRoot, startGit = spawnGit, resolveGitBinaryForSpawn: git,
    crypto, spawn, cloneRepository, projectRealpath = fs.realpath.bind(fs), resolveRipgrepBinary = async () => null,
    buildAugmentedPath, environmentRuntime } = deps;
  const chatsRoot = managedChatsRoot?.trim() ? path.resolve(managedChatsRoot.trim()) : path.join(config, 'chats');
  const managed = [path.resolve(config), chatsRoot];
  const chatsRoots = [...new Set([chatsRoot, path.join(config, 'chats')])];
  const grants = new Map<string, { base: string; readRoot: string; expiresAt: number }>();
  const real = createRealpathCache({ realpath: fs.realpath.bind(fs) });
  const timeout = createGitCheckIgnoreTimeoutMs();
  const commandTimeoutMs = configured('OPENCHAMBER_FS_EXEC_TIMEOUT_MS', 300000);
  const ttl = configured('OPENCHAMBER_GIT_READ_CACHE_TTL_MS', 30000, true);
  const jobs = createExecJobStore();
  const results = new Map<string, Cached>();
  const pending = new Map<string, Promise<CapturedCommandResult>>();
  let sequence = 0;
  const within = (file: string, base: string) => isPathWithinRoot(file, base, path, os);
  const canonical = (dir: string) => canonicalDirectoryPath(dir, fs, path);
  async function target(req: Request, file: unknown, read = false): Promise<Target> {
    const raw = () => typeof file === 'string' && path.isAbsolute(file) ? file : normalize(file);
    if (read && req.query?.allowOutsideWorkspace === 'true') return resolve(path, raw(), [], within, true);
    const { directory, requestedDirectory, error } = await project(req);
    if (!directory) {
      for (const root of chatsRoots) {
        const found = resolve(path, raw(), [root], within);
        if (found.ok) return found;
        if (found.error === 'Path is required') return { ok: false, error: error || 'Active workspace is required' };
      }
      for (const root of chatsRoots) {
        try {
          const base = await canonical(root);
          const found = resolve(path, raw(), [base], within);
          if (found.ok) return found;
        } catch (cause) { console.warn('Failed to resolve chats root:', cause); }
      }
      return { ok: false, error: error || 'Active workspace is required' };
    }
    const first = resolve(path, raw(), [directory, ...managed], within);
    if (first.ok || first.error === 'Path is required') return first;
    if (requestedDirectory && requestedDirectory !== directory) {
      const alternative = resolve(path, raw(), [requestedDirectory, ...managed], within);
      if (alternative.ok) return alternative;
    }
    let failure;
    for (const root of managed) {
      try {
        const base = await canonical(root);
        const found = resolve(path, raw(), [base], within);
        if (found.ok) return found;
      } catch (cause) { failure ??= cause; }
    }
    try {
      const { getWorktrees } = await import('../git/index.js');
      for (const tree of await getWorktrees(path.resolve(directory))) {
        const base = normalize(tree.path);
        if (!base) continue;
        const found = resolve(path, raw(), [base], within);
        if (found.ok) return found;
      }
    } catch (cause) { console.warn('Failed to resolve worktree roots:', cause); }
    if (failure) throw failure;
    return first;
  }
  mount(app, {
    async home(_req, res) {
      try {
        const home = os.homedir();
        if (!home) return problem(res, 500, 'Failed to resolve home directory');
        const [canonicalChatsRoot, canonicalLegacyChatsRoot] = await Promise.all([
          canonical(chatsRoot), canonical(path.join(home, '.config', 'openchamber', 'chats')).catch(error => {
            console.warn('Failed to resolve legacy chats root:', error);
          }),
        ]);
        return res.json({ home, chatsRoot, canonicalChatsRoot, canonicalLegacyChatsRoot });
      } catch (error) { return fail(res, error, 'resolve home directory'); }
    },
    async mkdir(req, res) {
      try {
        const dir = text(field(req.body, 'path'));
        if (!dir.trim()) return problem(res, 400, 'Path is required');
        if (field(req.body, 'allowOutsideWorkspace')) {
          console.warn('Rejected outside-workspace mkdir without trusted directory grant');
          return problem(res, 403, 'Outside workspace directory creation requires a grant');
        }
        const found = await target(req, dir);
        if (!found.ok) return problem(res, 400, found.error);
        const folder = await containedMkdirPath(found, chatsRoots, deps);
        if (!folder) return problem(res, 403, 'Access denied');
        await fs.mkdir(folder, { recursive: true });
        return res.json({ success: true, path: found.resolved });
      } catch (error) { return denied(error) ? permission(res, 'Access denied') : fail(res, error, 'create directory'); }
    },
    async clone(req, res) {
      if (field(req.body, 'unverifiedConfirmed') !== true) return res.status(409).json({
        code: 'GIT_NETWORK_OPERATION_REQUIRED',
        error: 'Use a planned clone with explicit transport selection, or explicitly confirm unverified System Git.',
      });
      const conflict = () => problem(res, 409, 'Destination path already exists');
      try {
        const remoteUrl = text(field(req.body, 'remoteUrl')).trim();
        const destination = text(field(req.body, 'destinationPath')).trim();
        const id = field(req.body, 'gitIdentityId');
        const gitIdentityId = Object.prototype.toString.call(id) === '[object String]' ? String(id).trim() || undefined : undefined;
        if (!remoteUrl) return problem(res, 400, 'Repository URL is required');
        if (!destination) return problem(res, 400, 'Destination path is required');
        let destinationPath = path.resolve(normalize(destination));
        let name = path.basename(destinationPath);
        if (/[\\/]$/.test(destination) || (await fs.stat(destinationPath).catch(missing))?.isDirectory()) {
          name = /([^/:]+?)(?:\.git)?\/?$/.exec(remoteUrl.split(/[?#]/)[0] || remoteUrl)?.[1]?.trim() || '';
          if (!name) return problem(res, 400, 'Could not infer repository directory name from URL');
          destinationPath = path.join(destinationPath, name);
        }
        if (!name || name === '.' || name === '..') return problem(res, 400, 'Destination path must include a directory name');
        try { await fs.access(destinationPath); return conflict(); } catch (error) { missing(error); }
        if (!(cloneRepository instanceof Function)) return problem(res, 501, 'Repository cloning is unavailable');
        const result = await cloneRepository({ remoteUrl, destinationPath, gitIdentityId, unverifiedConfirmed: true });
        const secrets = [remoteUrl, destinationPath];
        if (result.state === 'partial' && result.completedSteps?.includes('checked-out')) return res.status(200).json({
          success: false, state: 'partial', setupRequired: true, path: destinationPath, operationId: result.operationId,
          error: 'Checkout retained. Open Git setup to finish; do not clone again.',
        });
        if (result.state !== 'succeeded') return result.error?.code === 'CONFLICT' ? conflict()
          : problem(res, 500, redactGitText(result.error?.message || 'Failed to clone repository', { secrets }));
        return res.json({ success: true, path: destinationPath, output: redactGitText(result.output || '', { secrets }) });
      } catch (error) {
        if (code(error) === 'INVALID_GIT_IDENTITY') return problem(res, 400, 'Selected Git identity is unavailable');
        if (field(error, 'status') === 400 || code(error) === 'INVALID_GIT_NETWORK_OPERATION') return problem(res, 400, 'Repository URL is invalid');
        return code(error) === 'CONFLICT' || field(error, 'status') === 409 ? conflict() : problem(res, 500, 'Failed to clone repository');
      }
    },
    async 'directory-stat'(req, res) {
      res.setHeader('Cache-Control', 'no-store');
      const paths = new URL(String(req.url), 'http://openchamber.local').searchParams.getAll('path');
      const name = paths.length === 1 && paths[0]?.trim();
      if (!name) return problem(res, 400, 'Path is required');
      try {
        const dir = path.resolve(normalize(name));
        return (await whileReachable(dir, () => fs.stat(dir))).isDirectory() ? res.json({ isDirectory: true }) : notDir(res);
      } catch (error) {
        if (code(error) === 'ENOENT') return noDir(res);
        if (code(error) === 'ENOTDIR') return notDir(res);
        return denied(error) ? permission(res, 'Access to directory denied') : problem(res, 500, 'Failed to stat directory');
      }
    },
  });
  registerFindByNameRoute(app, { startGit, resolveGitBinaryForSpawn: git, resolveProjectDirectory: project });
  const search = createContentSearchRuntime({ path, spawn, resolveRipgrepBinary });
  const directoryError = (res: Response, error: unknown, action: string) => {
    if (code(error) === 'ENOENT') return noDir(res);
    if (denied(error)) return permission(res, 'Access to directory denied');
    return problem(res, 500, field(error, 'message') || `Failed to ${action}`);
  };
  async function stream(req: Request, res: Response, file: string, size: number, type: string) {
    const range = resolveByteRange(req.headers?.range, size);
    if (range.kind === 'unsatisfiable') {
      res.setHeader('Content-Range', `bytes */${size}`);
      return res.status(416).end();
    }
    res.type(type);
    if (!size) {
      res.setHeader('Content-Length', '0');
      return res.end();
    }
    const handle = await fs.open(file, 'r');
    try {
      const { start, end } = range.kind === 'range' ? range : { start: 0, end: size - 1 };
      if (range.kind === 'range') {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      }
      res.setHeader('Content-Length', String(end - start + 1));
      const source = handle.createReadStream({ start, end });
      const cancel = () => source.destroy();
      res.once('close', cancel);
      source.once('close', () => res.removeListener('close', cancel));
      source.on('error', error => {
        console.error('Failed to stream file:', error);
        res.destroy(error);
      });
      if (res.destroyed) cancel();
      else source.pipe(res);
    } catch (error) {
      await handle.close();
      throw error;
    }
  }
  const fileHandler = (mode: 'stat' | 'read' | 'raw' | 'preview') => async (req: Request, res: Response) => {
    const preview = mode === 'preview';
    const name = preview ? field(req.body, 'path') : text(req.query.path);
    if (!preview && !name) return problem(res, 400, 'Path is required');
    const optional = req.query?.optional === 'true';
    try {
      const found = await target(req, name, true);
      if (!found.ok) {
        if (!preview && req.query?.allowOutsideWorkspace === 'true') console.warn(`Rejected outside-workspace ${mode === 'raw' ? 'raw read' : mode}: ${found.error}`);
        return problem(res, 400, found.error);
      }
      let file, stats;
      try {
        file = await fs.realpath(found.resolved);
        stats = await fs.stat(file);
      } catch (error) {
        if (mode === 'stat' && optional && ['ENOENT', 'ENOTDIR', 'EINVAL', 'ENAMETOOLONG'].includes(text(code(error)))) {
          return res.json({ path: name, exists: false });
        }
        throw error;
      }
      if (!stats.isFile()) return problem(res, 400, 'Specified path is not a file');
      if (mode === 'stat') return res.json({ path: file, isFile: true, size: stats.size, mtimeMs: stats.mtimeMs });
      if (mode === 'read') {
        const content = await readTextFile(fs, file, stats.size);
        res.setHeader('X-File-Encoding', content.encoding);
        return res.type('text/plain').send(content.text);
      }
      if (preview) {
        const readRoot = managed.some(root => path.resolve(root) === found.base) ? path.dirname(file) : await fs.realpath(found.base);
        const duration = prune(grants, Date.now(), 256);
        const grant = (crypto ?? globalThis.crypto).randomUUID();
        const expiresAt = Date.now() + duration;
        grants.set(grant, { base: found.base, readRoot, expiresAt });
        return res.json({ grant, expiresAt });
      }
      const ext = path.extname(file).toLowerCase();
      const type = ext === '.xhtml' ? 'application/xhtml+xml' : mime(ext);
      setRawFileHeaders(res, type, path.basename(file), req.query.download === 'true');
      return await stream(req, res, file, stats.size, type);
    } catch (error) {
      if (code(error) === 'ENOENT' && (!preview || error instanceof Error)) {
        if (optional && mode === 'read') return res.type('text/plain').send('');
        if (optional && mode === 'stat') return res.json({ path: name, exists: false });
        return problem(res, 404, 'File not found');
      }
      if (denied(error)) return permission(res, 'Access to file denied');
      if (preview) {
        console.error('Failed to grant file preview:', error);
        return problem(res, 500, 'Failed to grant file preview');
      }
      if (mode === 'raw') {
        console.error('Failed to read raw file:', error);
        return problem(res, 500, field(error, 'message') || 'Failed to read file');
      }
      return fail(res, error, `${mode} file`);
    }
  };
  mount(app, {
    async search(req, res) {
      res.setHeader('Cache-Control', 'no-store');
      const query = text(req.query.query);
      const options = searchOptions(req.query, 60);
      let dir = text(req.query.directory).trim();
      let physical;
      try {
        if (!dir) {
          const current = await project(req);
          if (!current.directory) return problem(res, 400, current.error || 'Active workspace is required');
          dir = current.requestedDirectory || current.directory;
        }
        dir = path.resolve(normalize(dir));
        physical = await real.resolve(dir);
        if (!(await fs.stat(physical)).isDirectory()) return notDir(res);
      } catch (error) { return directoryError(res, error, 'search files'); }
      const runtime = createFsSearchRuntime({ fsPromises: fs, path, spawn: startGit, resolveGitBinaryForSpawn: git, workspaceSearch: true });
      const controller = new AbortController();
      res.on('close', () => controller.abort());
      if (res.destroyed) controller.abort();
      const files = await runtime.searchFilesystemFiles(physical, { query, ...options, signal: controller.signal }).catch(error => {
        if (!controller.signal.aborted) throw error;
      });
      if (!files) return;
      return res.json({ files: files.map(({ name, relativePath, extension }) => ({ name, path: path.join(dir, relativePath), relativePath, extension })) });
    },
    async 'find-in-files'(req, res) {
      res.setHeader('Cache-Control', 'no-store');
      const query = text(req.query.query);
      if (!query.trim() || query.length > CONTENT_SEARCH_MAX_QUERY_LENGTH) return problem(res, 400, 'A search query is required');
      const options = searchOptions(req.query, CONTENT_SEARCH_DEFAULT_LIMIT);
      const current = await project(req);
      if (!current.directory) return problem(res, 400, current.error || 'Active workspace is required');
      const controller = new AbortController();
      res.on('close', () => controller.abort());
      const result = await search.searchFileContents(current.directory, {
        resultRoot: current.requestedDirectory, query, regex: req.query.regex === 'true', ...options, signal: controller.signal,
      });
      switch (result.status) {
        case 'ok': return res.json({ matches: result.matches, stopped: result.stopped });
        case 'unavailable': return problem(res, 501, 'ripgrep is not available on this server', 'search-unavailable');
        case 'aborted': return;
        case 'invalid-pattern': return problem(res, 400, result.message, 'invalid-pattern');
        default: return problem(res, 500, result.message, 'search-failed');
      }
    },
    async 'directory-stats'(req, res) {
      res.setHeader('Cache-Control', 'no-store');
      const input = field(req.body, 'paths');
      const paths = Array.isArray(input) ? input.filter(v => v != null).map(v => String(v).trim()).filter(Boolean) : [];
      if (!paths.length) return problem(res, 400, 'paths array is required');
      if (paths.length > 200) return problem(res, 400, 'Too many paths');
      return res.json({ results: await Promise.all(paths.map(async name => {
        const invalid = (reason: string) => ({ path: name, isDirectory: false, reason });
        try {
          const dir = path.resolve(normalize(name));
          const stats = await whileReachable(dir, () => fs.stat(dir, { bigint: true }));
          if (!stats.isDirectory()) return invalid('not-directory');
          const realPath = await whileReachable(dir, () => projectRealpath(dir)).catch(() => null);
          return { path: name, isDirectory: true, ...(realPath && { realPath }), ...(stats.ino ? { fileId: `${stats.dev}:${stats.ino}` } : {}) };
        } catch (error) {
          if (code(error) === 'ENOENT') return invalid('not-found');
          if (code(error) === 'ENOTDIR') return invalid('not-directory');
          return invalid(denied(error) ? 'denied' : 'unknown');
        }
      })) });
    },
    stat: fileHandler('stat'), read: fileHandler('read'), raw: fileHandler('raw'), preview: fileHandler('preview'),
    async previewFile(req, res) {
      const id = req.params[0];
      const grant = grants.get(id);
      if (!grant || grant.expiresAt <= Date.now()) {
        grants.delete(id);
        return problem(res, 403, 'Preview grant is invalid or expired');
      }
      grant.expiresAt = Date.now() + 600000;
      const outside = () => problem(res, 403, 'File is outside preview read root');
      try {
        const found = resolve(path, normalize(path.resolve('/', req.params[1])), [grant.base], within);
        if (!found.ok) return outside();
        const file = await fs.realpath(found.resolved);
        if (!within(file, grant.readRoot)) return outside();
        const stats = await fs.stat(file);
        if (!stats.isFile()) return problem(res, 400, 'Specified path is not a file');
        if (stats.size > 104857600) return problem(res, 413, 'File too large to serve');
        const type = mime(path.extname(file).toLowerCase());
        setPreviewHeaders(res);
        if (type === 'text/html') return res.type(type).send(injectPreviewBridge(await fs.readFile(file)));
        res.setHeader('Accept-Ranges', 'bytes');
        return await stream(req, res, file, stats.size, type);
      } catch (error) {
        if (code(error) === 'ENOENT') return problem(res, 404, 'File not found');
        return denied(error) ? permission(res, 'Access to file denied') : fail(res, error, 'serve file');
      }
    },
  }, /^\/api\/fs\/preview\/([^/]+)\/(.+)$/);
  const shared = { fsPromises: fs, path, os, resolveWorkspaceTarget: target, isOsPermissionError: denied, sendOsPermissionDenied: permission };
  registerTextFileRoutes(app, shared);
  registerRemovalRoutes(app, {
    ...shared, chatsRoots, resolveProjectDirectory: project, openCodeSharesFilesystem: deps.openCodeSharesFilesystem,
    listUntrackedFolders: dir => listUntrackedFolders(startGit, git(), dir, timeout),
  });
  mount(app, {
    async upload(req, res) {
      const name = text(req.query?.path);
      if (!name.trim()) return problem(res, 400, 'Path is required');
      if (!String(req.headers?.['content-type'] || '').toLowerCase().startsWith('application/octet-stream')) {
        return problem(res, 415, 'Content-Type must be application/octet-stream');
      }
      const maxBytes = Math.floor(configured('OPENCHAMBER_FS_UPLOAD_MAX_BYTES', 104857600));
      const large = () => res.status(413).json({ error: `File exceeds maximum size of ${maxBytes} bytes`, reason: 'too-large', maxBytes });
      const conflict = () => problem(res, 409, 'File already exists', 'already-exists');
      const outside = () => problem(res, 403, 'Access denied', 'outside-workspace');
      const size = Number(req.headers?.['content-length']);
      if (Number.isFinite(size) && size > maxBytes) { req.resume?.(); return large(); }
      const overwrite = req.query.overwrite === 'true';
      try {
        const found = await target(req, name);
        if (!found.ok) return problem(res, 400, found.error);
        const base = await fs.realpath(found.base).catch(() => path.resolve(found.base));
        const parent = await fs.realpath(path.dirname(found.resolved));
        if (!within(parent, base)) return outside();
        const existing = await fs.realpath(found.resolved).catch(missing);
        const file = existing || path.join(parent, path.basename(found.resolved));
        if (!within(file, base)) return outside();
        if (existing) {
          if ((await fs.stat(existing)).isDirectory()) return problem(res, 400, 'Specified path is a directory');
          if (!overwrite) { req.resume?.(); return conflict(); }
        }
        const temp = `${file}.upload-${crypto.randomUUID()}`;
        const handle = await fs.open(temp, 'wx');
        try {
          let received = 0;
          try {
            for await (const chunk of req) {
              const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
              received += data.length;
              if (received > maxBytes) {
                req.resume?.();
                throw Object.assign(new Error('Upload exceeds the maximum allowed size'), { uploadTooLarge: true });
              }
              for (let offset = 0; offset < data.length;) {
                const { bytesWritten } = await handle.write(data, offset, data.length - offset, null);
                if (!Number.isFinite(bytesWritten) || bytesWritten <= 0) throw new Error('Failed to write upload');
                offset += bytesWritten;
              }
            }
          } catch (error) {
            await handle.close().catch(() => {});
            throw error;
          }
          await handle.close();
          if (overwrite) await fs.rename(temp, file);
          else {
            await fs.link(temp, file);
            await fs.unlink(temp).catch(() => {});
          }
        } catch (error) {
          await fs.unlink(temp).catch(() => {});
          throw error;
        }
        return res.json({ success: true, path: found.resolved });
      } catch (error) {
        if (code(error) === 'EEXIST') return conflict();
        if (code(error) === 'ENOENT') return problem(res, 404, 'Destination directory not found', 'not-found');
        if (field(error, 'uploadTooLarge')) return large();
        if (code(error) === 'EISDIR' || code(error) === 'ENOTDIR') return problem(res, 400, 'Specified path is a directory');
        return denied(error) ? permission(res, 'Access denied') : fail(res, error, 'upload file');
      }
    },
    async rename(req, res) {
      const oldPath = text(field(req.body, 'oldPath'));
      const newPath = text(field(req.body, 'newPath'));
      if (!oldPath || !newPath) return problem(res, 400, oldPath ? 'newPath is required' : 'oldPath is required');
      try {
        const from = await target(req, oldPath);
        if (!from.ok) return problem(res, 400, from.error);
        const to = await target(req, newPath);
        if (!to.ok) return problem(res, 400, to.error);
        if (from.base !== to.base) return problem(res, 400, 'Source and destination must share the same workspace root');
        const pair = await containedRenamePaths(from, to, deps);
        if (!pair) return problem(res, 403, 'Access denied');
        if (from.resolved !== to.resolved && within(to.resolved, from.resolved)) return problem(res, 400, 'Cannot move a folder into itself');
        const { sourcePath, destinationPath } = pair;
        const [a, b] = await Promise.all([fs.lstat(sourcePath), fs.lstat(destinationPath).catch(missing)]);
        const fold = (name: string) => name.normalize('NFC').toLowerCase();
        if (b && (a.dev !== b.dev || a.ino !== b.ino || fold(sourcePath) !== fold(destinationPath))) {
          return problem(res, 409, 'Destination path already exists', 'already-exists');
        }
        await fs.rename(sourcePath, destinationPath);
        return res.json({ success: true, path: to.resolved });
      } catch (error) {
        if (code(error) === 'ENOENT') return problem(res, 404, 'Source path not found', 'not-found');
        return denied(error) ? permission(res, 'Access denied') : fail(res, error, 'rename path');
      }
    },
  });
  registerRevealRoutes(app, { fsPromises: fs, path, platform: deps.platform ?? process.platform, spawn, sendOsPermissionDenied: permission });
  async function run(command: string, resolvedCwd: string, maxOutputBytes: number, shell: string, shellFlag: string) {
    const normalized = command.trim().replace(/\s+/g, ' ');
    const read = gitRead(normalized);
    async function launch() {
      const env = { ...process.env, PATH: buildAugmentedPath() };
      const execEnv = environmentRuntime ? await environmentRuntime.applyToDirectory(resolvedCwd, env, { refresh: !read }) : env;
      return runCommandInDirectory({ shell, shellFlag, command, resolvedCwd, spawn, maxOutputBytes, execEnv, commandTimeoutMs });
    }
    if (!read || !ttl) return launch();
    const key = resolvedCwd + normalized;
    const hit = results.get(key);
    if (hit && Date.now() - hit.at >= ttl) results.delete(key);
    else if (hit && hit.result.capturedBytes <= maxOutputBytes) {
      results.delete(key);
      results.set(key, hit);
      return { ...hit.result, command };
    }
    const id = `${maxOutputBytes}:${key}`;
    const current = pending.get(id);
    if (current) return { ...await current, command };
    const order = ++sequence;
    const next = launch().then(result => {
      if (result.success && !result.outputTruncated) cache(results, key, { at: Date.now(), sequence: order, result });
      return result;
    }).finally(() => pending.delete(id));
    pending.set(id, next);
    return next;
  }
  mount(app, {
    async exec(req, res) {
      const commands = field(req.body, 'commands');
      const cwd = text(field(req.body, 'cwd'));
      if (!Array.isArray(commands) || !commands.length) return problem(res, 400, 'Commands array is required');
      if (!cwd) return problem(res, 400, 'Working directory (cwd) is required');
      if (ttl) {
        const now = Date.now();
        for (const [id, entry] of results) if (now - entry.at > ttl) results.delete(id);
      }
      try {
        if (field(req.body, 'background') === true) {
          console.warn('Rejected background /api/fs/exec request');
          return problem(res, 400, 'Background command execution is not allowed');
        }
        const found = await target(req, path.resolve(normalize(cwd)));
        if (!found.ok) {
          console.warn(`Rejected /api/fs/exec outside workspace: ${found.error}`);
          return problem(res, 403, found.error);
        }
        if (!(await fs.stat(found.resolved)).isDirectory()) return problem(res, 400, 'Specified cwd is not a directory');
        const windows = process.platform === 'win32';
        const shell = process.env.SHELL || (windows ? 'cmd.exe' : '/bin/sh');
        const id = crypto.randomUUID();
        const output: CommandResult[] = [];
        let remaining = EXEC_JOB_MAX_OUTPUT_BYTES;
        for (const command of commands) {
          if (!text(command).trim()) {
            output.push({ command, success: false, error: 'Invalid command' });
            continue;
          }
          try {
            const { capturedBytes, ...result } = await run(command, found.resolved, remaining, shell, windows ? '/c' : '-c');
            remaining -= capturedBytes;
            output.push(result);
          } catch (error) {
            output.push({ command, success: false, error: field(error, 'message') || 'Command execution failed' });
          }
        }
        return res.type('application/json').send(jobs.complete(id, output));
      } catch (error) { return fail(res, error, 'execute commands'); }
    },
    'exec/:jobId'(req, res) {
      const id = text(req.params?.jobId);
      if (!id) return problem(res, 400, 'Job id is required');
      const body = jobs.get(id);
      return body ? res.type('application/json').send(body) : problem(res, 404, 'Job not found');
    },
    async list(req, res) {
      const raw = text(req.query.path).trim() || os.homedir();
      let requested = '', physical = '';
      try {
        requested = path.resolve(normalize(raw));
        physical = await real.resolve(requested);
        if (!(await fs.stat(physical)).isDirectory()) return notDir(res);
        const items = await fs.readdir(physical, { withFileTypes: true });
        const hidden = new Set<string>();
        if (req.query.respectGitignore === 'true') {
          const names = await listGitIgnoredNames(startGit, git(), physical, items.map(item => item.name), timeout);
          for (const name of names) hidden.add(path.join(physical, name));
        }
        const entries = await Promise.all(items.map(async item => {
          const file = path.join(physical, item.name);
          if (hidden.has(file)) return null;
          let isDirectory = item.isDirectory();
          const isSymbolicLink = item.isSymbolicLink();
          if (!isDirectory && isSymbolicLink) {
            try { isDirectory = (await fs.stat(file)).isDirectory(); } catch { isDirectory = false; }
          }
          return { name: item.name, path: path.join(requested, item.name), isDirectory, isFile: item.isFile(), isSymbolicLink };
        }));
        return res.json({ path: requested, entries: entries.filter(Boolean) });
      } catch (error) {
        if (code(error) !== 'ENOENT') console.error('Failed to list directory:', error);
        else if ([physical, requested, raw].some(dir => dir.replaceAll('\\', '/').replace(/\/+$/, '').endsWith('.opencode/plans'))) {
          return res.json({ path: requested || physical || raw, entries: [] });
        }
        return directoryError(res, error, 'list directory');
      }
    },
    async 'git-dirs'(req, res) {
      const raw = text(req.query.path).trim();
      if (!raw) return problem(res, 400, 'Path is required');
      try {
        const found = await target(req, raw);
        if (!found.ok) return problem(res, 400, found.error);
        if (!(await fs.stat(found.resolved)).isDirectory()) return notDir(res);
        const { repositories, complete } = await findGitDirectories({
          rootPath: found.resolved, fsPromises: fs, path, readIgnoredFolders: readIgnoredFoldersWithin(startGit, git(), timeout),
        });
        return res.json({ path: found.resolved, repositories: repositories.map(dir => ({ path: dir, name: path.basename(dir) })), complete });
      } catch (error) {
        if (code(error) !== 'ENOENT' && !denied(error)) console.error('Failed to find git directories:', error);
        return directoryError(res, error, 'find git directories');
      }
    },
  });
}
