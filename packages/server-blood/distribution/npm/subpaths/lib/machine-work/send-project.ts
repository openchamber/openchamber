import fs from 'node:fs/promises';
import { join, posix } from 'node:path';
import { z } from 'zod';
import { IntakeError, MAX_CARRIED_FILE_BYTES, MAX_CARRIED_TOTAL_BYTES } from '../../machine-intake.js';
import { binding } from '../../native.js';
import { areRemoteMachineFilesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { isGitIgnored } from '../git/ignored-paths.js';
import { getRemotes, runGitCommand } from '../git/service.js';
import { PROJECT_FILES_SEAL_PURPOSE, SEALED_PROJECT_FILES_ROUTE } from '../node-self/file-seal.js';
import { ProjectFilePathError } from '../node-self/project-files-disk.js';
import { copiedProjectFilesSchema, MAX_PROJECT_FILES, readIgnoredProjectFile, relativeProjectPath } from '../node-self/project-files.js';
import { machineFilesNeedUpdate } from '../nodes/file-sealing.js';
import { nodeKeyOf } from '../nodes/paths.js';
import { repositoryIdentityOfRemotes } from '../projects/repository-identity.js';
import { answerCode, answerError, callNodeJson } from './node-call.js';
import type { JsonValue } from '../shared/json-values.js';
import type * as API from '../../../contracts/lib/machine-work/send-project.js';
export type { CarryCandidate, SendProjectDependencies } from '../../../contracts/lib/machine-work/send-project.js';

const carryNames = binding<(names: string[]) => [likely: string[], rest: string[]]>('machineWork.carryNames');
const repoName = binding<(identity: string) => string>('machineWork.repoName');
const repoHost = binding<(identity: string) => string>('machineWork.repoHost');
const cloneRequest = binding<(input: Parameters<typeof API.cloneRequestFor>[0], hostOf: (instance: string) => string) =>
  ReturnType<typeof API.cloneRequestFor>>('machineWork.cloneRequest');
const text = z.string();
const projectList = z.object({ projects: z.array(z.looseObject({ directory: text, name: text, identity: text.nullable() })) });
const profileList = z.array(z.looseObject({
  id: text, account: z.object({ provider: text, instance: text, accountId: text }).nullable().optional(),
  transport: z.enum(['account', 'ssh', 'system', 'anonymous']).optional(), sshCredentialId: text.optional(),
}));
const defaults = z.object({ defaultGitIdentityId: text });
const homeFolder = z.object({ home: text });
const plannedClone = z.object({ operationId: text });
const finishedClone = z.object({ state: text, message: text.optional() });
const badPath = (message: string) => new IntakeError('invalid_path', message, 400);
const accepted = (status: number) => status >= 200 && status < 300;

async function isWorkTree(directory: string) {
  const answer = await runGitCommand(directory, ['rev-parse', '--is-inside-work-tree']);
  return answer.success && answer.stdout.trim() === 'true';
}
export const listCarryCandidates: typeof API.listCarryCandidates = async directory => {
  const files: API.CarryCandidate[] = [];
  if (!await isWorkTree(directory)) return { files, truncated: false };
  const listed = await runGitCommand(directory, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', '.',
    ...['node_modules', '.venv', 'target'].map(folder => `:(exclude,glob)**/${folder}/**`)]);
  if (!listed.success) throw new IntakeError('git_failed', listed.stderr.trim() || 'git ls-files failed', 500);
  const groups = carryNames(listed.stdout.split('\0').filter(name => relativeProjectPath(name) === name));
  for (const [index, names] of groups.entries()) {
    for (const path of names.sort((left, right) => left.localeCompare(right))) {
      const found = await fs.lstat(join(directory, path)).catch(() => null);
      if (!found?.isFile() || found.size > MAX_CARRIED_FILE_BYTES) continue;
      if (files.length === 400) return { files, truncated: true };
      files.push({ path, size: found.size, suggested: index === 0 });
    }
  }
  return { files, truncated: false };
};
export const readCarriedFiles: typeof API.readCarriedFiles = async (directory, picked) => {
  if (!picked.length) return [];
  if (picked.length > MAX_PROJECT_FILES) throw new IntakeError('files_too_large', `Pick up to ${MAX_PROJECT_FILES} files`, 413);
  const root = await fs.realpath(directory);
  const files = [];
  let total = 0;
  for (const name of picked) {
    const path = relativeProjectPath(name);
    if (!path) throw badPath(`${name} is not a path inside the project`);
    if (!await isGitIgnored(runGitCommand, root, path, 2000)) {
      throw new IntakeError('file_not_ignored', `${path} is not ignored by git; send it with a commit instead`, 400);
    }
    const file = await readIgnoredProjectFile(root, path, runGitCommand).catch((error: NodeJS.ErrnoException) => {
      if (error instanceof ProjectFilePathError || error.code === 'ELOOP') throw badPath(`${path} is not a regular file inside the project`);
      throw error;
    });
    if (!file) throw badPath(`${path} is missing, unsafe to read, or larger than 1 MB`);
    total += file.content.length;
    if (total > MAX_CARRIED_TOTAL_BYTES) throw new IntakeError('files_too_large', 'The files add up to more than 8 MB', 413);
    files.push({ path, content: file.content.toString('base64'), mode: file.mode & 0o777 });
  }
  return files;
};
export const withoutCredentials: typeof API.withoutCredentials = value => {
  const url = /^https?:\/\//i.test(value) ? URL.parse(value) : null;
  return url ? Object.assign(url, { username: '', password: '', search: '', hash: '' }).toString() : value;
};
export const originOf: typeof API.originOf = async directory => {
  if (!await isWorkTree(directory)) {
    throw new IntakeError('not_a_repository', 'This project is not a git repository; a project needs a git remote to be sent to another machine', 400);
  }
  const remotes = (await getRemotes(directory)).map(({ name, fetchUrl }) => ({ name, fetchUrl }));
  const identity = repositoryIdentityOfRemotes(remotes);
  const origin = remotes.find(remote => remote.name === 'origin') ?? (remotes.length === 1 ? remotes[0] : undefined);
  return identity && origin ? { identity, url: withoutCredentials(origin.fetchUrl) } : null;
};
const instanceHost = (instance: string) =>
  (URL.parse(instance.includes('://') ? instance : `https://${instance}`)?.hostname ?? instance).toLowerCase();
export const cloneRequestFor: typeof API.cloneRequestFor = input => cloneRequest(input, instanceHost);

export const createProjectSender: typeof API.createProjectSender = ({ requestNode, prepareMachineFileSeal }) => {
  const call = (node: string, method: string, path: string, body?: JsonValue, timeoutMs?: number) =>
    callNodeJson(requestNode, node, method, path, body, timeoutMs ? { timeoutMs } : {});
  async function ask(node: string, method: string, path: string, body?: JsonValue) {
    const answer = await call(node, method, path, body);
    if (accepted(answer.status)) return answer.body;
    throw new IntakeError(answerCode(answer), answerError(answer), answer.status === 404 ? 404 : 409);
  }
  async function requireOrigin(directory: string) {
    const origin = await originOf(directory);
    if (origin) return origin;
    throw new IntakeError('no_remote', 'This project has no remote to clone from; push it somewhere first', 400);
  }
  async function checkoutsOf(node: string, identity: string) {
    const listed = projectList.safeParse(await ask(node, 'GET', '/api/openchamber/node/projects')).data;
    if (!listed) throw new IntakeError('machine_refused', 'The machine listed its projects in a form this version does not read');
    return listed.projects.filter(item => item.identity === identity).map(({ directory, name }) => ({ directory, name }));
  }
  function checkPolicy() {
    if (areRemoteMachineFilesBlocked()) throw new IntakeError('enterprise_mode', REMOTE_MACHINE_FILES_BLOCKED_ERROR, 403);
  }
  async function clone(node: string, { identity, url }: { identity: string; url: string }) {
    const [profiles, settings, folder] = await Promise.all(['/api/git/identities', '/api/config/settings', '/api/fs/home']
      .map(path => ask(node, 'GET', path)));
    const home = homeFolder.safeParse(folder).data?.home;
    if (!home) throw new IntakeError('machine_refused', 'The machine did not name its home folder');
    const name = repoName(identity);
    const failed = (message: string) => new IntakeError('clone_failed', message);
    for (let index = 1; index <= 5; index++) {
      const destinationPath = posix.join(home.replaceAll('\\', '/'), 'projects', index === 1 ? name : `${name}-${index}`);
      const planned = await call(node, 'POST', '/api/git/network-operations', cloneRequestFor({
        url, identity, destinationPath, profiles: profileList.safeParse(profiles).data ?? [],
        defaultIdentityId: defaults.safeParse(settings).data?.defaultGitIdentityId ?? null,
      }));
      if (planned.status === 400 && /already exists/i.test(answerError(planned))) continue;
      if (planned.status !== 201) throw failed(`The machine could not start the clone: ${answerError(planned)}`);
      const id = plannedClone.safeParse(planned.body).data?.operationId;
      if (!id) throw failed('The machine did not name the clone it planned');
      const done = await call(node, 'POST', `/api/git/network-operations/${encodeURIComponent(id)}/execute`, {}, 900000);
      const result = finishedClone.safeParse(done.body).data;
      if (result?.state !== 'succeeded' && result?.state !== 'partial') {
        throw failed(`The clone failed there: ${result?.message || answerError(done)}. Sign in to ${repoHost(identity)} on that machine, or add its key there.`);
      }
      await ask(node, 'POST', '/api/openchamber/node/projects/register', { directory: destinationPath, label: name });
      return destinationPath;
    }
    throw failed(`${name} and its numbered variants already exist in ~/projects there`);
  }
  return {
    async match(node, directory) {
      const { identity } = await requireOrigin(directory);
      return { identity, checkouts: await checkoutsOf(node, identity) };
    },
    async send(node, { directory: source, files, target, machine }) {
      const origin = await requireOrigin(source);
      const { identity } = origin;
      if (files.length) checkPolicy();
      const carried = await readCarriedFiles(source, files);
      let seal = carried.length ? await prepareMachineFileSeal(node) : null;
      const cloned = target.kind === 'clone';
      const directory = cloned ? await clone(node, origin)
        : (await checkoutsOf(node, identity)).find(item => item.directory === target.directory)?.directory;
      if (directory === undefined) throw new IntakeError('checkout_gone', 'That checkout is no longer a project of this repository there');
      const result = { directory, key: nodeKeyOf(node, directory), identity, cloned, written: 0, kept: new Array<string>() };
      if (!seal) return result;
      checkPolicy();
      if (cloned) seal = await prepareMachineFileSeal(node);
      const answer = await call(node, 'POST', SEALED_PROJECT_FILES_ROUTE, await seal({ directory, files: carried }, PROJECT_FILES_SEAL_PURPOSE), 60000);
      if (answer.status === 405 || answer.status === 404 && answerCode(answer) !== 'project_not_found') throw machineFilesNeedUpdate(machine);
      if (!accepted(answer.status)) throw new IntakeError(answerCode(answer), answerError(answer), answer.status);
      const copied = copiedProjectFilesSchema.safeParse(answer.body).data;
      if (!copied) throw new IntakeError('machine_refused', 'The machine did not confirm writing the files');
      return { ...result, written: copied.written.length, kept: copied.kept };
    },
  };
};
