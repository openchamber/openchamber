import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { machineFileKeySchema } from '../node-self/file-seal.js';
import { withSourceControlFileLock } from '../source-control/file-lock.js';
import { machineKeyChanged, sameMachineFileKey } from './file-sealing.js';

export const NODE_ID = /^[0-9a-f]{12}$/;

const headersSchema = z.record(z.string(), z.string());
const directRouteSchema = z.object({ kind: z.literal('direct'), url: z.string().url(), headers: headersSchema.optional() });
const sshRouteSchema = z.object({ kind: z.literal('ssh'), destination: z.string().min(1).max(300), port: z.number().int().min(1).max(65_535), command: z.string().min(1).max(300).optional() });
const forwardRouteSchema = z.object({ kind: z.literal('forward'), hostId: z.string().min(1).max(200) });
const relayKeySchema = z.object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string().min(1), y: z.string().min(1) });
const relayUrlSchema = z.string().url()
  .refine((value) => /^wss?:\/\//i.test(value), 'A relay address starts with ws:// or wss://')
  .refine((value) => !value.includes('#'), 'A relay address has no fragment');
const relayRouteSchema = z.object({ kind: z.literal('relay'), relayUrl: relayUrlSchema, serverId: z.string().min(1).max(200), hostEncPubJwk: relayKeySchema });
const routeSchema = z.discriminatedUnion('kind', [directRouteSchema, sshRouteSchema, forwardRouteSchema, relayRouteSchema]);

const jsonRecordSchema = z.record(z.string(), z.json());
const windowSchema = z.object({
  hostId: z.string().min(1),
  url: z.string(),
  apiUrl: z.string().optional(),
  relay: jsonRecordSchema.optional(),
  ssh: jsonRecordSchema.optional(),
});

const recordFields = {
  id: z.string().regex(NODE_ID),
  name: z.string().min(1).max(80),
  serverId: z.string(),
  fileKey: machineFileKeySchema.optional(),
  source: z.string().min(1),
  routes: z.array(routeSchema),
  clientId: z.string(),
  auto: z.boolean(),
  satellite: z.array(z.unknown()),
  addedAt: z.string(),
  lastSeenAt: z.string().nullable(),
  last: z.object({ version: z.string(), platform: z.string(), capabilities: z.array(z.string()) }).nullable(),
  windows: z.array(windowSchema).optional(),
  hubLink: z.literal('needs_update').optional(),
  removal: z.literal('pending').optional(),
};
const recordSchema = z.object(recordFields);
const storedRecordSchema = z.object({ ...recordFields, routes: z.array(z.unknown()), window: windowSchema.optional() });

const storeSchema = z.object({ version: z.literal(1), nodes: z.array(z.unknown()), importedDesktopHosts: z.array(z.string()).optional() });
const windowSecretsSchema = z.object({
  clientToken: z.string().optional(),
  requestHeaders: headersSchema.optional(),
  sshAuth: jsonRecordSchema.optional(),
});
const credentialsSchema = z.record(z.string(), z.object({
  token: z.string().startsWith('oc_client_').optional(),
  windows: z.record(z.string(), windowSecretsSchema).optional(),
  window: windowSecretsSchema.optional(),
}));

export type NodeRoute = z.infer<typeof routeSchema>;
export type DirectRoute = z.infer<typeof directRouteSchema>;
export type SshRoute = z.infer<typeof sshRouteSchema>;
export type ForwardRoute = z.infer<typeof forwardRouteSchema>;
export type RelayRoute = z.infer<typeof relayRouteSchema>;
export type MachineWindow = z.infer<typeof windowSchema>;
export type JsonRecord = z.infer<typeof jsonRecordSchema>;
export type WindowSecrets = z.infer<typeof windowSecretsSchema>;
export type NodeCredentials = z.infer<typeof credentialsSchema>;

export const parseRelayRoute = <Candidate,>(candidate: Candidate): RelayRoute | null => {
  const parsed = relayRouteSchema.safeParse({ ...candidate, kind: 'relay' });
  return parsed.success ? parsed.data : null;
};
export type NodeRecord = z.infer<typeof recordSchema>;

export interface NodeEnrollment {
  name: string;
  serverId: string;
  fileKey?: NonNullable<NodeRecord['fileKey']>;
  source: string;
  routes: NodeRoute[];
  clientId: string;
  token: string;
  last: NodeRecord['last'];
}

export interface RegistryState {
  nodes: NodeRecord[];
  credentials: NodeCredentials;
  importedDesktopHosts: string[];
}

export const isHubLinked = (node: NodeRecord) => node.clientId !== '' && node.serverId !== '';

export const isValidRecord = (node: NodeRecord) => recordSchema.safeParse(node).success;

const sameRoute = (a: NodeRoute, b: NodeRoute) => JSON.stringify(a) === JSON.stringify(b);

const replacedBy = (fresh: NodeRoute[]) => (route: NodeRoute) => fresh.some((entry) => sameRoute(entry, route) || (entry.kind === 'relay' && route.kind === 'relay'));

export const mergeRoutes = (fresh: NodeRoute[], existing: NodeRoute[]) => {
  const merged = [...fresh, ...existing.filter((route) => !replacedBy(fresh)(route))];
  return [...merged.filter((route) => route.kind !== 'relay'), ...merged.filter((route) => route.kind === 'relay')];
};

const joinWindows = (kept: MachineWindow[] = [], absorbed: MachineWindow[] = []) => [...kept, ...absorbed.filter((window) => !kept.some((entry) => entry.hostId === window.hostId))];

interface StoredNodes { version: 1; nodes: NodeRecord[]; importedDesktopHosts?: string[] }

type StoredFile = StoredNodes | { version: 1; claims: Record<string, string> } | { version: 1; delegations: object[] } | NodeCredentials;

export const writePrivate = async (filePath: string, value: StoredFile) => {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const temporary = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.promises.writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
  await fs.promises.rename(temporary, filePath);
  await fs.promises.chmod(filePath, 0o600).catch(() => undefined);
};

export const readJson = async (filePath: string) => {
  try {
    return JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
};

const readJsonSync = (filePath: string) => {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
};

const filesOf = (directory: string) => ({
  nodesFile: path.join(directory, 'nodes.json'),
  credentialsFile: path.join(directory, 'credentials.json'),
  lockFile: path.join(directory, 'registry.lock'),
});

const parseFiles = (rawNodes: z.ZodSafeParseResult<z.infer<typeof storeSchema>> | null, rawCredentials: z.ZodSafeParseResult<NodeCredentials> | null, files: ReturnType<typeof filesOf>) => {
  if (rawNodes && !rawNodes.success) throw new Error(`${files.nodesFile} is not a machines registry`);
  if (rawCredentials && !rawCredentials.success) throw new Error(`${files.credentialsFile} could not be read`);
  return { store: rawNodes?.data ?? { version: 1 as const, nodes: [] }, credentials: rawCredentials?.data ?? {} };
};

const parseState = ({ store, credentials }: ReturnType<typeof parseFiles>, logger: Pick<Console, 'warn'>): RegistryState => {
  const nodes = store.nodes.flatMap((entry) => {
    const parsed = storedRecordSchema.safeParse(entry);
    if (!parsed.success) {
      logger.warn?.('[nodes] a registry entry could not be read and is left out');
      return [];
    }
    const routes = parsed.data.routes.flatMap((route) => {
      const checked = routeSchema.safeParse(route);
      if (checked.success) return [checked.data];
      logger.warn?.(`[nodes] a saved route of machine ${parsed.data.id} could not be read and is left out`);
      return [];
    });
    const { window: legacyWindow, ...record } = parsed.data;
    if (legacyWindow && !record.windows) {
      record.windows = [legacyWindow];
      const entry = credentials[record.id];
      if (entry?.window) entry.windows = { [legacyWindow.hostId]: entry.window };
    }
    delete credentials[record.id]?.window;
    return [{ ...record, routes }];
  });
  return { nodes, credentials, importedDesktopHosts: store.importedDesktopHosts ?? [] };
};

const parsedOrNull = <Parsed,>(schema: z.ZodType<Parsed>, raw: Awaited<ReturnType<typeof readJson>>) => (raw === null ? null : schema.safeParse(raw));

export const readRegistrySync = (directory: string, logger: Pick<Console, 'warn'> = console) => {
  const files = filesOf(directory);
  return parseState(parseFiles(parsedOrNull(storeSchema, readJsonSync(files.nodesFile)), parsedOrNull(credentialsSchema, readJsonSync(files.credentialsFile)), files), logger);
};

export const newNodeId = (taken: Set<string>) => {
  for (;;) {
    const id = crypto.randomBytes(6).toString('hex');
    if (!taken.has(id)) return id;
  }
};

const queues = new Map<string, Promise<unknown>>();

const NO_HIDDEN_SOURCES: ReadonlySet<string> = new Set();

export function createNodeRegistry({ directory, now = () => new Date().toISOString(), logger = console, hiddenSources = () => NO_HIDDEN_SOURCES }: {
  directory: string;
  now?: () => string;
  logger?: Pick<Console, 'warn'>;
  hiddenSources?: () => ReadonlySet<string>;
}) {
  const files = filesOf(directory);

  const serialized = <Result,>(work: () => Promise<Result>) => {
    const locked = async () => {
      await fs.promises.mkdir(directory, { recursive: true, mode: 0o700 });
      return withSourceControlFileLock(files.lockFile, work, { waitMs: 10_000 });
    };
    const run = (queues.get(files.lockFile) ?? Promise.resolve()).then(locked, locked);
    queues.set(files.lockFile, run.catch(() => undefined));
    return run;
  };

  const readState = async () => parseState(parseFiles(parsedOrNull(storeSchema, await readJson(files.nodesFile)), parsedOrNull(credentialsSchema, await readJson(files.credentialsFile)), files), logger);
  const fileVersion = async (file: string) => {
    try {
      const stat = await fs.promises.stat(file, { bigint: true });
      return `${stat.ino}:${stat.ctimeNs}`;
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return '';
      throw error;
    }
  };
  const version = async () => (await Promise.all([fileVersion(files.nodesFile), fileVersion(files.credentialsFile)])).join('/');
  let cached: { version: string; state: RegistryState } | null = null;
  let writingStatusFrom: RegistryState | null = null;
  const snapshot = async () => {
    const current = await version();
    if (writingStatusFrom) return writingStatusFrom;
    if (cached?.version === current) return cached.state;
    return serialized(async () => {
      const locked = await version();
      if (cached?.version !== locked) cached = { version: locked, state: await readState() };
      return cached.state;
    });
  };

  const writeState = async (state: RegistryState, previous: RegistryState) => {
    if (JSON.stringify(state.credentials) !== JSON.stringify(previous.credentials)) await writePrivate(files.credentialsFile, state.credentials);
    const stored: StoredNodes = { version: 1, nodes: state.nodes };
    if (state.importedDesktopHosts.length > 0) stored.importedDesktopHosts = state.importedDesktopHosts;
    await writePrivate(files.nodesFile, stored);
  };

  const mutate = <Result,>(change: (state: RegistryState) => { state: RegistryState; result: Result }, keepPublishedStatus = false) => serialized(async () => {
    const previous = await readState();
    const { state, result } = change(structuredClone(previous));
    for (const node of state.nodes) {
      if (!recordSchema.safeParse(node).success) throw new Error('The machine record is not valid, so it was not saved');
    }
    if (JSON.stringify(state) !== JSON.stringify(previous)) {
      cached = null;
      if (keepPublishedStatus) writingStatusFrom = previous;
      try {
        await writeState(state, previous);
        cached = { version: await version(), state: structuredClone(state) };
      } finally {
        writingStatusFrom = null;
      }
    }
    return result;
  });

  const machines = async () => {
    const hidden = hiddenSources();
    const { nodes } = await snapshot();
    return structuredClone(hidden.size === 0 ? nodes : nodes.filter((node) => !hidden.has(node.source)));
  };

  const list = async () => (await machines()).filter((node) => isHubLinked(node) && node.removal !== 'pending');

  const tokenOf = async (nodeId: string) => (await snapshot()).credentials[nodeId]?.token ?? null;

  const windowSecretsOf = async (nodeId: string) => structuredClone((await snapshot()).credentials[nodeId]?.windows ?? {});

  const add = (enrollment: NodeEnrollment, { recordId }: { recordId?: string } = {}) => {
    if (!z.array(routeSchema).safeParse(enrollment.routes).success) return Promise.reject(new Error('A machine route is not valid, so the machine was not saved'));
    return mutate((state) => {
      const target = recordId ? state.nodes.find((node) => node.id === recordId) : undefined;
      const sameServer = state.nodes.find((node) => node.serverId === enrollment.serverId && node.id !== target?.id);
      const [existing, absorbed] = sameServer && (!target || isHubLinked(sameServer)) ? [sameServer, target] : [target ?? sameServer, target ? sameServer : undefined];
      for (const saved of [existing, absorbed]) {
        if (saved?.fileKey && (saved.serverId !== enrollment.serverId || enrollment.fileKey && !sameMachineFileKey(saved.fileKey, enrollment.fileKey))) {
          throw machineKeyChanged(saved.name);
        }
      }
      const fileKey = enrollment.fileKey ?? existing?.fileKey ?? absorbed?.fileKey;
      const hub = {
        serverId: enrollment.serverId,
        routes: mergeRoutes(enrollment.routes, existing?.routes ?? []),
        clientId: enrollment.clientId,
        source: enrollment.source,
        lastSeenAt: now(),
        last: enrollment.last,
      };
      const record: NodeRecord = {
        ...(existing ?? { id: newNodeId(new Set(state.nodes.map((node) => node.id))), name: enrollment.name.slice(0, 80) || 'Machine', auto: true, satellite: [], addedAt: now() }),
        ...hub,
        ...(fileKey && { fileKey }),
      };
      const windows = joinWindows(existing?.windows, absorbed?.windows);
      if (windows.length > 0) record.windows = windows;
      delete record.hubLink;
      const secrets = { ...(absorbed ? state.credentials[absorbed.id]?.windows : undefined), ...state.credentials[record.id]?.windows };
      const credentials = Object.fromEntries(Object.entries(state.credentials).filter(([id]) => id !== absorbed?.id));
      const entry: NodeCredentials[string] = { token: enrollment.token };
      if (Object.keys(secrets).length > 0) entry.windows = secrets;
      credentials[record.id] = entry;
      const others = state.nodes.filter((node) => node.id !== absorbed?.id);
      const nodes = existing ? others.map((node) => (node.id === record.id ? record : node)) : [...others, record];
      return { state: { ...state, nodes, credentials }, result: { node: record, updated: existing !== undefined && isHubLinked(existing) } };
    });
  };

  const update = (nodeId: string, change: (node: NodeRecord) => NodeRecord, keepPublishedStatus = false) => mutate((state) => {
    const node = state.nodes.find((entry) => entry.id === nodeId);
    if (!node || hiddenSources().has(node.source)) return { state, result: null };
    const next = change(node);
    return { state: { ...state, nodes: state.nodes.map((entry) => (entry.id === nodeId ? next : entry)) }, result: next };
  }, keepPublishedStatus);

  const remove = (nodeId: string) => mutate((state) => {
    if (!state.nodes.some((node) => node.id === nodeId)) return { state, result: false };
    const credentials = Object.fromEntries(Object.entries(state.credentials).filter(([id]) => id !== nodeId));
    return { state: { ...state, nodes: state.nodes.filter((node) => node.id !== nodeId), credentials }, result: true };
  });

  return { list, machines, tokenOf, windowSecretsOf, add, update, remove, mutate };
}

export type NodeRegistry = ReturnType<typeof createNodeRegistry>;
