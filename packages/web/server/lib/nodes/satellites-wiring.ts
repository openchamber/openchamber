import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { z } from 'zod';

import { REMOTE_MACHINE_FILES_BLOCKED_ERROR, REMOTE_MACHINES_BLOCKED_ERROR, areRemoteMachineFilesBlocked, areRemoteMachinesBlocked, watchEnterprisePolicy } from '../enterprise-mode.js';
import { isGitIgnored } from '../git/ignored-paths.js';
import { getRemotes, resolveWorktreeTopLevel, runGitCommand, validateWorktreeDirectory, waitForActiveWorktreeBootstrap } from '../git/service.js';
import type { NodeProject } from '../node-self/projects.js';
import { SEALED_PROJECT_FILES_ROUTE } from '../node-self/file-seal.js';
import { readIgnoredProjectFile } from '../node-self/project-files.js';
import type { HubCaller } from '../node-self/routes.js';
import { registerSatelliteRoutes } from '../node-self/satellite-routes.js';
import { createSatellites, satelliteSessionDirectory, setActiveSatellites } from '../node-self/satellite.js';
import { createStartDirectoryResolver } from '../openchamber-sessions/worktree-start-directory.js';
import { createProjectIdFromPath } from '../projects/project-id.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import type { RelayIdentity } from '../relay/identity.js';
import type { JsonValue } from '../event-stream/contracts.js';
import type { UpdateSettingsFromDisk } from '../settings/settings-write-queue.js';
import { readCappedText } from '../upstreams/event-sources.js';
import { failureCode } from './errors.js';
import { machineFilesNeedUpdate, type PrepareMachineFileSeal } from './file-sealing.js';
import type { NodesHost, NodeLiveStatus } from './host.js';
import type { NodeRecord } from './registry.js';
import type { StreamAnswer } from './transport.js';
import { registerSatelliteBindingRoutes } from './satellites-routes.js';
import { satelliteGit } from './satellites-git.js';
import { SatelliteError, createSatelliteBindings } from './satellites.js';

const MAX_ANSWER_BYTES = 1024 * 1024;

const answerSchema = z.object({ error: z.string(), code: z.string().optional() }).passthrough();

const settingsSchema = z.object({
  nodeProjectsRoot: z.string().optional().catch(undefined),
  projects: z.array(z.unknown()).optional().catch(undefined),
}).passthrough();
const projectPathSchema = z.object({ path: z.string().min(1) }).passthrough();

const expandHome = (value: string) => (value === '~' ? os.homedir() : value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value);

const samePath = (left: string, right: string) => path.resolve(left).replace(/[\\/]+$/, '') === path.resolve(right).replace(/[\\/]+$/, '');

export const upsertSatelliteProject = (updateSettings: UpdateSettingsFromDisk, directory: string, label: string) => updateSettings((current) => {
  const projects = settingsSchema.safeParse(current).data?.projects ?? [];
  if (projects.some((entry) => {
    const saved = projectPathSchema.safeParse(entry).data;
    return saved && samePath(saved.path, directory);
  })) return current;
  return { ...current, projects: [...projects, { id: createProjectIdFromPath(directory), path: directory, label, addedAt: Date.now() }] };
});

const isIgnored = (root: string, relative: string) => isGitIgnored(runGitCommand, root, relative, 2_000);

const parseAnswer = (text: string): JsonValue | null => {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

const callerOf = (request: NodesHost['request'], want: (nodeId: string) => void, known: () => Promise<NodeRecord[]>) => async (nodeId: string, call: { method: string; path: string; body?: object; timeoutMs: number }) => {
  want(nodeId);
  let answer: StreamAnswer;
  try {
    answer = await request(nodeId, { method: call.method, path: call.path, headers: { accept: 'application/json', 'content-type': 'application/json' }, body: call.body ? Buffer.from(JSON.stringify(call.body), 'utf8') : null, timeoutMs: call.timeoutMs });
  } catch (error) {
    const code = failureCode(error) ?? 'node_unreachable';
    throw new SatelliteError(code, error instanceof Error ? error.message : 'The machine cannot be reached right now', 503);
  }
  const text = await readCappedText(answer.body, MAX_ANSWER_BYTES);
  const payload = parseAnswer(text);
  if (answer.status >= 200 && answer.status < 300) return payload;
  const failure = answerSchema.safeParse(payload);
  if (call.path === SEALED_PROJECT_FILES_ROUTE && (answer.status === 404 && failure.data?.code !== 'project_not_found' || answer.status === 405)) {
    throw machineFilesNeedUpdate((await known()).find((node) => node.id === nodeId)?.name ?? nodeId);
  }
  if (answer.status === 404 && !failure.success) throw new SatelliteError('needs_update', 'The machine runs an OpenChamber that cannot keep projects ready yet; update it', 409);
  throw new SatelliteError(failure.data?.code ?? 'node_failed', failure.data?.error ?? `The machine answered with ${answer.status}`, answer.status >= 500 ? 503 : answer.status);
};

const SETUP_WAIT_MS = 60_000;

const resolveStartDirectory = createStartDirectoryResolver({ resolveWorktreeTopLevel, validateWorktreeDirectory });

export const satelliteStartDirectory = async (directory: string, worktreeRoot: string) => (await resolveStartDirectory({ projectPath: directory, worktreeRoot })).directory;

const waitForSetup = (worktree: string) => new Promise<void>((resolve) => {
  const timer = setTimeout(resolve, SETUP_WAIT_MS);
  timer.unref?.();
  void waitForActiveWorktreeBootstrap(worktree).catch(() => undefined).finally(() => {
    clearTimeout(timer);
    resolve();
  });
});

export function createSatelliteRuntime<Settings>({ dataDir, readSettings, updateSettings, readOwnProjects, known, update, liveOf, prepareMachineFileSeal, getRelayIdentity, request, want, hubOf, onChange }: {
  dataDir: string;
  readSettings: () => Promise<Settings>;
  updateSettings: UpdateSettingsFromDisk;
  readOwnProjects: () => Promise<NodeProject[]>;
  known: () => Promise<NodeRecord[]>;
  update: (nodeId: string, change: (node: NodeRecord) => NodeRecord) => Promise<NodeRecord | null>;
  liveOf: (nodeId: string) => { status: NodeLiveStatus | null };
  prepareMachineFileSeal: PrepareMachineFileSeal;
  getRelayIdentity: () => Promise<RelayIdentity>;
  request: NodesHost['request'];
  want: (nodeId: string) => void;
  hubOf: (req: Request) => Promise<HubCaller | null>;
  onChange: () => void;
}) {
  const readMachineSettings = async () => settingsSchema.safeParse(await readSettings()).data ?? { nodeProjectsRoot: undefined, projects: undefined };
  const projectPaths = async () => ((await readMachineSettings()).projects ?? []).flatMap((entry) => projectPathSchema.safeParse(entry).data?.path ?? []);
  const isProjectDirectory = async (directory: string) => (await projectPaths()).some((projectPath) => samePath(projectPath, directory));
  const sourceDirectory = async (directory: string) => {
    const root = await fs.realpath(directory).catch(() => null);
    if (!root) return null;
    for (const projectPath of await projectPaths()) {
      if (samePath(projectPath, directory) || await fs.realpath(projectPath).catch(() => null) === root) return root;
    }
    return null;
  };

  const machine = createSatellites({
    storeFile: path.join(dataDir, 'satellites.json'),
    projectsRoot: async () => path.resolve(expandHome((await readMachineSettings()).nodeProjectsRoot?.trim() || '~/projects')),
    knownProjects: async () => (await readOwnProjects()).map((project) => ({ path: project.directory, identity: project.identity })),
    registerProject: async (directory, label) => {
      await upsertSatelliteProject(updateSettings, directory, label);
    },
    git: satelliteGit,
    isBlocked: areRemoteMachinesBlocked,
    onChange,
  });

  const reported = (nodeId: string) => liveOf(nodeId).status?.satellite ?? null;
  let closed = false;
  const bindings = createSatelliteBindings({
    known,
    update,
    reported,
    prepareMachineFileSeal,
    callJson: callerOf(request, want, known),
    readRemotes: async (directory) => (await getRemotes(directory)).map((remote) => ({ name: remote.name, fetchUrl: remote.fetchUrl })),
    readPrefix: async (directory) => (await resolveWorktreeTopLevel(directory)).prefix ?? null,
    sourceDirectory,
    isIgnored,
    readFile: (root, relative) => readIgnoredProjectFile(root, relative, runGitCommand),
    isBlocked: () => closed || areRemoteMachinesBlocked(),
    isFilesBlocked: areRemoteMachineFilesBlocked,
    filesBlockedMessage: REMOTE_MACHINE_FILES_BLOCKED_ERROR,
  });

  setActiveSatellites(machine);
  let stopPolicyWatch: () => void = () => undefined;

  return {
    status: machine.status,
    observe: (nodeId: string, reconnected = false) => {
      void bindings.reconcile(nodeId, reconnected).catch(() => console.warn(`[nodes] the satellite list could not be reconciled for machine ${nodeId}`));
    },
    forget: bindings.forget,
    views: bindings.views,
    hooks: {
      stateOf: bindings.stateOf,
    },
    registerRoutes: (app: Application, express: ExpressFactory) => {
      registerSatelliteRoutes(app, { satellites: machine, hubOf, isFilesBlocked: areRemoteMachineFilesBlocked, filesBlockedMessage: REMOTE_MACHINE_FILES_BLOCKED_ERROR, isIgnored, isProjectRoot: isProjectDirectory, git: runGitCommand, getRelayIdentity, startSessionWorktree: (directory) => satelliteSessionDirectory(directory, { satellites: machine, waitReady: waitForSetup, startIn: satelliteStartDirectory }) });
      registerSatelliteBindingRoutes(app, { express, getBindings: () => (areRemoteMachinesBlocked() ? null : bindings), blockedMessage: REMOTE_MACHINES_BLOCKED_ERROR, isProjectDirectory });
    },
    start: async () => {
      stopPolicyWatch = watchEnterprisePolicy({ onChange: machine.policyChanged });
      await Promise.all([machine.start(), bindings.start()]);
    },
    close: () => {
      closed = true;
      stopPolicyWatch();
      machine.close();
      setActiveSatellites(null);
    },
  };
}
