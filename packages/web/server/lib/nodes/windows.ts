import { z } from 'zod';

import { createNodeRegistry, isHubLinked, newNodeId, parseRelayRoute, readRegistrySync } from './registry.js';
import type { JsonRecord, MachineWindow, NodeRecord, RegistryState, WindowSecrets } from './registry.js';

export interface DesktopHostEntry {
  id: string;
  label: string;
  url: string;
  apiUrl?: string;
  clientToken?: string;
  requestHeaders?: Record<string, string>;
  relay?: JsonRecord;
  nodeId?: string;
  serverId?: string;
}

export type SshInstanceEntry = JsonRecord & { id: string; auth?: JsonRecord };

const sshNamesSchema = z.object({ nickname: z.string().optional(), sshParsed: z.object({ destination: z.string() }).optional() });
const localForwardSchema = z.record(z.string(), z.json());

const NAME_LIMIT = 80;
const SSH_PLACEHOLDER_URL = 'http://127.0.0.1/';

const nameOf = (label: string, fallback: string) => label.trim().slice(0, NAME_LIMIT) || fallback.slice(0, NAME_LIMIT) || 'Machine';

const serverIdOf = (host: DesktopHostEntry) => host.serverId || (host.relay ? parseRelayRoute(host.relay)?.serverId ?? '' : '');

const hostOf = (node: NodeRecord & { window: MachineWindow }, secrets: WindowSecrets | undefined): DesktopHostEntry => {
  const host: DesktopHostEntry = { id: node.window.hostId, label: node.name, url: node.window.url, nodeId: node.id };
  if (node.window.apiUrl) host.apiUrl = node.window.apiUrl;
  if (secrets?.clientToken) host.clientToken = secrets.clientToken;
  if (secrets?.requestHeaders && Object.keys(secrets.requestHeaders).length > 0) host.requestHeaders = secrets.requestHeaders;
  if (node.window.relay) host.relay = node.window.relay;
  if (node.serverId) host.serverId = node.serverId;
  return host;
};

const hasWindow = (node: NodeRecord): node is NodeRecord & { window: MachineWindow } => node.window !== undefined;

export const desktopWindowsOf = (state: RegistryState) => {
  const windowed = state.nodes.filter(hasWindow);
  return {
    hosts: windowed.map((node) => hostOf(node, state.credentials[node.id]?.window)),
    sshInstances: windowed.flatMap((node): SshInstanceEntry[] => (node.window.ssh
      ? [{ ...node.window.ssh, id: node.window.hostId, auth: state.credentials[node.id]?.window?.sshAuth ?? {} }]
      : [])),
  };
};

export const readDesktopWindowsSync = (directory: string) => desktopWindowsOf(readRegistrySync(directory));

type SecretsDraft = { [Field in keyof WindowSecrets]?: WindowSecrets[Field] | undefined };

const setSecrets = (state: RegistryState, nodeId: string, change: (secrets: SecretsDraft) => SecretsDraft) => {
  const entry = { ...state.credentials[nodeId] };
  const kept = Object.fromEntries(Object.entries(change({ ...entry.window })).filter(([, value]) => value !== undefined));
  if (Object.keys(kept).length > 0) entry.window = kept;
  else delete entry.window;
  if (Object.keys(entry).length > 0) state.credentials[nodeId] = entry;
  else delete state.credentials[nodeId];
};

const dropWindow = (state: RegistryState, node: NodeRecord) => {
  if (!isHubLinked(node)) {
    state.nodes = state.nodes.filter((entry) => entry.id !== node.id);
    delete state.credentials[node.id];
    return;
  }
  delete node.window;
  setSecrets(state, node.id, () => ({}));
};

const windowRecordFor = (state: RegistryState, hostId: string, serverId: string, name: string, now: string) => {
  const existing = state.nodes.find((node) => node.window?.hostId === hostId)
    ?? (serverId ? state.nodes.find((node) => node.serverId === serverId && !node.window) : undefined);
  if (existing) return existing;
  const created: NodeRecord = {
    id: newNodeId(new Set(state.nodes.map((node) => node.id))),
    name,
    serverId,
    source: 'desktop',
    routes: [],
    clientId: '',
    auto: true,
    satellite: [],
    addedAt: now,
    lastSeenAt: null,
    last: null,
  };
  state.nodes.push(created);
  return created;
};

const upsertHost = (state: RegistryState, host: DesktopHostEntry, now: string) => {
  const serverId = serverIdOf(host);
  const node = windowRecordFor(state, host.id, serverId, nameOf(host.label, host.url), now);
  node.name = nameOf(host.label, node.name);
  if (!node.serverId && serverId) node.serverId = serverId;
  const window: MachineWindow = { hostId: host.id, url: host.url };
  if (host.apiUrl) window.apiUrl = host.apiUrl;
  if (host.relay) window.relay = host.relay;
  if (node.window?.ssh) window.ssh = node.window.ssh;
  node.window = window;
  setSecrets(state, node.id, (secrets) => ({ ...secrets, clientToken: host.clientToken, requestHeaders: host.requestHeaders }));
};

const attachSsh = (state: RegistryState, instance: SshInstanceEntry, now: string) => {
  const { id, auth, ...settings } = instance;
  const names = sshNamesSchema.safeParse(settings).data;
  const nickname = names?.nickname ?? '';
  const node = windowRecordFor(state, id, '', nameOf(nickname, names?.sshParsed?.destination ?? id), now);
  node.window = { url: SSH_PLACEHOLDER_URL, ...node.window, hostId: id, ssh: settings };
  if (nickname.trim()) node.name = nameOf(nickname, node.name);
  setSecrets(state, node.id, (secrets) => ({ ...secrets, sshAuth: auth && Object.keys(auth).length > 0 ? auth : undefined }));
};

const orderLike = (state: RegistryState, hostIds: string[]) => {
  const rank = (node: NodeRecord) => {
    const index = node.window ? hostIds.indexOf(node.window.hostId) : -1;
    return index === -1 ? hostIds.length : index;
  };
  state.nodes = state.nodes.map((node, index) => ({ node, index })).sort((a, b) => rank(a.node) - rank(b.node) || a.index - b.index).map(({ node }) => node);
};

export function createDesktopWindows({ directory, now = () => new Date().toISOString() }: { directory: string; now?: () => string }) {
  const registry = createNodeRegistry({ directory });
  const change = (apply: (state: RegistryState) => void) => registry.mutate((state) => {
    apply(state);
    return { state, result: undefined };
  });

  const writeHosts = (hosts: DesktopHostEntry[]) => change((state) => {
    const wanted = new Set(hosts.map((host) => host.id));
    for (const node of [...state.nodes]) if (node.window && !wanted.has(node.window.hostId)) dropWindow(state, node);
    for (const host of hosts) upsertHost(state, host, now());
    orderLike(state, hosts.map((host) => host.id));
  });

  const setSshInstances = (instances: SshInstanceEntry[]) => change((state) => {
    const wanted = new Set(instances.map((instance) => instance.id));
    for (const node of [...state.nodes]) if (node.window?.ssh && !wanted.has(node.window.hostId)) dropWindow(state, node);
    for (const instance of instances) attachSsh(state, instance, now());
  });

  const updateSshHostRuntime = (hostId: string, label: string, url: string, clientToken: string) => change((state) => {
    const node = windowRecordFor(state, hostId, '', nameOf(label, hostId), now());
    node.name = nameOf(label, node.name);
    node.window = { ...node.window, hostId, url, apiUrl: url };
    if (clientToken.trim()) setSecrets(state, node.id, (secrets) => ({ ...secrets, clientToken: clientToken.trim() }));
  });

  const persistSshLocalPort = (hostId: string, localPort: number) => change((state) => {
    const ssh = state.nodes.find((node) => node.window?.hostId === hostId)?.window?.ssh;
    if (!ssh) return;
    ssh.localForward = { ...localForwardSchema.safeParse(ssh.localForward).data, preferredLocalPort: localPort };
  });

  const importDesktopSettings = ({ hosts, sshInstances }: { hosts: DesktopHostEntry[]; sshInstances: SshInstanceEntry[] }) => change((state) => {
    const imported = new Set(state.importedDesktopHosts);
    for (const host of hosts) if (!imported.has(host.id)) upsertHost(state, host, now());
    for (const instance of sshInstances) if (!imported.has(instance.id)) attachSsh(state, instance, now());
    state.importedDesktopHosts = [...new Set([...state.importedDesktopHosts, ...hosts.map((host) => host.id), ...sshInstances.map((instance) => instance.id)])];
  });

  return { writeHosts, setSshInstances, updateSshHostRuntime, persistSshLocalPort, importDesktopSettings };
}
