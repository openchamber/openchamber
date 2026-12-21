import fs from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { areRemoteMachineFilesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { isGitIgnored } from '../git/ignored-paths.js';
import { getRemotes, runGitCommand } from '../git/service.js';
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
const SUGGESTED = /^(?:\.env(?:\..+)?|\.envrc|\.dev\.vars|\.npmrc|\.secrets?(?:\..+)?)$/i;
const NOT_SUGGESTED = /\.(?:example|sample|template|dist)$/i;
const CLONE_TIMEOUT_MS = 15 * 60_000;

export interface CarryCandidate {
  path: string;
  size: number;
  suggested: boolean;
}

const gitText = async (directory: string, args: string[]) => {
  const result = await runGitCommand(directory, args);
  if (!result.success) throw new IntakeError('git_failed', result.stderr.trim() || `git ${args[0]} failed`, 500);
  return result.stdout;
};

const isWorkTree = async (directory: string) => {
  const inside = await runGitCommand(directory, ['rev-parse', '--is-inside-work-tree']);
  return inside.success && inside.stdout.trim() === 'true';
};

const NOT_GIT = 'This project is not a git repository; a project needs a git remote to be sent to another machine';

export const listCarryCandidates = async (directory: string): Promise<{ files: CarryCandidate[]; truncated: boolean }> => {
  if (!await isWorkTree(directory)) return { files: [], truncated: false };
  const listed = (await gitText(directory, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', '.', ':(exclude,glob)**/node_modules/**', ':(exclude,glob)**/.venv/**', ':(exclude,glob)**/target/**']))
    .split('\0').filter((relative) => relativeProjectPath(relative) === relative).map((relative) => {
      const base = path.posix.basename(relative);
      return { relative, suggested: SUGGESTED.test(base) && !NOT_SUGGESTED.test(base) };
    })
    .sort((left, right) => Number(right.suggested) - Number(left.suggested) || left.relative.localeCompare(right.relative));
  const files: CarryCandidate[] = [];
  for (const { relative, suggested } of listed) {
    const stats = await fs.lstat(path.join(directory, relative)).catch(() => null);
    if (!stats?.isFile() || stats.size > MAX_CARRIED_FILE_BYTES) continue;
    if (files.length >= MAX_CANDIDATES) return { files, truncated: true };
    files.push({ path: relative, size: stats.size, suggested });
  }
  return { files, truncated: false };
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

