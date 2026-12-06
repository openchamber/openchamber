import fs from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { getRemotes, runGitCommand } from '../git/service.js';
import { nodeKeyOf } from '../nodes/paths.js';
import type { NodeRecord } from '../nodes/registry.js';
import { repositoryIdentityOfRemotes } from '../projects/repository-identity.js';
import { IntakeError, insideRoot, MAX_CARRIED_FILE_BYTES, MAX_CARRIED_TOTAL_BYTES } from './intake.js';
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
  const listed = (await gitText(directory, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z']))
    .split('\0').filter((entry) => entry && !entry.endsWith('/'));
  const files: CarryCandidate[] = [];
  for (const relative of listed) {
    if (files.length >= MAX_CANDIDATES) return { files, truncated: true };
    const stats = await fs.lstat(path.join(directory, relative)).catch(() => null);
    if (!stats?.isFile() || stats.size > MAX_CARRIED_FILE_BYTES) continue;
    const base = path.posix.basename(relative);
    files.push({ path: relative, size: stats.size, suggested: SUGGESTED.test(base) && !NOT_SUGGESTED.test(base) });
  }
  files.sort((left, right) => Number(right.suggested) - Number(left.suggested) || left.path.localeCompare(right.path));
  return { files, truncated: false };
};

export const readCarriedFiles = async (directory: string, picked: readonly string[]) => {
  const root = await fs.realpath(directory);
  let total = 0;
  const files = [];
  for (const relative of picked) {
    const target = insideRoot(root, relative);
    const real = await fs.realpath(target).catch(() => null);
    if (!real || path.relative(root, real).startsWith('..')) throw new IntakeError('invalid_path', `${relative} is not a file inside the project`, 400);
    const ignored = await runGitCommand(root, ['check-ignore', '-q', '--', relative]);
    if (!ignored.success) throw new IntakeError('file_not_ignored', `${relative} is not ignored by git; send it with a commit instead`, 400);
    const bytes = await fs.readFile(real);
    if (bytes.length > MAX_CARRIED_FILE_BYTES) throw new IntakeError('file_too_large', `${relative} is larger than 1 MB`, 413);
    total += bytes.length;
    if (total > MAX_CARRIED_TOTAL_BYTES) throw new IntakeError('files_too_large', 'The files add up to more than 8 MB', 413);
    const stats = await fs.stat(real);
    files.push({ path: relative.replace(/\\/g, '/'), content: bytes.toString('base64'), mode: stats.mode & 0o777 });
  }
  return files;
};

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

export const routeCarriesSecrets = (record: Pick<NodeRecord, 'routes'> | null, routeKind: string | null) => {
  if (routeKind === 'ssh' || routeKind === 'forward' || routeKind === 'relay') return true;
  if (routeKind !== 'direct' || !record) return false;
  return record.routes.filter((route) => route.kind === 'direct').every((route) => {
    const url = URL.parse(route.kind === 'direct' ? route.url : '');
    return Boolean(url && (url.protocol === 'https:' || LOOPBACK.has(url.hostname)));
  });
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
}

export function createProjectSender({ requestNode }: SendProjectDependencies) {
  const call = (nodeId: string, method: string, route: string, body?: JsonValue, timeoutMs?: number) => callNodeJson(requestNode, nodeId, method, route, body, timeoutMs ? { timeoutMs } : {});
  const ok = async (nodeId: string, method: string, route: string, body?: JsonValue, timeoutMs?: number) => {
    const answer = await call(nodeId, method, route, body, timeoutMs);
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

    async send(nodeId: string, { directory, files, target, routeIsSecure }: {
      directory: string;
      files: string[];
      target: { kind: 'existing'; directory: string } | { kind: 'clone' };
      routeIsSecure: boolean;
    }) {
      const origin = await originOf(directory);
      if (!origin) throw new IntakeError('no_remote', 'This project has no remote to clone from; push it somewhere first', 400);
      if (files.length > 0 && !routeIsSecure) {
        throw new IntakeError('insecure_route', 'The machine is reached over plain http right now; files go only over SSH, the relay or https', 409);
      }
      const carried = await readCarriedFiles(directory, files);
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
      const written = carried.length > 0
        ? z.object({ written: z.number() }).safeParse(await ok(nodeId, 'POST', '/api/openchamber/node/projects/files', { directory: machineDirectory, files: carried })).data?.written ?? 0
        : 0;
      return { directory: machineDirectory, key: nodeKeyOf(nodeId, machineDirectory), identity: origin.identity, cloned, written };
    },
  };
}

