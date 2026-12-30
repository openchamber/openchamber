import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { directoryReachability } from '../directory-reachability/index.js';
import { areRemoteMachineFilesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { spawnGit, type GitProcess, type StartGit } from '../git-process/index.js';
import { GIT_LAUNCH_DIRECTORY, gitArgsIn } from '../git/git-launch.js';
import { isGitIgnored } from '../git/ignored-paths.js';
import { buildGitEnv, getGitBinary, getRemotes, runGitCommand } from '../git/service.js';
import { machineFilesNeedUpdate, type PrepareMachineFileSeal } from '../nodes/file-sealing.js';
import { nodeKeyOf } from '../nodes/paths.js';
import { PROJECT_FILES_SEAL_PURPOSE, SEALED_PROJECT_FILES_ROUTE } from '../node-self/file-seal.js';
import { copiedProjectFilesSchema, MAX_PROJECT_FILES, readIgnoredProjectFile, relativeProjectPath } from '../node-self/project-files.js';
import { ProjectFilePathError } from '../node-self/project-files-disk.js';
import { repositoryIdentityOfRemotes } from '../projects/repository-identity.js';
import { IntakeError, MAX_CARRIED_FILE_BYTES, MAX_CARRIED_TOTAL_BYTES } from './intake.js';
import type { JsonValue } from '../shared/json-values.js';
import { answerCode, answerError, callNodeJson, type RequestNode } from './node-call.js';

const MAX_CANDIDATES = 400;
const MAX_COLLECTED_SUGGESTED = 1_000;
const MAX_COLLECTED_OTHER = 10_000;
const MAX_COLLAPSED_DIRS = 1_000;
const MAX_ENTRIES_PER_ROOT = 1_000;
const MAX_TOTAL_WALK_ENTRIES = 10_000;
const MAX_RECORD_BYTES = 1024 * 1024;
const MAX_STDERR_BYTES = 4_096;
const GIT_LISTING_STALL_TIMEOUT_MS = 60_000;
const EXCLUDED_DIRECTORY_NAMES = new Set(['node_modules', '.venv', 'target']);
const IGNORED_LIST_ARGS = [
  'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z',
  '--', '.',
  ':(exclude,glob)**/node_modules/**',
  ':(exclude,glob)**/.venv/**',
  ':(exclude,glob)**/target/**',
];
const SUGGESTED = /^(?:\.env(?:\..+)?|\.envrc|\.dev\.vars|\.npmrc|\.secrets?(?:\..+)?)$/i;
const NOT_SUGGESTED = /\.(?:example|sample|template|dist)$/i;
const CLONE_TIMEOUT_MS = 15 * 60_000;

export interface CarryCandidate {
  path: string;
  size: number;
  suggested: boolean;
}

export interface ListCarryCandidatesOptions {
  signal?: AbortSignal;
  startGit?: StartGit;
}

interface CandidateBuckets {
  suggested: Set<string>;
  other: Set<string>;
  truncated: boolean;
}

interface OpenDirectoryEntry {
  prefix: string;
  dir: string;
  hasChild: boolean;
  eligible: boolean;
}

const createAbortError = () => new DOMException('Aborted', 'AbortError');

const isSuggestedFile = (relative: string) => {
  const base = path.posix.basename(relative);
  return SUGGESTED.test(base) && !NOT_SUGGESTED.test(base);
};

const hasExcludedDirectory = (relative: string) => (
  relative.split('/').some((segment) => EXCLUDED_DIRECTORY_NAMES.has(segment))
);

const hasExcludedParentDirectory = (relative: string) => (
  relative.split('/').slice(0, -1).some((segment) => EXCLUDED_DIRECTORY_NAMES.has(segment))
);

const stopGitProcess = (child: GitProcess) => {
  if (process.platform === 'win32' && child.pid) {
    try {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
    } catch {
      child.kill('SIGKILL');
    }
    return;
  }
  child.kill('SIGKILL');
};

const recordCandidatePath = (relative: string, buckets: CandidateBuckets) => {
  const suggested = isSuggestedFile(relative);
  const target = suggested ? buckets.suggested : buckets.other;
  const limit = suggested ? MAX_COLLECTED_SUGGESTED : MAX_COLLECTED_OTHER;
  if (target.has(relative)) return;
  if (target.size < limit) target.add(relative);
  else buckets.truncated = true;
};

const streamIgnoredEntries = async (directory: string, buckets: CandidateBuckets, options: ListCarryCandidatesOptions): Promise<string[]> => {
  if (options.signal?.aborted) throw createAbortError();
  await directoryReachability.assertReachable(directory);
  const env = await buildGitEnv(directory, false);
  if (options.signal?.aborted) throw createAbortError();
  const startGit = options.startGit ?? spawnGit;

  return new Promise<string[]>((resolve, reject) => {
    let child: GitProcess;
    try {
      child = startGit(getGitBinary(), gitArgsIn(directory, IGNORED_LIST_ARGS), {
        cwd: GIT_LAUNCH_DIRECTORY,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(new IntakeError('git_failed', error instanceof Error ? error.message : String(error), 500));
      return;
    }

    const openDirs: OpenDirectoryEntry[] = [];
    const collapsedDirs: string[] = [];
    const stderr = Buffer.alloc(MAX_STDERR_BYTES);
    const decoder = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true });
    let stderrLength = 0;
    let remainder: Buffer = Buffer.alloc(0);
    let settled = false;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
      options.signal?.removeEventListener('abort', onAbort);
    };

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(collapsedDirs);
    };

    const failAndStop = (error: Error) => {
      if (settled) return;
      stopGitProcess(child);
      finish(error);
    };

    const onAbort = () => failAndStop(createAbortError());

    const armStallTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        failAndStop(new IntakeError('git_failed', `git ls-files produced no output for ${GIT_LISTING_STALL_TIMEOUT_MS}ms`, 500));
      }, GIT_LISTING_STALL_TIMEOUT_MS);
    };

    const flushClosedDirs = (nextEntry: string | null) => {
      for (let last = openDirs.at(-1); last && (nextEntry === null || !nextEntry.startsWith(last.prefix)); last = openDirs.at(-1)) {
        openDirs.pop();
        if (last.hasChild || !last.eligible) continue;
        if (collapsedDirs.length < MAX_COLLAPSED_DIRS) collapsedDirs.push(last.dir);
        else buckets.truncated = true;
      }
      const parent = openDirs.at(-1);
      if (nextEntry !== null && parent) parent.hasChild = true;
    };

    if (!child.stdout) {
      failAndStop(new IntakeError('git_failed', 'git ls-files stdout is unavailable', 500));
      return;
    }

    options.signal?.addEventListener('abort', onAbort, { once: true });
    armStallTimer();

    child.on('error', (error) => {
      failAndStop(new IntakeError('git_failed', error.message || 'git ls-files failed', 500));
    });
    child.stdout.on('error', (error) => {
      failAndStop(new IntakeError('git_failed', error.message || 'git ls-files failed', 500));
    });
    child.stderr?.on('error', (error) => {
      failAndStop(new IntakeError('git_failed', error.message || 'git ls-files failed', 500));
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderrLength < stderr.length) stderrLength += chunk.copy(stderr, stderrLength);
    });
    child.stdout.on('data', (chunk: Buffer) => {
      if (settled) return;
      armStallTimer();
      const input = remainder.length ? Buffer.concat([remainder, chunk]) : chunk;
      let start = 0;
      for (let end; (end = input.indexOf(0, start)) !== -1; start = end + 1) {
        if (end - start > MAX_RECORD_BYTES) {
          failAndStop(new IntakeError('git_failed', 'git ls-files produced an oversized record', 500));
          return;
        }
        const entry = decoder.decode(input.subarray(start, end));
        if (!entry) continue;
        flushClosedDirs(entry);
        if (entry.endsWith('/')) {
          const dir = entry.slice(0, -1);
          const eligible = relativeProjectPath(dir) === dir && !hasExcludedDirectory(dir);
          openDirs.push({ prefix: entry, dir, hasChild: false, eligible });
        } else if (relativeProjectPath(entry) === entry && !hasExcludedParentDirectory(entry)) {
          recordCandidatePath(entry, buckets);
        }
      }
      remainder = input.subarray(start);
      if (remainder.length > MAX_RECORD_BYTES) {
        failAndStop(new IntakeError('git_failed', 'git ls-files produced an oversized record', 500));
      }
    });
    child.once('close', (code: number | null, signalName: string | null) => {
      if (settled) return;
      flushClosedDirs(null);
      if (code !== 0 || signalName) {
        const diagnostic = stderr.toString('utf8', 0, stderrLength).trim();
        finish(new IntakeError('git_failed', diagnostic || 'git ls-files failed', 500));
        return;
      }
      if (remainder.length > 0) {
        finish(new IntakeError('git_failed', 'git ls-files produced an incomplete listing', 500));
        return;
      }
      finish();
    });
  });
};

const expandCollapsedDirectories = async (directory: string, collapsedDirs: readonly string[], buckets: CandidateBuckets, signal?: AbortSignal) => {
  const queue = collapsedDirs.map((relative) => ({ relative, root: relative }));
  const scannedByRoot = new Map<string, number>();
  let totalScanned = 0;

  for (let index = 0; index < queue.length; index += 1) {
    if (signal?.aborted) throw createAbortError();
    if (totalScanned >= MAX_TOTAL_WALK_ENTRIES) {
      buckets.truncated = true;
      break;
    }
    const current = queue[index];
    if (!current) break;
    const { relative, root } = current;
    if ((scannedByRoot.get(root) ?? 0) >= MAX_ENTRIES_PER_ROOT) {
      buckets.truncated = true;
      continue;
    }
    const fullDir = path.join(directory, relative);
    if (relative === root) {
      const stats = await fs.lstat(fullDir).catch(() => null);
      if (!stats?.isDirectory()) continue;
    }
    const isNestedRepo = await fs.lstat(path.join(fullDir, '.git')).then(() => true, () => false);
    if (isNestedRepo) continue;

    const entries = await fs.readdir(fullDir, { withFileTypes: true }).catch(() => null);
    if (!entries) continue;
    for (const entry of entries) {
      if (signal?.aborted) throw createAbortError();
      const rootScanned = scannedByRoot.get(root) ?? 0;
      if (rootScanned >= MAX_ENTRIES_PER_ROOT || totalScanned >= MAX_TOTAL_WALK_ENTRIES) {
        buckets.truncated = true;
        break;
      }
      scannedByRoot.set(root, rootScanned + 1);
      totalScanned += 1;

      const childRelative = `${relative}/${entry.name}`;
      if (relativeProjectPath(childRelative) !== childRelative || entry.isSymbolicLink()) continue;
      let isDirectory = entry.isDirectory();
      let isFile = entry.isFile();
      if (!isDirectory && !isFile) {
        const stats = await fs.lstat(path.join(fullDir, entry.name)).catch(() => null);
        if (!stats || stats.isSymbolicLink()) continue;
        isDirectory = stats.isDirectory();
        isFile = stats.isFile();
      }
      if (isDirectory) {
        if (!EXCLUDED_DIRECTORY_NAMES.has(entry.name)) queue.push({ relative: childRelative, root });
      } else if (isFile) {
        recordCandidatePath(childRelative, buckets);
      }
    }
  }
};

const isWorkTree = async (directory: string, signal?: AbortSignal) => {
  if (signal?.aborted) throw createAbortError();
  const inside = await runGitCommand(directory, ['rev-parse', '--is-inside-work-tree'], signal ? { local: true, signal } : { local: true });
  if (signal?.aborted) throw createAbortError();
  return inside.success && inside.stdout.trim() === 'true';
};

const NOT_GIT = 'This project is not a git repository; a project needs a git remote to be sent to another machine';

export const listCarryCandidates = async (directory: string, options: ListCarryCandidatesOptions = {}): Promise<{ files: CarryCandidate[]; truncated: boolean }> => {
  if (!await isWorkTree(directory, options.signal)) return { files: [], truncated: false };
  const buckets: CandidateBuckets = { suggested: new Set(), other: new Set(), truncated: false };
  const collapsedDirs = await streamIgnoredEntries(directory, buckets, options);
  await expandCollapsedDirectories(directory, collapsedDirs, buckets, options.signal);

  const comparePaths = new Intl.Collator().compare;
  const ordered = [
    ...[...buckets.suggested].sort(comparePaths).map((relative) => ({ relative, suggested: true })),
    ...[...buckets.other].sort(comparePaths).map((relative) => ({ relative, suggested: false })),
  ];
  const files: CarryCandidate[] = [];
  for (const { relative, suggested } of ordered) {
    if (options.signal?.aborted) throw createAbortError();
    const stats = await fs.lstat(path.join(directory, relative)).catch(() => null);
    if (!stats?.isFile() || stats.size > MAX_CARRIED_FILE_BYTES) continue;
    if (files.length >= MAX_CANDIDATES) return { files, truncated: true };
    files.push({ path: relative, size: stats.size, suggested });
  }
  return { files, truncated: buckets.truncated };
};

export const readCarriedFiles = async (directory: string, picked: readonly string[]) => {
  if (picked.length === 0) return [];
  if (picked.length > MAX_PROJECT_FILES) throw new IntakeError('files_too_large', `Pick up to ${MAX_PROJECT_FILES} files`, 413);
  const root = await fs.realpath(directory);
  let total = 0;
  const files = [];
  for (const selection of picked) {
    const relative = relativeProjectPath(selection);
    if (!relative) throw new IntakeError('invalid_path', `${selection} is not a path inside the project`, 400);
    if (!await isGitIgnored(runGitCommand, root, relative, 2_000)) throw new IntakeError('file_not_ignored', `${relative} is not ignored by git; send it with a commit instead`, 400);
    const file = await readIgnoredProjectFile(root, relative, runGitCommand).catch((error) => {
      if (error instanceof ProjectFilePathError || error instanceof Error && 'code' in error && error.code === 'ELOOP') {
        throw new IntakeError('invalid_path', `${relative} is not a regular file inside the project`, 400);
      }
      throw error;
    });
    if (!file) throw new IntakeError('invalid_path', `${relative} is missing, unsafe to read, or larger than 1 MB`, 400);
    total += file.content.length;
    if (total > MAX_CARRIED_TOTAL_BYTES) throw new IntakeError('files_too_large', 'The files add up to more than 8 MB', 413);
    files.push({ path: relative, content: file.content.toString('base64'), mode: file.mode & 0o777 });
  }
  return files;
};

export const withoutCredentials = (url: string) => {
  const parsed = /^https?:\/\//i.test(url) ? URL.parse(url) : null;
  if (!parsed) return url;
  parsed.username = '';
  parsed.password = '';
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
};

export const originOf = async (directory: string) => {
  if (!await isWorkTree(directory)) throw new IntakeError('not_a_repository', NOT_GIT, 400);
  const remotes = (await getRemotes(directory)).map((remote) => ({ name: remote.name, fetchUrl: remote.fetchUrl }));
  const identity = repositoryIdentityOfRemotes(remotes);
  const origin = remotes.find((remote) => remote.name === 'origin') ?? (remotes.length === 1 ? remotes[0] : undefined);
  return identity && origin ? { identity, url: withoutCredentials(origin.fetchUrl) } : null;
};

const projectEntrySchema = z.object({ directory: z.string(), name: z.string(), identity: z.string().nullable() }).passthrough();
const identityProfileSchema = z.object({
  id: z.string(),
  account: z.object({ provider: z.string(), instance: z.string(), accountId: z.string() }).nullable().optional(),
  transport: z.enum(['account', 'ssh', 'system', 'anonymous']).optional(),
  sshCredentialId: z.string().optional(),
}).passthrough();

type IdentityProfile = z.infer<typeof identityProfileSchema>;

const hostOfIdentity = (identity: string) => identity.split('/')[0]?.split(':')[0] ?? '';
const isSshUrl = (url: string) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(url) || url.startsWith('ssh://');
const httpsUrlOf = (identity: string) => `https://${identity}.git`;
const instanceHost = (instance: string) => URL.parse(instance.includes('://') ? instance : `https://${instance}`)?.hostname.toLowerCase() ?? instance.toLowerCase();

export const cloneRequestFor = ({ url, identity, profiles, defaultIdentityId, destinationPath }: {
  url: string; identity: string; profiles: IdentityProfile[]; defaultIdentityId: string | null; destinationPath: string;
}) => {
  const host = hostOfIdentity(identity);
  const profile = profiles.find((candidate) => candidate.account && instanceHost(candidate.account.instance) === host)
    ?? profiles.find((candidate) => candidate.id === defaultIdentityId)
    ?? null;
  const base = profile ? { operation: 'clone', destinationPath, gitIdentityId: profile.id } : { operation: 'clone', destinationPath };
  const transport = profile?.transport ?? 'system';
  if (profile && transport === 'account' && profile.account) {
    return { ...base, remoteUrl: isSshUrl(url) ? httpsUrlOf(identity) : url, transportMode: 'managed', credentialAccount: profile.account, providerAccount: profile.account };
  }
  if (profile && transport === 'ssh' && profile.sshCredentialId && isSshUrl(url)) {
    return { ...base, remoteUrl: url, transportMode: 'managed', sshCredentialId: profile.sshCredentialId };
  }
  if (profile && transport === 'anonymous') return { ...base, remoteUrl: isSshUrl(url) ? httpsUrlOf(identity) : url, transportMode: 'anonymous' };
  return { ...base, remoteUrl: url, transportMode: 'system', unverifiedConfirmed: true };
};

const repoNameOf = (identity: string) => identity.split('/').filter(Boolean).pop()?.replace(/[^A-Za-z0-9._-]/g, '-') || 'project';

export interface SendProjectDependencies {
  requestNode: RequestNode;
  prepareMachineFileSeal: PrepareMachineFileSeal;
}

export function createProjectSender({ requestNode, prepareMachineFileSeal }: SendProjectDependencies) {
  const call = (nodeId: string, method: string, route: string, body?: JsonValue, timeoutMs?: number) => callNodeJson(requestNode, nodeId, method, route, body, timeoutMs ? { timeoutMs } : {});
  const ok = async (nodeId: string, method: string, route: string, body?: JsonValue) => {
    const answer = await call(nodeId, method, route, body);
    if (answer.status < 200 || answer.status >= 300) {
      throw new IntakeError(answerCode(answer), answerError(answer), answer.status === 404 ? 404 : 409);
    }
    return answer.body;
  };

  const machineCheckouts = async (nodeId: string, identity: string) => {
    const projects = z.object({ projects: z.array(projectEntrySchema) }).transform((answer) => answer.projects).safeParse(await ok(nodeId, 'GET', '/api/openchamber/node/projects'));
    if (!projects.success) throw new IntakeError('machine_refused', 'The machine listed its projects in a form this version does not read');
    return projects.data.filter((project) => project.identity === identity).map((project) => ({ directory: project.directory, name: project.name }));
  };

  const clone = async (nodeId: string, origin: { identity: string; url: string }) => {
    const [profiles, settings, home] = await Promise.all([
      ok(nodeId, 'GET', '/api/git/identities'),
      ok(nodeId, 'GET', '/api/config/settings'),
      ok(nodeId, 'GET', '/api/fs/home'),
    ]);
    const parsedProfiles = z.array(identityProfileSchema).safeParse(profiles);
    const defaultIdentityId = z.object({ defaultGitIdentityId: z.string() }).safeParse(settings).data?.defaultGitIdentityId ?? null;
    const homeDirectory = z.object({ home: z.string() }).safeParse(home).data?.home;
    if (!homeDirectory) throw new IntakeError('machine_refused', 'The machine did not name its home folder');
    const name = repoNameOf(origin.identity);
    for (let attempt = 0; attempt < 5; attempt++) {
      const destinationPath = path.posix.join(homeDirectory.replace(/\\/g, '/'), 'projects', attempt === 0 ? name : `${name}-${attempt + 1}`);
      const request = cloneRequestFor({ url: origin.url, identity: origin.identity, profiles: parsedProfiles.success ? parsedProfiles.data : [], defaultIdentityId, destinationPath });
      const planned = await call(nodeId, 'POST', '/api/git/network-operations', request);
      if (planned.status === 400 && /already exists/i.test(answerError(planned))) continue;
      if (planned.status !== 201) throw new IntakeError('clone_failed', `The machine could not start the clone: ${answerError(planned)}`);
      const operationId = z.object({ operationId: z.string() }).safeParse(planned.body).data?.operationId;
      if (!operationId) throw new IntakeError('clone_failed', 'The machine did not name the clone it planned');
      const done = await call(nodeId, 'POST', `/api/git/network-operations/${encodeURIComponent(operationId)}/execute`, {}, CLONE_TIMEOUT_MS);
      const state = z.object({ state: z.string(), message: z.string().optional() }).passthrough().safeParse(done.body).data;
      if (state?.state !== 'succeeded' && state?.state !== 'partial') {
        throw new IntakeError('clone_failed', `The clone failed there${state?.message ? `: ${state.message}` : `: ${answerError(done)}`}. Sign in to ${hostOfIdentity(origin.identity)} on that machine, or add its key there.`);
      }
      await ok(nodeId, 'POST', '/api/openchamber/node/projects/register', { directory: destinationPath, label: name });
      return destinationPath;
    }
    throw new IntakeError('clone_failed', `${name} and its numbered variants already exist in ~/projects there`);
  };

  return {
    async match(nodeId: string, directory: string) {
      const origin = await originOf(directory);
      if (!origin) throw new IntakeError('no_remote', 'This project has no remote to clone from; push it somewhere first', 400);
      return { identity: origin.identity, checkouts: await machineCheckouts(nodeId, origin.identity) };
    },

    async send(nodeId: string, { directory, files, target, machine }: {
      directory: string;
      files: string[];
      target: { kind: 'existing'; directory: string } | { kind: 'clone' };
      machine: string;
    }) {
      const origin = await originOf(directory);
      if (!origin) throw new IntakeError('no_remote', 'This project has no remote to clone from; push it somewhere first', 400);
      if (files.length > 0) {
        if (areRemoteMachineFilesBlocked()) throw new IntakeError('enterprise_mode', REMOTE_MACHINE_FILES_BLOCKED_ERROR, 403);
      }
      const carried = await readCarriedFiles(directory, files);
      const preparedSeal = carried.length > 0 ? await prepareMachineFileSeal(nodeId) : null;
      let machineDirectory: string;
      let cloned = false;
      if (target.kind === 'existing') {
        const checkouts = await machineCheckouts(nodeId, origin.identity);
        const chosen = checkouts.find((checkout) => checkout.directory === target.directory);
        if (!chosen) throw new IntakeError('checkout_gone', 'That checkout is no longer a project of this repository there', 409);
        machineDirectory = chosen.directory;
      } else {
        machineDirectory = await clone(nodeId, origin);
        cloned = true;
      }
      let written = 0;
      let kept: string[] = [];
      if (preparedSeal) {
        if (areRemoteMachineFilesBlocked()) throw new IntakeError('enterprise_mode', REMOTE_MACHINE_FILES_BLOCKED_ERROR, 403);
        const seal = cloned ? await prepareMachineFileSeal(nodeId) : preparedSeal;
        const body = await seal({ directory: machineDirectory, files: carried }, PROJECT_FILES_SEAL_PURPOSE);
        const answer = await call(nodeId, 'POST', SEALED_PROJECT_FILES_ROUTE, body, 60_000);
        if (answer.status === 404 && answerCode(answer) !== 'project_not_found' || answer.status === 405) throw machineFilesNeedUpdate(machine);
        if (answer.status < 200 || answer.status >= 300) throw new IntakeError(answerCode(answer), answerError(answer), answer.status);
        const result = copiedProjectFilesSchema.safeParse(answer.body);
        if (!result.success) throw new IntakeError('machine_refused', 'The machine did not confirm writing the files', 409);
        written = result.data.written.length;
        kept = result.data.kept;
      }
      return { directory: machineDirectory, key: nodeKeyOf(nodeId, machineDirectory), identity: origin.identity, cloned, written, kept };
    },
  };
}

