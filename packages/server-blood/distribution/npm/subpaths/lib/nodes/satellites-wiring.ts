import { realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { areRemoteMachineFilesBlocked, areRemoteMachinesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR, REMOTE_MACHINES_BLOCKED_ERROR, watchEnterprisePolicy } from '../enterprise-mode.js';
import { isGitIgnored } from '../git/ignored-paths.js';
import { getRemotes, resolveWorktreeTopLevel, runGitCommand, validateWorktreeDirectory, waitForActiveWorktreeBootstrap } from '../git/service.js';
import { SEALED_PROJECT_FILES_ROUTE } from '../node-self/file-seal.js';
import { readIgnoredProjectFile } from '../node-self/project-files.js';
import { samePath } from '../node-self/same-path.js';
import { registerSatelliteRoutes } from '../node-self/satellite-routes.js';
import { createSatellites, satelliteSessionDirectory, setActiveSatellites } from '../node-self/satellite.js';
import { createStartDirectoryResolver } from '../openchamber-sessions/worktree-start-directory.js';
import { createProjectIdFromPath } from '../projects/project-id.js';
import { readCappedText } from '../upstreams/event-sources.js';
import { failureCode } from './errors.js';
import { machineFilesNeedUpdate } from './file-sealing.js';
import { satelliteGit } from './satellites-git.js';
import { registerSatelliteBindingRoutes } from './satellites-routes.js';
import { createSatelliteBindings, SatelliteError } from './satellites.js';
import { parseJsonOrNull } from './transport.js';
import type * as API from '../../../contracts/lib/nodes/satellites-wiring.js';

type Deps = Parameters<typeof API.createSatelliteRuntime>[0];
type Call = Parameters<Parameters<typeof createSatelliteBindings>[0]['callJson']>[1];
const refusal = z.object({ error: z.string(), code: z.string().optional() });
const saved = z.object({ nodeProjectsRoot: z.string().optional().catch(undefined), projects: z.array(z.unknown()).optional().catch(undefined) });
const projectPath = z.object({ path: z.string().min(1) });
const pathOf = <Entry,>(entry: Entry) => projectPath.safeParse(entry).data?.path;
const realOrNull = (directory: string) => realpath(directory).catch(() => null);
const isIgnored = (root: string, file: string) => isGitIgnored(runGitCommand, root, file, 2000);
const resolveStart = createStartDirectoryResolver({ resolveWorktreeTopLevel, validateWorktreeDirectory });

export const upsertSatelliteProject: typeof API.upsertSatelliteProject = (update, directory, label) => update(current => {
  const projects = saved.safeParse(current).data?.projects ?? [];
  if (projects.some(entry => samePath(pathOf(entry) ?? '', directory))) return current;
  return { ...current, projects: [...projects, { id: createProjectIdFromPath(directory), path: directory, label, addedAt: Date.now() }] };
});
export const satelliteStartDirectory: typeof API.satelliteStartDirectory = async (projectPath, worktreeRoot) =>
  (await resolveStart({ projectPath, worktreeRoot })).directory;
function waitForSetup(worktree: string) {
  const { promise, resolve } = Promise.withResolvers<void>();
  const timer = setTimeout(resolve, 60000);
  timer.unref();
  void waitForActiveWorktreeBootstrap(worktree).catch(() => undefined).then(() => {
    clearTimeout(timer);
    resolve();
  });
  return promise;
}
const caller = ({ request, want, known }: Pick<Deps, 'request' | 'want' | 'known'>) => async (node: string, { method, path: target, body, timeoutMs }: Call) => {
  want(node);
  const headers = { accept: 'application/json', 'content-type': 'application/json' };
  const answer = await request(node, { method, path: target, headers, body: body ? Buffer.from(JSON.stringify(body)) : null, timeoutMs }).catch(error => {
    throw new SatelliteError(failureCode(error) ?? 'node_unreachable', error instanceof Error ? error.message : 'The machine cannot be reached right now', 503);
  });
  const { status } = answer;
  const payload = parseJsonOrNull(await readCappedText(answer.body, 1024 * 1024));
  if (status >= 200 && status < 300) return payload;
  const failure = refusal.safeParse(payload).data;
  if (target === SEALED_PROJECT_FILES_ROUTE && (status === 405 || status === 404 && failure?.code !== 'project_not_found')) {
    throw machineFilesNeedUpdate((await known()).find(entry => entry.id === node)?.name ?? node);
  }
  if (status === 404 && !failure) throw new SatelliteError('needs_update', 'The machine runs an OpenChamber that cannot keep projects ready yet; update it', 409);
  throw new SatelliteError(failure?.code ?? 'node_failed', failure?.error ?? `The machine answered with ${status}`, status >= 500 ? 503 : status);
};

export const createSatelliteRuntime: typeof API.createSatelliteRuntime = ({
  dataDir, readSettings, updateSettings, readOwnProjects, known, update, liveOf, prepareMachineFileSeal, getRelayIdentity, request, want, hubOf, onChange,
}) => {
  let closed = false;
  let stopWatching = () => {};
  const settings = async () => saved.safeParse(await readSettings()).data;
  const paths = async () => (await settings())?.projects?.flatMap(entry => pathOf(entry) ?? []) ?? [];
  const isProjectDirectory = async (directory: string) => (await paths()).some(project => samePath(project, directory));
  async function sourceDirectory(directory: string) {
    const root = await realOrNull(directory);
    if (root) for (const project of await paths()) if (samePath(project, directory) || await realOrNull(project) === root) return root;
    return null;
  }
  async function projectsRoot() {
    const root = (await settings())?.nodeProjectsRoot?.trim() || '~/projects';
    return path.resolve(root.replace(/^~(?=\/|$)/, () => os.homedir()));
  }
  const satellites = createSatellites({
    storeFile: path.join(dataDir, 'satellites.json'), projectsRoot, git: satelliteGit, isBlocked: areRemoteMachinesBlocked, onChange,
    knownProjects: async () => (await readOwnProjects()).map(({ directory, identity }) => ({ path: directory, identity })),
    async registerProject(directory, label) { await upsertSatelliteProject(updateSettings, directory, label); },
  });
  const bindings = createSatelliteBindings({
    known, update, prepareMachineFileSeal, sourceDirectory, isIgnored, callJson: caller({ request, want, known }),
    reported: node => liveOf(node).status?.satellite ?? null,
    readRemotes: async directory => (await getRemotes(directory)).map(({ name, fetchUrl }) => ({ name, fetchUrl })),
    readPrefix: async directory => (await resolveWorktreeTopLevel(directory)).prefix ?? null,
    readFile: (root, file) => readIgnoredProjectFile(root, file, runGitCommand),
    isBlocked: () => closed || areRemoteMachinesBlocked(),
    isFilesBlocked: areRemoteMachineFilesBlocked, filesBlockedMessage: REMOTE_MACHINE_FILES_BLOCKED_ERROR,
  });
  setActiveSatellites(satellites);
  return {
    status: satellites.status, forget: bindings.forget, views: bindings.views, hooks: { stateOf: bindings.stateOf },
    observe(node, reconnected = false) {
      bindings.reconcile(node, reconnected).catch(() => console.warn(`[nodes] the satellite list could not be reconciled for machine ${node}`));
    },
    registerRoutes(app, express) {
      registerSatelliteRoutes(app, {
        satellites, hubOf, isIgnored, getRelayIdentity, isFilesBlocked: areRemoteMachineFilesBlocked, filesBlockedMessage: REMOTE_MACHINE_FILES_BLOCKED_ERROR,
        isProjectRoot: isProjectDirectory, git: runGitCommand,
        startSessionWorktree: directory => satelliteSessionDirectory(directory, { satellites, waitReady: waitForSetup, startIn: satelliteStartDirectory }),
      });
      registerSatelliteBindingRoutes(app, {
        express, getBindings: () => areRemoteMachinesBlocked() ? null : bindings, blockedMessage: REMOTE_MACHINES_BLOCKED_ERROR, isProjectDirectory,
      });
    },
    async start() {
      stopWatching = watchEnterprisePolicy({ onChange: satellites.policyChanged });
      await Promise.all([satellites.start(), bindings.start()]);
    },
    close() {
      closed = true;
      stopWatching();
      satellites.close();
      setActiveSatellites(null);
    },
  };
};
