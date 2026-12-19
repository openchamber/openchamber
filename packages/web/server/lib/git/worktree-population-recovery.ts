import fs from 'fs';
import path from 'path';
import { fingerprintRemoteUrl } from '../source-control/url-redaction.js';
import type { CheckoutObjectsInput } from './checkout-objects.js';
import { normalizeDiscoveryEndpoint } from './discovery-endpoint.js';
import { gitfileTarget } from './gitfile.js';
import { isPlainObject } from '../shared/object-guards.js';
import { normalizeGitOutputPath } from './output-path.js';
import type {
  BootstrapStore,
  GitCommandOptions,
  GitCommandResult,
  WorktreeBootstrapState,
} from './service-contracts.js';

const fsp = fs.promises;

const WORKTREE_PROMISOR_INSPECTION_TIMEOUT_MS = 60_000;
const FAILED_RECOVERY_RETRY_MS = 5_000;
const WORKTREE_BOOTSTRAP_FAILED = 'failed';
const WORKTREE_BOOTSTRAP_READY = 'ready';
const WORKTREE_BOOTSTRAP_PHASE_DIRECTORY_CREATED = 'directory-created';
const WORKTREE_BOOTSTRAP_PHASE_GIT_READY = 'git-ready';

const STRIPPED_GIT_ENV_PATTERN = /^(?:GIT_CONFIG(?:_(?:PARAMETERS|COUNT|KEY_.*|VALUE_.*|GLOBAL|SYSTEM|NOSYSTEM))?|GIT_TRACE.*|GIT_ASKPASS|SSH_ASKPASS|GIT_SSH(?:_COMMAND|_VARIANT)?|GIT_PROXY_COMMAND)$/i;
const MANAGED_NO_NETWORK_ENV_KEYS = new Set([
  'GIT_ALLOW_PROTOCOL',
  'GIT_LFS_SKIP_SMUDGE',
  'GIT_NO_LAZY_FETCH',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_TERMINAL_PROMPT',
  'SSH_ASKPASS_REQUIRE',
]);
const EXPLICIT_FALSE_BOOLS = new Set(['0', 'false', 'no', 'off']);
const EXPLICIT_TRUE_BOOLS = new Set(['1', 'true', 'yes', 'on']);
const LOCAL_DANGEROUS_CONFIG_PATTERN = '^(core\\.(sshcommand|askpass|gitproxy|fsmonitor|hookspath)|credential(\\..*)?\\.(helper|askpass)|http(\\..*)?\\.(proxy|extraheader|cookiefile|savecookies|emptyauth|delegation|ssl.*)|remote\\..*\\.(uploadpack|proxy)|uploadpack\\..*|protocol\\..*|url\\..*\\.(insteadof|pushinsteadof)|include\\..*|includeif\\..*)$';
const CARRIED_FILES_NAME = 'openchamber-carried-files.json';
const CHECKOUT_FAILURE_NAME = 'openchamber-checkout-failure.json';

type WorktreeObjectTransfer = (input: Omit<CheckoutObjectsInput, 'repositoryAuthority'>) => Promise<{ state: string; error?: { code: string } }>;
let transferWorktreeObjects: WorktreeObjectTransfer | null = null;

export function configureWorktreeObjectTransfer(transfer: WorktreeObjectTransfer | null) {
  transferWorktreeObjects = transfer;
}

type ProjectWorktreeSetupCheck = (primaryDirectory: string) => Promise<boolean>;
let projectWorktreeSetupCheck: ProjectWorktreeSetupCheck | null = null;

export function configureProjectWorktreeSetupCheck(check: ProjectWorktreeSetupCheck | null) {
  projectWorktreeSetupCheck = check ?? null;
}

export const createProjectWorktreeSetupCheck = ({
  listProjects,
  readProjectSetup,
}: {
  listProjects: () => Promise<readonly { id: string; path: string }[]>;
  readProjectSetup: (projectId: string) => Promise<{ setupWorktree: readonly string[]; personal: { setupWorktree: readonly string[] } }>;
}): ProjectWorktreeSetupCheck => async (primaryDirectory: string) => {
  const projects = await listProjects();
  const canonicalPrimary = await fsp.realpath(primaryDirectory).catch(() => path.resolve(primaryDirectory));
  for (const project of projects) {
    const canonicalProject = await fsp.realpath(project.path).catch(() => path.resolve(project.path));
    if (canonicalProject !== canonicalPrimary && !canonicalProject.startsWith(`${canonicalPrimary}${path.sep}`)) continue;
    const setup = await readProjectSetup(project.id);
    if (setup.setupWorktree.length > 0 || setup.personal.setupWorktree.length > 0) return true;
  }
  return false;
};

const worktreeBootstrapRecoveryChecks = new Map<string, Promise<WorktreeBootstrapState>>();
const failedRecoveryChecks = new Map<string, { failure: WorktreeBootstrapState; retryAt: number }>();

const WORKTREE_POPULATE_CONFIG: [string, string][] = [
  ['core.longpaths', 'true'],
  ['core.hooksPath', process.platform === 'win32' ? 'NUL' : '/dev/null'],
  ['core.fsmonitor', 'false'],
  ['submodule.recurse', 'false'],
  ['fetch.recurseSubmodules', 'false'],
  ['filter.lfs.process', ''],
  ['filter.lfs.smudge', ''],
  ['filter.lfs.clean', ''],
  ['filter.lfs.required', 'false'],
];

export const WORKTREE_POPULATE_CONFIG_ARGS = WORKTREE_POPULATE_CONFIG.flatMap(([key, value]) => ['-c', `${key}=${value}`]);

export interface WorktreeGitDeps {
  buildGitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
  runGitCommand: (cwd: string, args: string[], options?: GitCommandOptions) => Promise<GitCommandResult>;
}

export interface WorktreeCheckoutInspectionDeps extends Pick<WorktreeGitDeps, 'buildGitEnv' | 'runGitCommand'> {
  toCanonicalBootstrapStateKey: (directory: string) => Promise<string>;
  gitProbeTimeoutMs: number;
}

export interface WorktreeRecoveryDeps extends WorktreeCheckoutInspectionDeps {
  worktreeBootstrapState: Map<string, WorktreeBootstrapState>;
  hasActiveWorktreeBootstrap: (directory: string) => Promise<boolean>;
  isRolledBackAttemptFailure: (state: WorktreeBootstrapState | undefined) => boolean;
  createReadyState: () => WorktreeBootstrapState;
  disposeInstance?: ((directory: string) => Promise<void>) | undefined;
  hasPendingWorktreeSetup?: ((directory: string) => Promise<boolean>) | undefined;
}

interface LocalPartialCloneRecord {
  promisor: Array<string | undefined>;
  partialCloneFilter: Array<string | undefined>;
  urls: Array<string | undefined>;
}

interface LocalPartialCloneConfig {
  partialCloneExtensions: Array<string | undefined>;
  records: Map<string, LocalPartialCloneRecord>;
}

export const buildWorktreeNoNetworkEnv = async (
  directory: string,
  buildGitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>,
) => {
  const env: NodeJS.ProcessEnv = { ...(await buildGitEnv(directory)) };
  for (const key of Object.keys(env)) {
    if (STRIPPED_GIT_ENV_PATTERN.test(key) || MANAGED_NO_NETWORK_ENV_KEYS.has(key.toUpperCase())) {
      delete env[key];
    }
  }
  env.GIT_ALLOW_PROTOCOL = '';
  env.GIT_LFS_SKIP_SMUDGE = '1';
  env.GIT_NO_LAZY_FETCH = '1';
  env.GIT_NO_REPLACE_OBJECTS = '1';
  env.GIT_TERMINAL_PROMPT = '0';
  env.SSH_ASKPASS_REQUIRE = 'never';
  return env;
};

const promisorAcquisitionError = () => Object.assign(
  new Error('Worktree files could not be downloaded from the partial-clone source'),
  { code: 'TRANSPORT_FAILED' },
);

const listMissingWorktreeObjects = async (
  directory: string,
  env: NodeJS.ProcessEnv,
  runGitCommand: WorktreeGitDeps['runGitCommand'],
) => {
  const result = await runGitCommand(directory, ['rev-list', '--objects', '--missing=print', '--no-walk', 'HEAD'], {
    env,
    timeoutMs: WORKTREE_PROMISOR_INSPECTION_TIMEOUT_MS,
  });
  if (!result.success) throw promisorAcquisitionError();
  const missing = new Set<string>();
  for (const line of result.stdout.split(/\r?\n/)) {
    if (!line.startsWith('?')) continue;
    const oid = line.slice(1);
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(oid)) throw promisorAcquisitionError();
    missing.add(oid);
  }
  return [...missing];
};

const parseLocalPartialCloneConfig = (output: string): LocalPartialCloneConfig => {
  if (output && !output.endsWith('\0')) throw promisorAcquisitionError();
  const partialCloneExtensions: Array<string | undefined> = [];
  const records = new Map<string, LocalPartialCloneRecord>();
  for (const entry of output.split('\0').filter(Boolean)) {
    const separator = entry.indexOf('\n');
    if (separator === 0) throw promisorAcquisitionError();
    const key = separator === -1 ? entry : entry.slice(0, separator);
    const value = separator === -1 ? undefined : entry.slice(separator + 1);
    if (/^extensions\.partialclone$/i.test(key)) {
      partialCloneExtensions.push(value);
      continue;
    }
    const match = key.match(/^remote\.(.+)\.(promisor|partialclonefilter|url)$/i);
    if (!match?.[1] || !match[2] || /[\0\r\n]/.test(match[1])) throw promisorAcquisitionError();
    const record = records.get(match[1]) ?? { promisor: [], partialCloneFilter: [], urls: [] };
    const field = match[2].toLowerCase();
    if (field === 'promisor') record.promisor.push(value);
    else if (field === 'partialclonefilter') record.partialCloneFilter.push(value);
    else record.urls.push(value);
    records.set(match[1], record);
  }
  return { partialCloneExtensions, records };
};

const readLocalPartialCloneConfig = async (
  directory: string,
  env: NodeJS.ProcessEnv,
  runGitCommand: WorktreeGitDeps['runGitCommand'],
): Promise<LocalPartialCloneConfig> => {
  const result = await runGitCommand(directory, [
    'config', '--local', '--no-includes', '--null', '--get-regexp',
    '^(extensions\\.partialclone|remote\\..*\\.(promisor|partialclonefilter|url))$',
  ], {
    env,
    timeoutMs: WORKTREE_PROMISOR_INSPECTION_TIMEOUT_MS,
  });
  if (!result.success && result.exitCode !== 1) throw promisorAcquisitionError();
  return parseLocalPartialCloneConfig(result.stdout);
};

const isPartialCloneConfig = (config: LocalPartialCloneConfig) => {
  if (config.partialCloneExtensions.length > 0) return true;
  for (const record of config.records.values()) {
    if (record.partialCloneFilter.length > 0) return true;
    if (record.promisor.some((value) => value === undefined || !EXPLICIT_FALSE_BOOLS.has(value.trim().toLowerCase()))) {
      return true;
    }
  }
  return false;
};

const hasControlCharacter = (value: string, includeSpace = false) => [...value].some((character) => {
  const code = character.charCodeAt(0);
  return code <= (includeSpace ? 0x20 : 0x1f) || code === 0x7f;
});

const parsePromisorEndpoint = (value: string) => {
  const endpoint = value.trim();
  if (!endpoint || endpoint !== value || hasControlCharacter(endpoint, true) || endpoint.startsWith('-')) {
    throw promisorAcquisitionError();
  }
  if (/^file:\/\//i.test(endpoint)) {
    let url;
    try {
      url = new URL(endpoint);
    } catch {
      throw promisorAcquisitionError();
    }
    let localPath;
    try {
      localPath = decodeURIComponent(url.pathname);
    } catch {
      throw promisorAcquisitionError();
    }
    if (url.protocol !== 'file:' || url.username || url.password || url.search || url.hash
      || (url.hostname && url.hostname !== 'localhost') || hasControlCharacter(localPath)
      || !path.isAbsolute(localPath)) {
      throw promisorAcquisitionError();
    }
    return { endpoint, protocol: 'file' };
  }
  try {
    const parsed = normalizeDiscoveryEndpoint(endpoint, { ownRemote: true });
    return { endpoint, protocol: parsed.kind };
  } catch {
    throw promisorAcquisitionError();
  }
};

const resolvePromisorAuthorityFromLocalConfig = (config: LocalPartialCloneConfig) => {
  const declared = [...config.records.entries()].filter(([, record]) => record.promisor.length > 0);
  const [candidate] = declared;
  if (declared.length !== 1 || !candidate) throw promisorAcquisitionError();
  const [remoteName, record] = candidate;
  if (config.partialCloneExtensions.length > 0) {
    if (config.partialCloneExtensions.length !== 1 || config.partialCloneExtensions[0] !== remoteName) {
      throw promisorAcquisitionError();
    }
  }
  if (record.promisor.length !== 1 || record.urls.length !== 1) throw promisorAcquisitionError();
  const [promisorValue] = record.promisor;
  const [localUrl] = record.urls;
  if (promisorValue === undefined || !EXPLICIT_TRUE_BOOLS.has(promisorValue.toLowerCase())
    || localUrl === undefined) {
    throw promisorAcquisitionError();
  }
  return { remoteName, ...parsePromisorEndpoint(localUrl) };
};

const assertNoDangerousConfigInScope = async (
  directory: string,
  scopeFlag: '--local' | '--worktree',
  env: NodeJS.ProcessEnv,
  runGitCommand: WorktreeGitDeps['runGitCommand'],
) => {
  const result = await runGitCommand(directory, [
    'config', scopeFlag, '--no-includes', '--null', '--name-only', '--get-regexp',
    LOCAL_DANGEROUS_CONFIG_PATTERN,
  ], { env, timeoutMs: WORKTREE_PROMISOR_INSPECTION_TIMEOUT_MS });
  if (!result.success && result.exitCode !== 1) throw promisorAcquisitionError();
  if (result.stdout && !result.stdout.endsWith('\0')) throw promisorAcquisitionError();
  if (result.stdout.split('\0').some(Boolean)) throw promisorAcquisitionError();
};

const isWorktreeConfigEnabled = async (
  directory: string,
  env: NodeJS.ProcessEnv,
  runGitCommand: WorktreeGitDeps['runGitCommand'],
) => {
  const result = await runGitCommand(directory, [
    'config', '--local', '--no-includes', '--null', '--get-regexp', '^extensions\\.worktreeconfig$',
  ], { env, timeoutMs: WORKTREE_PROMISOR_INSPECTION_TIMEOUT_MS });
  if (!result.success && result.exitCode !== 1) throw promisorAcquisitionError();
  if (result.stdout && !result.stdout.endsWith('\0')) throw promisorAcquisitionError();
  return result.stdout.split('\0').filter(Boolean).some((entry) => {
    const separator = entry.indexOf('\n');
    const value = separator === -1 ? undefined : entry.slice(separator + 1);
    return value === undefined || !EXPLICIT_FALSE_BOOLS.has(value.trim().toLowerCase());
  });
};

const assertSafePromisorConfig = async (
  directory: string,
  env: NodeJS.ProcessEnv,
  runGitCommand: WorktreeGitDeps['runGitCommand'],
) => {
  await assertNoDangerousConfigInScope(directory, '--local', env, runGitCommand);
  if (await isWorktreeConfigEnabled(directory, env, runGitCommand)) {
    await assertNoDangerousConfigInScope(directory, '--worktree', env, runGitCommand);
  }

  const rewrites = await runGitCommand(directory, [
    'config', '--includes', '--null', '--name-only', '--get-regexp', '^url\\..*\\.(insteadof|pushinsteadof)$',
  ], { env, timeoutMs: WORKTREE_PROMISOR_INSPECTION_TIMEOUT_MS });
  if (rewrites.exitCode !== 1 || rewrites.stdout) throw promisorAcquisitionError();
};

export const acquireMissingWorktreeObjects = async (directory: string, deps: WorktreeGitDeps) => {
  const noNetworkEnv = await buildWorktreeNoNetworkEnv(directory, deps.buildGitEnv);
  const initialLocalConfig = await readLocalPartialCloneConfig(directory, noNetworkEnv, deps.runGitCommand);
  if (!isPartialCloneConfig(initialLocalConfig)) return;

  const missing = await listMissingWorktreeObjects(directory, noNetworkEnv, deps.runGitCommand);
  if (missing.length === 0) return;

  await assertSafePromisorConfig(directory, noNetworkEnv, deps.runGitCommand);
  const { remoteName, endpoint, protocol } = resolvePromisorAuthorityFromLocalConfig(initialLocalConfig);
  if (!transferWorktreeObjects) throw promisorAcquisitionError();
  const confirm = async () => {
    await assertSafePromisorConfig(directory, noNetworkEnv, deps.runGitCommand);
    const current = resolvePromisorAuthorityFromLocalConfig(
      await readLocalPartialCloneConfig(directory, noNetworkEnv, deps.runGitCommand),
    );
    if (current.remoteName !== remoteName || current.endpoint !== endpoint) throw promisorAcquisitionError();
  };
  const authorityFingerprint = fingerprintRemoteUrl(endpoint);
  console.info(`[git] Acquiring ${missing.length} promised worktree objects from ${authorityFingerprint}`);
  const failure = await transferWorktreeObjects({ directory, remoteName, endpoint, protocol, objectIds: missing, confirm })
    .then((result) => (result.state === 'succeeded' ? null : result.error?.code ?? result.state), (error) => error?.code ?? 'UNKNOWN');
  if (failure) {
    console.warn(`[git] Promised worktree objects could not be acquired from ${authorityFingerprint}: ${failure}`);
    throw promisorAcquisitionError();
  }
  if ((await listMissingWorktreeObjects(directory, noNetworkEnv, deps.runGitCommand)).length > 0) throw promisorAcquisitionError();
  console.info(`[git] Acquired promised worktree objects from ${authorityFingerprint}`);
};

const linkedGitDirectory = async (directory: string) => {
  const marker = path.join(directory, '.git');
  if (!(await fsp.lstat(marker)).isFile()) return null;
  const target = gitfileTarget(await fsp.readFile(marker, 'utf8'));
  if (!target) return null;
  const gitDirectory = path.resolve(directory, target);
  const registered = path.resolve(gitDirectory, (await fsp.readFile(path.join(gitDirectory, 'gitdir'), 'utf8')).trim());
  return await fsp.realpath(registered) === await fsp.realpath(marker) ? gitDirectory : null;
};

export const recordCheckoutFailure = async (directory: string, failedAt: number, hasSetupCommands: boolean) => {
  const gitDirectory = await linkedGitDirectory(directory);
  if (!gitDirectory) return;
  await fsp.writeFile(path.join(gitDirectory, CHECKOUT_FAILURE_NAME), JSON.stringify({ failedAt, hasSetupCommands }), 'utf8');
};

const failedWithoutSetupCommands = async (directory: string, failure: WorktreeBootstrapState) => {
  try {
    const gitDirectory = await linkedGitDirectory(directory);
    if (!gitDirectory) return false;
    const record: unknown = JSON.parse(await fsp.readFile(path.join(gitDirectory, CHECKOUT_FAILURE_NAME), 'utf8'));
    return isPlainObject(record) && record.failedAt === failure.updatedAt && record.hasSetupCommands === false;
  } catch {
    return false;
  }
};

export const inspectWorktreeCheckoutPhase = async (directory: string, deps: WorktreeCheckoutInspectionDeps) => {
  const gitMarker = await fsp.lstat(path.join(directory, '.git')).catch(() => null);
  if (!gitMarker || gitMarker.isSymbolicLink() || (!gitMarker.isFile() && !gitMarker.isDirectory())) {
    return WORKTREE_BOOTSTRAP_PHASE_DIRECTORY_CREATED;
  }
  const env = await buildWorktreeNoNetworkEnv(directory, deps.buildGitEnv);
  const attached = await deps.runGitCommand(directory, [
    ...WORKTREE_POPULATE_CONFIG_ARGS, 'rev-parse', '--show-toplevel', '--is-inside-work-tree',
  ], { env, timeoutMs: deps.gitProbeTimeoutMs });
  const [topLevel = '', inside = ''] = String(attached.stdout || '').split(/\r?\n/);
  const canonicalTopLevel = topLevel ? await deps.toCanonicalBootstrapStateKey(normalizeGitOutputPath(topLevel.trim())) : '';
  const canonicalDirectory = await deps.toCanonicalBootstrapStateKey(directory);
  if (!attached.success || inside.trim() !== 'true' || !canonicalTopLevel || canonicalTopLevel !== canonicalDirectory) {
    return WORKTREE_BOOTSTRAP_PHASE_DIRECTORY_CREATED;
  }
  const [head, indexMatchesHead, deleted] = await Promise.all([
    deps.runGitCommand(directory, [...WORKTREE_POPULATE_CONFIG_ARGS, 'rev-parse', '--verify', 'HEAD'], { env, timeoutMs: deps.gitProbeTimeoutMs }),
    deps.runGitCommand(directory, [
      ...WORKTREE_POPULATE_CONFIG_ARGS, 'diff', '--cached', '--quiet', '--no-ext-diff', 'HEAD', '--',
    ], { env, timeoutMs: deps.gitProbeTimeoutMs }),
    deps.runGitCommand(directory, [...WORKTREE_POPULATE_CONFIG_ARGS, 'ls-files', '--deleted', '-z'], { env, timeoutMs: deps.gitProbeTimeoutMs }),
  ]);
  const checkoutPopulated = head.success && String(head.stdout || '').trim()
    && indexMatchesHead.success && deleted.success && !String(deleted.stdout || '');
  return checkoutPopulated ? WORKTREE_BOOTSTRAP_PHASE_GIT_READY : WORKTREE_BOOTSTRAP_PHASE_DIRECTORY_CREATED;
};

const hasPendingSetupForRecovery = async (directory: string, deps: WorktreeRecoveryDeps) => {
  const env = await buildWorktreeNoNetworkEnv(directory, deps.buildGitEnv);
  const lsTree = await deps.runGitCommand(directory, [
    ...WORKTREE_POPULATE_CONFIG_ARGS, 'ls-tree', '-r', '-z', 'HEAD',
  ], { env, timeoutMs: deps.gitProbeTimeoutMs });
  if (!lsTree.success) return true;

  const gitlinkPaths: string[] = [];
  const attrPaths: string[] = [];
  let hasGitmodules = false;
  for (const entry of lsTree.stdout.split('\0').filter(Boolean)) {
    const tab = entry.indexOf('\t');
    if (tab <= 0) return true;
    const meta = entry.slice(0, tab);
    const entryPath = entry.slice(tab + 1);
    const mode = meta.split(' ')[0];
    if (mode === '160000') gitlinkPaths.push(entryPath);
    if (entryPath === '.gitmodules' || entryPath.endsWith('/.gitmodules')) hasGitmodules = true;
    if (entryPath === '.lfsconfig') return true;
    if (entryPath === '.gitattributes' || entryPath.endsWith('/.gitattributes')) attrPaths.push(entryPath);
  }

  for (const gitlinkPath of gitlinkPaths) {
    const subGit = await fsp.lstat(path.join(directory, gitlinkPath, '.git')).catch(() => null);
    if (!subGit) return true;
  }

  if (gitlinkPaths.length > 0 || hasGitmodules) {
    const subStatus = await deps.runGitCommand(directory, [
      ...WORKTREE_POPULATE_CONFIG_ARGS, 'submodule', 'status', '--recursive',
    ], { env, timeoutMs: deps.gitProbeTimeoutMs });
    if (!subStatus.success) return true;
    for (const line of subStatus.stdout.split(/\r?\n/)) {
      if (!line) continue;
      if (!line.startsWith(' ')) return true;
    }
  }

  if (attrPaths.length > 0) {
    const lfsCheck = await deps.runGitCommand(directory, [
      ...WORKTREE_POPULATE_CONFIG_ARGS, 'grep', '-q', 'filter=lfs', 'HEAD', '--', ...attrPaths,
    ], { env, timeoutMs: deps.gitProbeTimeoutMs });
    if (lfsCheck.success || lfsCheck.exitCode !== 1) return true;
  }

  const lfsPointerCheck = await deps.runGitCommand(directory, [
    ...WORKTREE_POPULATE_CONFIG_ARGS, 'grep', '-q', '^version https://git-lfs\\.github\\.com/spec/v1$', 'HEAD',
  ], { env, timeoutMs: deps.gitProbeTimeoutMs });
  if (lfsPointerCheck.success || lfsPointerCheck.exitCode !== 1) return true;

  const gitDirsResult = await deps.runGitCommand(directory, [
    ...WORKTREE_POPULATE_CONFIG_ARGS, 'rev-parse', '--git-dir', '--git-common-dir',
  ], { env, timeoutMs: deps.gitProbeTimeoutMs });
  if (!gitDirsResult.success) return true;
  const [rawGitDir = '', rawCommonDir = ''] = gitDirsResult.stdout.trim().split(/\r?\n/);
  if (!rawGitDir || !rawCommonDir) return true;
  const resolveGitDir = (raw: string) => {
    const normalized = normalizeGitOutputPath(raw.trim());
    return path.isAbsolute(normalized) ? normalized : path.resolve(directory, normalized);
  };
  const gitDir = resolveGitDir(rawGitDir);
  const commonDir = resolveGitDir(rawCommonDir);

  for (const candidateDir of new Set([gitDir, commonDir])) {
    const carriedRaw = await fsp.readFile(path.join(candidateDir, CARRIED_FILES_NAME), 'utf8').catch((error) => (
      error instanceof Error && 'code' in error && error.code === 'ENOENT' ? null : undefined
    ));
    if (carriedRaw === undefined) return true;
    if (carriedRaw !== null) {
      try {
        const parsed: unknown = JSON.parse(carriedRaw);
        if (Array.isArray(parsed) && parsed.length > 0) return true;
      } catch {
        return true;
      }
    }
  }

  const primaryDirectory = path.basename(commonDir) === '.git' ? path.dirname(commonDir) : null;
  for (const projectDir of new Set([directory, ...(primaryDirectory ? [primaryDirectory] : [])])) {
    const sharedSetupRaw = await fsp.readFile(path.join(projectDir, '.openchamber', 'project.json'), 'utf8').catch((error) => (
      error instanceof Error && 'code' in error && error.code === 'ENOENT' ? null : undefined
    ));
    if (sharedSetupRaw === undefined) return true;
    if (sharedSetupRaw !== null) {
      try {
        const parsed: unknown = JSON.parse(sharedSetupRaw);
        if (!parsed || !(parsed instanceof Object)) return true;
        const setupWorktree = 'setupWorktree' in parsed ? parsed.setupWorktree : undefined;
        if (Array.isArray(setupWorktree) && setupWorktree.some((item) => Boolean(String(item || '').trim()))) {
          return true;
        }
      } catch {
        return true;
      }
    }
  }

  if (projectWorktreeSetupCheck) {
    if (!primaryDirectory) return true;
    try {
      if (await projectWorktreeSetupCheck(primaryDirectory)) return true;
    } catch {
      return true;
    }
  }

  if (deps.hasPendingWorktreeSetup) {
    if (!primaryDirectory) return true;
    try {
      if (await deps.hasPendingWorktreeSetup(primaryDirectory)) return true;
    } catch {
      return true;
    }
  }
  return false;
};

const sameBootstrapFailure = (
  left: WorktreeBootstrapState | undefined,
  right: WorktreeBootstrapState,
) => (
  left !== undefined
  && left.status === right.status
  && left.phase === right.phase
  && left.error === right.error
  && left.updatedAt === right.updatedAt
  && left.errorCode === right.errorCode
  && (left.hydration === undefined) === (right.hydration === undefined)
);

export const recoverRepairedWorktreeFailure = async (
  key: string,
  current: WorktreeBootstrapState,
  bootstrapStore: BootstrapStore | undefined,
  deps: WorktreeRecoveryDeps,
) => {
  const recoverFailure = bootstrapStore?.recoverFailure;
  const disposeInstance = deps.disposeInstance;
  if (current.status !== WORKTREE_BOOTSTRAP_FAILED
    || current.phase !== WORKTREE_BOOTSTRAP_PHASE_DIRECTORY_CREATED
    || !['UNKNOWN', 'TRANSPORT_FAILED'].includes(String(current.errorCode || ''))
    || current.hydration
    || !bootstrapStore
    || !(recoverFailure instanceof Function)
    || !(disposeInstance instanceof Function)
    || deps.isRolledBackAttemptFailure(current)
    || await deps.hasActiveWorktreeBootstrap(key)) {
    return current;
  }
  const existing = worktreeBootstrapRecoveryChecks.get(key);
  if (existing) return existing;
  const failedCheck = failedRecoveryChecks.get(key);
  if (failedCheck && Date.now() < failedCheck.retryAt && sameBootstrapFailure(failedCheck.failure, current)) return current;
  const check = (async () => {
    if (!await failedWithoutSetupCommands(key, current)) return current;
    if (await inspectWorktreeCheckoutPhase(key, deps) !== WORKTREE_BOOTSTRAP_PHASE_GIT_READY) return current;
    if (await hasPendingSetupForRecovery(key, deps)) return current;
    if (await deps.hasActiveWorktreeBootstrap(key)) return deps.worktreeBootstrapState.get(key) ?? current;
    if (!sameBootstrapFailure(deps.worktreeBootstrapState.get(key), current)) {
      return deps.worktreeBootstrapState.get(key) ?? current;
    }
    try {
      await disposeInstance(key);
    } catch (error) {
      console.warn(`Failed to release the repaired worktree ${key} from OpenCode; it stays blocked until a retry succeeds:`,
        error instanceof Error ? error.message : String(error));
      return current;
    }
    const ready = deps.createReadyState();
    let persisted: WorktreeBootstrapState | null;
    try {
      persisted = await recoverFailure(key, current, ready);
    } catch {
      return current;
    }
    if (!persisted) {
      const latest = await bootstrapStore.read(key).catch(() => null);
      if (latest?.status === WORKTREE_BOOTSTRAP_READY && sameBootstrapFailure(deps.worktreeBootstrapState.get(key), current)) {
        deps.worktreeBootstrapState.set(key, latest);
        return latest;
      }
      return current;
    }
    if (!sameBootstrapFailure(deps.worktreeBootstrapState.get(key), current)) {
      return deps.worktreeBootstrapState.get(key) ?? current;
    }
    deps.worktreeBootstrapState.set(key, persisted);
    return persisted;
  })();
  worktreeBootstrapRecoveryChecks.set(key, check);
  try {
    const settled = await check;
    if (settled.status === WORKTREE_BOOTSTRAP_READY) failedRecoveryChecks.delete(key);
    else failedRecoveryChecks.set(key, { failure: current, retryAt: Date.now() + FAILED_RECOVERY_RETRY_MS });
    return settled;
  } finally {
    if (worktreeBootstrapRecoveryChecks.get(key) === check) worktreeBootstrapRecoveryChecks.delete(key);
  }
};
