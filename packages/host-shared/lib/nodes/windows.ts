import { z } from 'zod';

import { createNodeRegistry, isHubLinked, isValidRecord, mergeRoutes, newNodeId, parseRelayRoute, readRegistrySync } from './registry.js';
import type { JsonRecord, MachineWindow, NodeRecord, NodeRoute, RegistryState, WindowSecrets } from './registry.js';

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
const sshAddressSchema = z.object({
  sshParsed: z.object({ destination: z.string(), args: z.array(z.string()) }),
  remoteOpenchamber: z.object({ mode: z.string().optional(), preferredPort: z.number().optional() }).optional(),
});
const localForwardSchema = z.record(z.string(), z.json());

const NAME_LIMIT = 80;
const SSH_PLACEHOLDER_URL = 'http://127.0.0.1/';
const RELAY_ONLY = /^relay:\/\//i;

const nameOf = (label: string, fallback: string) => label.trim().slice(0, NAME_LIMIT) || fallback.slice(0, NAME_LIMIT) || 'Machine';

const serverIdOf = (host: DesktopHostEntry) => host.serverId || (host.relay ? parseRelayRoute(host.relay)?.serverId ?? '' : '');

export const sshAddressOf = (settings: JsonRecord) => {
  const { sshParsed, remoteOpenchamber } = sshAddressSchema.safeParse(settings).data ?? {};
  if (!sshParsed) return '';
  const externalPort = remoteOpenchamber?.mode === 'external' ? remoteOpenchamber.preferredPort ?? 0 : null;
  return JSON.stringify([sshParsed.destination, sshParsed.args, externalPort]);
};

export const windowRoutes = (window: MachineWindow, secrets: WindowSecrets | undefined): NodeRoute[] => {
  if (window.ssh) return [{ kind: 'forward', hostId: window.hostId }];
  const address = (() => {
    if (RELAY_ONLY.test(window.url)) return null;
    try {
      return new URL(window.apiUrl || window.url).origin;
    } catch {
      return null;
    }
  })();
  const routes: NodeRoute[] = [];
  if (address) {
    const direct: NodeRoute = { kind: 'direct', url: address };
    if (secrets?.requestHeaders && Object.keys(secrets.requestHeaders).length > 0) direct.headers = secrets.requestHeaders;
    routes.push(direct);
  }
  const relay = window.relay ? parseRelayRoute(window.relay) : null;
  if (relay) routes.push(relay);
  return routes;
};

const hostOf = (node: NodeRecord, window: MachineWindow, secrets: WindowSecrets | undefined): DesktopHostEntry => {
  const host: DesktopHostEntry = { id: window.hostId, label: node.name, url: window.url, nodeId: node.id };
  if (window.apiUrl) host.apiUrl = window.apiUrl;
  if (secrets?.clientToken) host.clientToken = secrets.clientToken;
  if (secrets?.requestHeaders && Object.keys(secrets.requestHeaders).length > 0) host.requestHeaders = secrets.requestHeaders;
  if (window.relay) host.relay = window.relay;
  if (node.serverId) host.serverId = node.serverId;
  return host;
};

const needsWindow = (node: NodeRecord) => isHubLinked(node) && node.removal !== 'pending' && !node.windows?.length;

export const desktopWindowsOf = (state: RegistryState) => {
  const windows = state.nodes.flatMap((node) => (node.windows ?? []).map((window) => ({ node, window, secrets: state.credentials[node.id]?.windows?.[window.hostId] })));
  return {
    unpairedWindows: state.nodes.filter(needsWindow).map(({ id, name, serverId, routes }) => ({
      id, name, serverId,
      addresses: routes.flatMap((route) => route.kind === 'direct' && !route.headers ? [route.url] : []),
    })),
    hosts: windows.map(({ node, window, secrets }) => hostOf(node, window, secrets)),
    sshInstances: windows.flatMap(({ window, secrets }): SshInstanceEntry[] => (window.ssh ? [{ ...window.ssh, id: window.hostId, auth: secrets?.sshAuth ?? {} }] : [])),
  };
};

export const readDesktopWindowsSync = (directory: string) => desktopWindowsOf(readRegistrySync(directory));

type SecretsDraft = { [Field in keyof WindowSecrets]?: WindowSecrets[Field] | undefined };

const secretsOf = (state: RegistryState, nodeId: string, hostId: string) => state.credentials[nodeId]?.windows?.[hostId];

const setSecrets = (state: RegistryState, nodeId: string, hostId: string, change: (secrets: SecretsDraft) => SecretsDraft) => {
  const entry = { ...state.credentials[nodeId] };
  const windows = { ...entry.windows };
  const kept = Object.fromEntries(Object.entries(change({ ...windows[hostId] })).filter(([, value]) => value !== undefined));
  if (Object.keys(kept).length > 0) windows[hostId] = kept;
  else delete windows[hostId];
  if (Object.keys(windows).length > 0) entry.windows = windows;
  else delete entry.windows;
  if (Object.keys(entry).length > 0) state.credentials[nodeId] = entry;
  else delete state.credentials[nodeId];
};

const recordOfWindow = (state: RegistryState, hostId: string) => state.nodes.find((node) => node.windows?.some((window) => window.hostId === hostId));

const reconcileRoutes = (node: NodeRecord, before: NodeRoute[], after: NodeRoute[]) => {
  if (!isHubLinked(node)) return;
  const stale = (route: NodeRoute) => before.some((entry) => JSON.stringify(entry) === JSON.stringify(route)) && !after.some((entry) => JSON.stringify(entry) === JSON.stringify(route));
  node.routes = mergeRoutes(after, node.routes.filter((route) => !stale(route)));
};

const setWindow = (state: RegistryState, node: NodeRecord, window: MachineWindow, change: (secrets: SecretsDraft) => SecretsDraft) => {
  const previous = node.windows?.find((entry) => entry.hostId === window.hostId);
  const before = previous ? windowRoutes(previous, secretsOf(state, node.id, window.hostId)) : [];
  node.windows = previous ? (node.windows ?? []).map((entry) => (entry.hostId === window.hostId ? window : entry)) : [...(node.windows ?? []), window];
  delete node.removal;
  setSecrets(state, node.id, window.hostId, change);
  reconcileRoutes(node, before, windowRoutes(window, secretsOf(state, node.id, window.hostId)));
};

const dropWindow = (state: RegistryState, node: NodeRecord, hostId: string, removed: string[]) => {
  const window = node.windows?.find((entry) => entry.hostId === hostId);
  if (!window) return;
  const last = node.windows?.length === 1;
  if (!last || !isHubLinked(node)) reconcileRoutes(node, windowRoutes(window, secretsOf(state, node.id, hostId)), []);
  node.windows = (node.windows ?? []).filter((entry) => entry.hostId !== hostId);
  setSecrets(state, node.id, hostId, () => ({}));
  if (node.windows.length > 0) return;
  delete node.windows;
  if (isHubLinked(node)) {
    node.removal = 'pending';
    removed.push(node.id);
    return;
  }
  state.nodes = state.nodes.filter((entry) => entry.id !== node.id);
  delete state.credentials[node.id];
};

export const absorbWindows = (state: RegistryState, fromId: string, intoId: string) => {
  const from = state.nodes.find((node) => node.id === fromId);
  const into = state.nodes.find((node) => node.id === intoId);
  if (!from || !into || from === into) return;
  for (const window of from.windows ?? []) {
    const secrets = secretsOf(state, from.id, window.hostId);
    setWindow(state, into, window, () => ({ ...secrets }));
  }
  state.nodes = state.nodes.filter((node) => node.id !== from.id);
  delete state.credentials[from.id];
};

const windowRecordFor = (state: RegistryState, hostId: string, serverId: string, name: string, now: string) => {
  const existing = recordOfWindow(state, hostId) ?? (serverId ? state.nodes.find((node) => node.serverId === serverId) : undefined);
  if (existing) return existing;
  const created: NodeRecord = {
    id: newNodeId(new Set(state.nodes.map((node) => node.id))),
    name,
    serverId,
    source: 'desktop',
    routes: [],
    clientId: '',
    auto: true,
    agents: false,
    satellite: [],
    addedAt: now,
    lastSeenAt: null,
    last: null,
  };
  state.nodes.push(created);
  return created;
};

const moveWindow = (state: RegistryState, node: NodeRecord, window: MachineWindow, serverId: string, now: string, secrets: SecretsDraft) => {
  reconcileRoutes(node, windowRoutes(window, secretsOf(state, node.id, window.hostId)), []);
  node.windows = node.windows?.filter((entry) => entry.hostId !== window.hostId);
  setSecrets(state, node.id, window.hostId, () => ({}));
  if (!node.windows?.length) {
    delete node.windows;
    if (!isHubLinked(node)) {
      state.nodes = state.nodes.filter((entry) => entry !== node);
      delete state.credentials[node.id];
    }
  }
  setWindow(state, windowRecordFor(state, window.hostId, serverId, node.name, now), window, () => ({ ...secrets }));
};

const forgetServer = (state: RegistryState, hostId: string, now: string) => {
  const node = recordOfWindow(state, hostId);
  const window = node?.windows?.find((entry) => entry.hostId === hostId);
  if (!node?.serverId || !window) return;
  const position = state.nodes.indexOf(node);
  const { clientToken: _clientToken, requestHeaders: _requestHeaders, ...kept } = secretsOf(state, node.id, hostId) ?? {};
  moveWindow(state, node, window, '', now, kept);
  const [created] = state.nodes.splice(-1);
  if (created) state.nodes.splice(state.nodes[position] === node ? position + 1 : position, 0, created);
};

const followServer = (state: RegistryState, host: Pick<DesktopHostEntry, 'id' | 'clientToken'>, serverId: string, now: string) => {
  const node = recordOfWindow(state, host.id);
  if (!node || !serverId || node.serverId === serverId) return;
  const secrets = secretsOf(state, node.id, host.id);
  const held = secrets?.clientToken;
  if (held && (!host.clientToken || held === host.clientToken)) return;
  const target = state.nodes.find((entry) => entry.serverId === serverId);
  if (!target && !isHubLinked(node) && node.windows?.length === 1) {
    node.serverId = serverId;
    return;
  }
  const window = node.windows?.find((entry) => entry.hostId === host.id);
  if (!window) return;
  moveWindow(state, node, window, serverId, now, { ...secrets });
};

const upsertHost = (state: RegistryState, host: DesktopHostEntry, now: string) => {
  const serverId = serverIdOf(host);
  followServer(state, host, serverId, now);
  const node = windowRecordFor(state, host.id, serverId, nameOf(host.label, host.url), now);
  node.name = nameOf(host.label, node.name);
  if (!node.serverId && serverId) node.serverId = serverId;
  const window: MachineWindow = { hostId: host.id, url: host.url };
  if (host.apiUrl) window.apiUrl = host.apiUrl;
  if (host.relay) window.relay = host.relay;
  const ssh = node.windows?.find((entry) => entry.hostId === host.id)?.ssh;
  if (ssh) window.ssh = ssh;
  setWindow(state, node, window, (secrets) => ({ ...secrets, clientToken: host.clientToken, requestHeaders: host.requestHeaders }));
};

const attachSsh = (state: RegistryState, instance: SshInstanceEntry, now: string) => {
  const { id, auth, ...settings } = instance;
  const names = sshNamesSchema.safeParse(settings).data;
  const nickname = names?.nickname ?? '';
  const saved = recordOfWindow(state, id)?.windows?.find((entry) => entry.hostId === id)?.ssh;
  if (saved && sshAddressOf(saved) !== sshAddressOf(settings)) forgetServer(state, id, now);
  const node = windowRecordFor(state, id, '', nameOf(nickname, names?.sshParsed?.destination ?? id), now);
  const previous = node.windows?.find((entry) => entry.hostId === id);
  setWindow(state, node, { url: SSH_PLACEHOLDER_URL, ...previous, hostId: id, ssh: settings }, (secrets) => ({ ...secrets, sshAuth: auth && Object.keys(auth).length > 0 ? auth : undefined }));
  if (nickname.trim()) node.name = nameOf(nickname, node.name);
};

const orderLike = (state: RegistryState, hostIds: string[]) => {
  const rank = (node: NodeRecord) => {
    const indexes = (node.windows ?? []).map((window) => hostIds.indexOf(window.hostId)).filter((index) => index !== -1);
    return indexes.length > 0 ? Math.min(...indexes) : hostIds.length;
  };
  state.nodes = state.nodes.map((node, index) => ({ node, index })).sort((a, b) => rank(a.node) - rank(b.node) || a.index - b.index).map(({ node }) => node);
};

const isolated = (state: RegistryState, apply: (draft: RegistryState) => void) => {
  const draft = structuredClone(state);
  try {
    apply(draft);
  } catch {
    return state;
  }
  return draft.nodes.every(isValidRecord) ? draft : state;
};

export function createDesktopWindows({ directory, now = () => new Date().toISOString() }: { directory: string; now?: () => string }) {
  const registry = createNodeRegistry({ directory });
  const change = (apply: (state: RegistryState, removed: string[]) => RegistryState | void) => registry.mutate((state) => {
    const removed: string[] = [];
    return { state: apply(state, removed) ?? state, result: removed };
  });

  const attachWindow = (host: DesktopHostEntry) => change((state) => {
    const node = state.nodes.find((entry) => entry.id === host.nodeId && entry.serverId === host.serverId);
    if (!node || !needsWindow(node) || recordOfWindow(state, host.id) || !host.clientToken
      || (host.relay && parseRelayRoute(host.relay)?.serverId !== node.serverId)) {
      throw new Error('The machine or its desktop connection changed during sign-in');
    }
    upsertHost(state, { ...host, label: node.name }, now());
  });

  const writeHosts = (hosts: DesktopHostEntry[]) => change((state, removed) => {
    const wanted = new Set(hosts.map((host) => host.id));
    for (const node of [...state.nodes]) {
      for (const window of [...(node.windows ?? [])]) if (!window.ssh && !wanted.has(window.hostId)) dropWindow(state, node, window.hostId, removed);
    }
    for (const host of hosts) upsertHost(state, host, now());
    orderLike(state, hosts.map((host) => host.id));
  });

  const setSshInstances = (instances: SshInstanceEntry[]) => change((state, removed) => {
    const wanted = new Set(instances.map((instance) => instance.id));
    for (const node of [...state.nodes]) {
      for (const window of [...(node.windows ?? [])]) if (window.ssh && !wanted.has(window.hostId)) dropWindow(state, node, window.hostId, removed);
    }
    for (const instance of instances) attachSsh(state, instance, now());
  });

  const updateSshHostRuntime = (hostId: string, label: string, url: string, clientToken: string, serverId = '') => change((state) => {
    followServer(state, { id: hostId, clientToken: clientToken.trim() }, serverId, now());
    const node = windowRecordFor(state, hostId, '', nameOf(label, hostId), now());
    node.name = nameOf(label, node.name);
    const previous = node.windows?.find((entry) => entry.hostId === hostId);
    setWindow(state, node, { ...previous, hostId, url, apiUrl: url }, (secrets) => (clientToken.trim() ? { ...secrets, clientToken: clientToken.trim() } : secrets));
  });

  const persistSshLocalPort = (hostId: string, localPort: number) => change((state) => {
    const ssh = recordOfWindow(state, hostId)?.windows?.find((window) => window.hostId === hostId)?.ssh;
    if (!ssh) return;
    ssh.localForward = { ...localForwardSchema.safeParse(ssh.localForward).data, preferredLocalPort: localPort };
  });

  const importDesktopSettings = ({ hosts, sshInstances }: { hosts: DesktopHostEntry[]; sshInstances: SshInstanceEntry[] }) => change((state) => {
    const imported = new Set(state.importedDesktopHosts);
    let next = state;
    for (const host of hosts) if (!imported.has(host.id)) next = isolated(next, (draft) => upsertHost(draft, host, now()));
    for (const instance of sshInstances) if (!imported.has(instance.id)) next = isolated(next, (draft) => attachSsh(draft, instance, now()));
    next.importedDesktopHosts = [...new Set([...state.importedDesktopHosts, ...hosts.map((host) => host.id), ...sshInstances.map((instance) => instance.id)])];
    return next;
  });

  return { attachWindow, writeHosts, setSshInstances, updateSshHostRuntime, persistSshLocalPort, importDesktopSettings };
}
