import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

export const NODE_ID = /^[0-9a-f]{12}$/;

const directRouteSchema = z.object({ kind: z.literal('direct'), url: z.string().url() });
const sshRouteSchema = z.object({ kind: z.literal('ssh'), destination: z.string().min(1).max(300), port: z.number().int().min(1).max(65_535), command: z.string().min(1).max(300).optional() });
const relayKeySchema = z.object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string().min(1), y: z.string().min(1) });
const relayUrlSchema = z.string().url()
  .refine((value) => /^wss?:\/\//i.test(value), 'A relay address starts with ws:// or wss://')
  .refine((value) => !value.includes('#'), 'A relay address has no fragment');
const relayRouteSchema = z.object({ kind: z.literal('relay'), relayUrl: relayUrlSchema, serverId: z.string().min(1).max(200), hostEncPubJwk: relayKeySchema });
const routeSchema = z.discriminatedUnion('kind', [directRouteSchema, sshRouteSchema, relayRouteSchema]);

const recordFields = {
  id: z.string().regex(NODE_ID),
  name: z.string().min(1).max(80),
  serverId: z.string().min(1),
  source: z.string().min(1),
  routes: z.array(routeSchema),
  clientId: z.string(),
  auto: z.boolean(),
  satellite: z.array(z.unknown()),
  addedAt: z.string(),
  lastSeenAt: z.string().nullable(),
  last: z.object({ version: z.string(), platform: z.string(), capabilities: z.array(z.string()) }).nullable(),
};
const recordSchema = z.object(recordFields);
const storedRecordSchema = z.object({ ...recordFields, routes: z.array(z.unknown()) });

const storeSchema = z.object({ version: z.literal(1), nodes: z.array(z.unknown()) });
const credentialsSchema = z.record(z.string(), z.object({ token: z.string().startsWith('oc_client_') }));

export type NodeRoute = z.infer<typeof routeSchema>;
export type DirectRoute = z.infer<typeof directRouteSchema>;
export type SshRoute = z.infer<typeof sshRouteSchema>;
export type RelayRoute = z.infer<typeof relayRouteSchema>;

export const parseRelayRoute = <Candidate,>(candidate: Candidate): RelayRoute | null => {
  const parsed = relayRouteSchema.safeParse({ ...candidate, kind: 'relay' });
  return parsed.success ? parsed.data : null;
};
export type NodeRecord = z.infer<typeof recordSchema>;

export interface NodeEnrollment {
  name: string;
  serverId: string;
  source: string;
  routes: NodeRoute[];
  clientId: string;
  token: string;
  last: NodeRecord['last'];
}

const sameRoute = (a: NodeRoute, b: NodeRoute) => JSON.stringify(a) === JSON.stringify(b);

const replacedBy = (fresh: NodeRoute[]) => (route: NodeRoute) => fresh.some((entry) => sameRoute(entry, route) || (entry.kind === 'relay' && route.kind === 'relay'));

export const mergeRoutes = (fresh: NodeRoute[], existing: NodeRoute[]) => {
  const merged = [...fresh, ...existing.filter((route) => !replacedBy(fresh)(route))];
  return [...merged.filter((route) => route.kind !== 'relay'), ...merged.filter((route) => route.kind === 'relay')];
};

type StoredFile = { version: 1; nodes: NodeRecord[] } | { version: 1; claims: Record<string, string> } | { version: 1; delegations: object[] } | Record<string, { token: string }>;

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

const NO_HIDDEN_SOURCES: ReadonlySet<string> = new Set();

export function createNodeRegistry({ directory, now = () => new Date().toISOString(), logger = console, hiddenSources = () => NO_HIDDEN_SOURCES }: {
  directory: string;
  now?: () => string;
  hiddenSources?: () => ReadonlySet<string>;
  logger?: Pick<Console, 'warn'>;
}) {
  const nodesFile = path.join(directory, 'nodes.json');
  const credentialsFile = path.join(directory, 'credentials.json');
  let queue: Promise<unknown> = Promise.resolve();

  const serialized = <Result,>(work: () => Promise<Result>) => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  };

  const readNodes = async (): Promise<NodeRecord[]> => {
    const raw = await readJson(nodesFile);
    if (raw === null) return [];
    const store = storeSchema.safeParse(raw);
    if (!store.success) throw new Error(`${nodesFile} is not a machines registry`);
    return store.data.nodes.flatMap((entry) => {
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
      return [{ ...parsed.data, routes }];
    });
  };

  const readCredentials = async () => {
    const raw = await readJson(credentialsFile);
    if (raw === null) return {};
    const parsed = credentialsSchema.safeParse(raw);
    if (!parsed.success) throw new Error(`${credentialsFile} could not be read`);
    return parsed.data;
  };

  const writeNodes = (nodes: NodeRecord[]) => writePrivate(nodesFile, { version: 1, nodes });

  const list = () => serialized(async () => {
    const hidden = hiddenSources();
    const nodes = await readNodes();
    return hidden.size === 0 ? nodes : nodes.filter((node) => !hidden.has(node.source));
  });

  const tokenOf = async (nodeId: string) => (await serialized(readCredentials))[nodeId]?.token ?? null;

  const newId = (taken: Set<string>) => {
    for (;;) {
      const id = crypto.randomBytes(6).toString('hex');
      if (!taken.has(id)) return id;
    }
  };

  const add = (enrollment: NodeEnrollment) => serialized(async () => {
    if (!z.array(routeSchema).safeParse(enrollment.routes).success) throw new Error('A machine route is not valid, so the machine was not saved');
    const nodes = await readNodes();
    const credentials = await readCredentials();
    const existing = nodes.find((node) => node.serverId === enrollment.serverId);
    const record: NodeRecord = existing
      ? {
        ...existing,
        routes: mergeRoutes(enrollment.routes, existing.routes),
        clientId: enrollment.clientId,
        source: enrollment.source,
        lastSeenAt: now(),
        last: enrollment.last,
      }
      : {
        id: newId(new Set(nodes.map((node) => node.id))),
        name: enrollment.name.slice(0, 80) || 'Machine',
        serverId: enrollment.serverId,
        source: enrollment.source,
        routes: mergeRoutes(enrollment.routes, []),
        clientId: enrollment.clientId,
        auto: true,
        satellite: [],
        addedAt: now(),
        lastSeenAt: now(),
        last: enrollment.last,
      };
    await writePrivate(credentialsFile, { ...credentials, [record.id]: { token: enrollment.token } });
    await writeNodes(existing ? nodes.map((node) => (node.id === record.id ? record : node)) : [...nodes, record]);
    return { node: record, updated: existing !== undefined };
  });

  const update = (nodeId: string, change: (node: NodeRecord) => NodeRecord) => serialized(async () => {
    const nodes = await readNodes();
    const node = nodes.find((entry) => entry.id === nodeId);
    if (!node || hiddenSources().has(node.source)) return null;
    const next = change(node);
    if (!recordSchema.safeParse(next).success) throw new Error('The machine record is not valid, so it was not saved');
    await writeNodes(nodes.map((entry) => (entry.id === nodeId ? next : entry)));
    return next;
  });

  const remove = (nodeId: string) => serialized(async () => {
    const nodes = await readNodes();
    if (!nodes.some((node) => node.id === nodeId)) return false;
    const credentials = Object.fromEntries(Object.entries(await readCredentials()).filter(([id]) => id !== nodeId));
    await writeNodes(nodes.filter((node) => node.id !== nodeId));
    await writePrivate(credentialsFile, credentials);
    return true;
  });

  return { list, tokenOf, add, update, remove };
}

export type NodeRegistry = ReturnType<typeof createNodeRegistry>;
