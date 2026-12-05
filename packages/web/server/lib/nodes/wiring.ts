import os from 'node:os';
import path from 'node:path';

import { z } from 'zod';

import { HUB_CLIENT_KIND } from '../client-auth/hub-clients.js';
import { areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import { getRemotes, getWorktrees, runGitCommand } from '../git/service.js';
import { createNodeProjectsReader } from '../node-self/projects.js';
import { registerNodeSelfRoutes } from '../node-self/routes.js';
import { createNodeStatusReader } from '../node-self/status.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import { createNodesHost } from './host.js';
import { registerNodesRoutes } from './http.js';
import { createNodeRegistry } from './registry.js';

export const readServerLabel = () => {
  try {
    const name = os.hostname();
    return name.trim().length > 0 ? name.trim() : 'OpenChamber';
  } catch {
    return 'OpenChamber';
  }
};

const openRuntimes = new Set<() => void>();

export const closeMachinesRuntimes = () => {
  for (const close of openRuntimes) close();
  openRuntimes.clear();
};

export const refusesHubClients = (kind: string) => kind === HUB_CLIENT_KIND && areRemoteMachinesBlocked();

const machineSettingsSchema = z.object({
  nodeAgentSlots: z.number().int().min(1).max(64).optional().catch(undefined),
  projects: z.array(z.object({ path: z.string().min(1), label: z.string().optional() }).passthrough().nullable().catch(null)).optional().catch(undefined),
}).passthrough();

const readMachineSettings = async <Settings,>(readSettings: () => Promise<Settings>) => {
  const parsed = machineSettingsSchema.safeParse(await readSettings());
  return parsed.success ? parsed.data : { nodeAgentSlots: undefined, projects: undefined };
};

const projectEntries = (projects: z.infer<typeof machineSettingsSchema>['projects']) => (projects ?? []).flatMap((entry) => (
  entry ? [{ path: entry.path, label: entry.label?.trim() || null }] : []
));

const readDefaultBranch = async (directory: string) => {
  const result = await runGitCommand(directory, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const value = result.success ? result.stdout.trim() : '';
  return value.startsWith('origin/') ? value.slice('origin/'.length) : null;
};

export function createMachinesRuntime<Settings>({ dataDir, version, readSettings, readSessionStates, readSessionParent, getServerId, isActiveClientToken }: {
  isActiveClientToken: (token: string, req: Request) => Promise<boolean>;
  dataDir: string;
  version: string;
  readSettings: () => Promise<Settings>;
  readSessionStates: () => Readonly<Record<string, { status: string }>>;
  readSessionParent: (sessionId: string) => Promise<string | null>;
  getServerId: () => Promise<string | null>;
}) {
  const directory = path.join(dataDir, 'nodes');
  const registry = createNodeRegistry({ directory });
  const hubIdentity = async () => {
    const serverId = await getServerId();
    if (!serverId) throw new Error('This server has no identity yet; try again in a moment');
    return { serverId, label: readServerLabel(), version };
  };
  const installSpec = () => process.env.OPENCHAMBER_NODE_INSTALL_SPEC?.trim() || `@openchamber/web@${version}`;
  const relayClient = { appVersion: version, platform: process.env.OPENCHAMBER_RUNTIME || 'web' };
  const host = createNodesHost({ registry, hubIdentity, controlDirectory: path.join(directory, 'ssh'), installSpec, relayClient, isBlocked: areRemoteMachinesBlocked });

  const status = createNodeStatusReader({
    readServerId: getServerId,
    readName: readServerLabel,
    version,
    platform: process.platform,
    readSlotSetting: async () => (await readMachineSettings(readSettings)).nodeAgentSlots ?? null,
    machine: () => ({ cores: os.cpus().length, totalMemoryBytes: os.totalmem() }),
    readSessionStates,
    readSessionParent,
  });

  const projects = createNodeProjectsReader({
    readProjects: async () => projectEntries((await readMachineSettings(readSettings)).projects),
    readRemotes: async (projectDirectory) => (await getRemotes(projectDirectory)).map((remote) => ({ name: remote.name, fetchUrl: remote.fetchUrl })),
    readDefaultBranch,
    readWorktrees: async (projectDirectory) => (await getWorktrees(projectDirectory)).map((worktree) => ({ path: worktree.path ?? '', branch: worktree.branch })),
  });

  const registerRoutes = (app: Application, express: ExpressFactory) => {
    registerNodeSelfRoutes(app, { readStatus: status.read, readProjects: projects, isActiveClientToken });
    registerNodesRoutes(app, { express, getHost: () => (areRemoteMachinesBlocked() ? null : host), blockedMessage: REMOTE_MACHINES_BLOCKED_ERROR });
  };

  openRuntimes.add(host.close);
  return { registerRoutes, start: host.start, close: host.close };
}
