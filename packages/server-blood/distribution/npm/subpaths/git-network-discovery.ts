import { binding } from './native.js';
import { needed, stale, type Transport } from './git-network-transport.js';
import type { Files } from './git-network-files.js';
import { awaitMutation, awaitPhase, operationError, phaseError } from './lib/git/network-phase.js';
import { createGitlinksStream, SUBMODULE_DISCOVERY_LIMITS as limits } from './lib/git/submodule-discovery.js';
import { parseHydrationSubmodules, resolveHydrationSubmodule, withDerivedFromRemote } from './lib/git/hydration-results.js';
import { createLfsFileScanner, discoverLfs, LFS_DISCOVERY_LIMITS, type LfsObjectEntry } from './lib/git/lfs-discovery.js';
import { fingerprintRemoteUrl, redactRemoteUrl } from './lib/source-control/url-redaction.js';
import { normalizeGitOutputPath } from './lib/git/output-path.js';
import { GIT_COMMON_DIR_ARGS } from './lib/git/worktree-type.js';
import { readWorktreeRecords } from './lib/git/worktree-registry.js';
import { directoryReachability } from './lib/directory-reachability/index.js';
import type { ExecutionControls, HydrationInspectionInput } from './lib/git/network-execution-contracts.js';
import type { HydrationInspection, HydrationRequirement, HydrationTransfer } from './lib/git/network-plan-contracts.js';
type Controls = ExecutionControls | undefined;
type Manifest = ReturnType<typeof parseHydrationSubmodules>;
type Scan = ReturnType<ReturnType<typeof createLfsFileScanner>['result']>;
type Entry = { file: string; oid?: string };
const stageZero = binding<(record: string, previous?: string) => Entry | null | undefined>('git.indexStageZero');
const invalid = (message: string) => operationError('INVALID_REQUEST', message, 409);
const excessive = (message: string) => operationError('LFS_DISCOVERY_LIMIT_EXCEEDED', message, 409);
const unsafe = () => operationError('INVALID_SUBMODULE_GITLINK', 'Submodule checkout path is not a real directory', 409);
export const display = (raw: string) => ({ displayUrl: redactRemoteUrl(raw), fingerprint: fingerprintRemoteUrl(raw) });
export const relative = (prefix: string, file: string) => prefix ? `${prefix}/${file}` : file;
function indexStream(scanner: ReturnType<typeof createLfsFileScanner>) {
  const { maxBatchBytes, fileBatchSize } = LFS_DISCOVERY_LIMITS;
  let remainder: Buffer = Buffer.alloc(0);
  let previous: string | undefined;
  let batch = new Map<string, LfsObjectEntry>();
  let bytes = 0;
  async function flush() {
    if (batch.size) await scanner.scanBatch([...batch.keys()], batch);
    batch = new Map();
    bytes = 0;
  }
  async function write(chunk: Buffer) {
    const data = remainder.length ? Buffer.concat([remainder, chunk]) : Buffer.from(chunk);
    let start = 0;
    for (let end = data.indexOf(0); end !== -1; end = data.indexOf(0, start)) {
      const record = data.toString('utf8', start, end);
      start = end + 1;
      if (record.includes('\ufffd')) throw invalid('Tracked-file listing is not valid UTF-8');
      const entry = stageZero(record, previous);
      if (entry === null) throw invalid('Tracked-file listing is invalid');
      if (!entry) continue;
      previous = entry.file;
      if (!entry.oid) continue;
      const size = Buffer.byteLength(entry.file) + 32;
      if (size > maxBatchBytes) throw excessive('Tracked path exceeds its byte limit');
      if (batch.size >= fileBatchSize || bytes + size > maxBatchBytes) await flush();
      batch.set(entry.file, { oid: entry.oid, type: 'blob' });
      bytes += size;
    }
    remainder = data.subarray(start);
    if (remainder.length > maxBatchBytes) throw excessive('Tracked-file listing record exceeds its byte limit');
  }
  async function complete() {
    if (remainder.length) throw invalid('Tracked-file listing is incomplete');
    await flush();
    return scanner.result();
  }
  return { write, complete };
}
export type Discovery = ReturnType<typeof networkDiscovery>;
export function networkDiscovery({ localGit, platform }: Transport, { io, paths }: Files, timeout: number) {
  const stat = (file: string) => io.lstat(file).catch(cause => {
    if (cause?.code !== 'ENOENT') throw cause;
    return null;
  });
  async function location(directory: string, file: string) {
    let path = directory;
    for (const part of file.split('/')) {
      path = paths.join(path, part);
      const info = await stat(path);
      if (!info) return { path: paths.join(directory, file), exists: false, ownsRepository: false };
      if (!info.isDirectory() || info.isSymbolicLink()) throw unsafe();
    }
    return { path, exists: true, ownsRepository: Boolean(await stat(paths.join(path, '.git'))) };
  }
  async function parents(directory: string, file: string, controls: ExecutionControls, deadline: number) {
    let root = directory;
    for (const part of file.split('/').slice(0, -1)) {
      root = paths.join(root, part);
      if (!await stat(root)) await awaitMutation(() => io.mkdir(root), controls, deadline);
      const info = await awaitPhase(() => io.lstat(root), controls, deadline);
      if (!info.isDirectory() || info.isSymbolicLink()) throw unsafe();
    }
  }
  async function manifest(directory: string, recursionDepth: number, prefix: string, controls: Controls, deadline: number): Promise<Manifest> {
    const gitmodulesConfig = await localGit(directory, ['config', '--blob', 'HEAD:.gitmodules', '--null', '--get-regexp', '^submodule\\..*\\.(path|url|update)$'],
      controls, deadline, { allowedCodes: [0, 1, 128] });
    const stream = createGitlinksStream();
    await localGit(directory, ['ls-tree', '-rz', '--full-tree', 'HEAD'], controls, deadline, { onStdout: data => stream.write(data) });
    return parseHydrationSubmodules({ gitmodulesConfig, gitlinks: stream.complete(), recursionDepth }, prefix);
  }
  async function scan(directory: string, tree: Manifest, controls: Controls, deadline: number): Promise<Scan | null> {
    const scanner = createLfsFileScanner((args, input) => localGit(directory, args, controls, deadline,
      { input, rawOutput: true, maxOutputBytes: LFS_DISCOVERY_LIMITS.maxBatchBytes }), tree.modules.map(child => child.path));
    const stream = indexStream(scanner);
    await localGit(directory, ['ls-files', '-z', '--stage'], controls, deadline, { onStdout: stream.write });
    const result = await stream.complete();
    return result.attributesOutput || result.pointerSamples.length || !result.pointerScanComplete ? result : null;
  }
  async function discover(directory: string, files: Scan, gitRemoteName: string,
    gitRemoteUrl: string, controls: Controls, deadline: number) {
    const optional = { allowedCodes: [0, 1, 128] };
    const lfsConfigOutput = await localGit(directory, ['config', '--blob', 'HEAD:.lfsconfig', '--null', '--get-regexp',
      '^(lfs\\.url|remote\\..*\\.lfsurl)$'], controls, deadline, optional);
    const effectiveConfigOutput = await localGit(directory, ['config', '--includes', '--null', '--get-regexp',
      '^(lfs\\.|filter\\.lfs\\.|remote\\..*\\.lfsurl$)'], controls, deadline, { allowedCodes: [0, 1] });
    const remoteLfsUrls = effectiveConfigOutput.split('\0').flatMap(row => {
      const match = /^remote\.(.*)\.lfsurl\n([^]*)$/i.exec(row);
      return match ? [{ remote: needed(match[1]), url: needed(match[2]) }] : [];
    });
    const version = await localGit(directory, ['lfs', 'version'], controls, deadline, optional);
    const result = discoverLfs({ ...files, lfsConfigOutput, effectiveConfigOutput, gitRemoteName, gitRemoteUrl, remoteLfsUrls,
      lfsBinaryAvailable: Boolean(version.trim()) });
    if (!result.needed) return null;
    if (result.endpoint.status !== 'resolved') throw new TypeError('Required LFS endpoint is missing');
    return { rawEndpoint: result.endpoint.candidate.endpoint, derived: result.endpoint.source === 'git-remote' ? gitRemoteUrl : undefined,
      missing: result.client.status === 'missing', cleanFilter: result.cleanFilter };
  }
  async function head(directory: string, controls: Controls, deadline: number) {
    return (await localGit(directory, ['rev-parse', '--verify', 'HEAD'], controls, deadline)).trim().toLowerCase();
  }
  async function inspect({ directory, parentEndpoint, parentRemoteName, controls, deadline = Date.now() + timeout }: HydrationInspectionInput):
    Promise<Readonly<Required<HydrationInspection>>> {
    const requirements: HydrationRequirement[] = [];
    const transfers: HydrationTransfer[] = [];
    let sourceRequired = false;
    function add(kind: HydrationRequirement['kind'], path: string, rawEndpoint: string, missing = false, derived?: string) {
      if (requirements.length >= limits.maxPublicRecords) throw operationError('INVALID_REQUEST', 'Checkout hydration requirement limit exceeded', 400);
      const item = { kind, path, endpoint: display(rawEndpoint) };
      requirements.push(item);
      if (!missing) transfers.push(withDerivedFromRemote({ ...item, rawEndpoint }, derived));
    }
    async function visit(root: string, url: string | undefined, remote: string | undefined, prefix: string, depth: number): Promise<string> {
      if (depth > limits.maxRecursionDepth) throw operationError('INVALID_REQUEST', 'Submodule recursion exceeds its depth limit', 400);
      const sha = await head(root, controls, deadline);
      if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(sha)) throw stale('Checkout HEAD is invalid');
      const tree = await manifest(root, 0, prefix, controls, deadline);
      const files = await scan(root, tree, controls, deadline);
      const children = tree.modules.map(child => ({ ...child, endpoint: url && remote ? resolveHydrationSubmodule(child, url, prefix).endpoint : undefined }));
      if ((!url || !remote) && (files || children.length)) sourceRequired = true;
      if (files && url && remote) {
        const lfs = await discover(root, files, remote, url, controls, deadline);
        if (lfs) add('lfs', prefix || '.', lfs.rawEndpoint, lfs.missing, lfs.derived);
      }
      if (await head(root, controls, deadline) !== sha) throw stale('Checkout changed during hydration inspection');
      for (const child of children) {
        const file = relative(prefix, child.path);
        const found = await location(root, child.path).catch(cause => {
          if (cause?.code !== 'INVALID_SUBMODULE_GITLINK') throw cause;
          return null;
        });
        if (!found) continue;
        if (!found.ownsRepository) {
          if (child.endpoint) add('submodule', file, child.endpoint);
          continue;
        }
        const revision = await head(found.path, controls, deadline).catch(cause => {
          if (cause?.timedOut || cause?.cancelled) throw cause;
          return null;
        });
        if (revision === child.gitlink && child.endpoint) await visit(found.path, child.endpoint, 'origin', file, depth + 1);
      }
      return sha;
    }
    const headSha = await visit(directory, parentEndpoint, parentRemoteName, '', 0);
    return Object.freeze({ headSha, requirements, transfers, sourceRequired });
  }
  function references(root: string, controls: ExecutionControls) {
    const known = new Map<string, Promise<string | null>>();
    let roots: Promise<string[]> | undefined;
    function common(directory: string, deadline: number) {
      const pending = known.get(directory) ?? localGit(directory, GIT_COMMON_DIR_ARGS, controls, deadline).then(output => {
        const value = normalizeGitOutputPath(output.replace(/^--path-format=absolute\r?\n/, '').replace(/\r?\n$/, ''), platform);
        return value ? paths.resolve(directory, value) : null;
      }).catch(() => null);
      known.set(directory, pending);
      return pending;
    }
    async function worktrees(deadline: number) {
      const dir = await common(root, deadline);
      if (!dir) return [];
      const records = await awaitPhase(() => readWorktreeRecords(dir, { skipOffline: true, limit: 16 }), controls, deadline).catch(() => []);
      const available = records.map(record => record.worktree);
      if (paths.basename(dir) === '.git') available.unshift(paths.dirname(dir));
      return [...new Set(available)].filter(item => item !== root);
    }
    return async (directory: string, name: string, file: string, until: number) => {
      const deadline = Math.min(until, Date.now() + 1000);
      const dir = await common(directory, deadline);
      if (dir && name.split(/[\\/]/).every(part => part && part !== '..' && part !== '.' && (platform !== 'win32' || !/:|[. ]$/.test(part)))) {
        const shared = paths.join(dir, 'modules', name);
        if (await awaitPhase(() => io.lstat(paths.join(shared, 'objects')), controls, deadline).then(info => info.isDirectory(), () => false)) return shared;
      }
      roots ??= worktrees(deadline);
      return Promise.any((await roots).map(parent => awaitPhase(async () => {
        if (await directoryReachability.check(parent) !== 'available' || phaseError(controls, deadline)) throw unsafe();
        const child = await location(parent, file);
        if (!child.ownsRepository) throw unsafe();
        return child.path;
      }, controls, deadline))).catch(() => null);
    };
  }
  return { location, parents, manifest, scan, discover, head, inspect, references };
}
