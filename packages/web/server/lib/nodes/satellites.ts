import crypto from 'node:crypto';

import { z } from 'zod';

import { PROJECT_FILES_SEAL_PURPOSE, SEALED_PROJECT_FILES_ROUTE } from '../node-self/file-seal.js';
import { copiedProjectFilesSchema, MAX_PROJECT_FILES, MAX_PROJECT_FILE_BYTES, MAX_PROJECT_FILES_TOTAL_BYTES, relativeProjectPath } from '../node-self/project-files.js';
import { MAX_SATELLITE_PROJECTS, SATELLITE_STATES } from '../node-self/satellite.js';
import { parseSatelliteUrl, satelliteRemoteOf } from '../node-self/satellite-url.js';
import type { RepositoryRemote } from '../projects/repository-identity.js';
import type { JsonValue } from '../event-stream/contracts.js';
import type { NodeRecord } from './registry.js';
import { MachineFileSealError, type PrepareMachineFileSeal } from './file-sealing.js';

const CALL_TIMEOUT_MS = 30_000;
const FILES_TIMEOUT_MS = 60_000;

export const satelliteBindingSchema = z.object({
  identity: z.string().min(3).max(500),
  cloneUrl: z.string().min(3).max(2_000),
  files: z.array(z.string().min(1).max(1_000)).max(MAX_PROJECT_FILES),
  sourceDirectory: z.string().max(4_096),
  sourcePrefix: z.string(),
  removing: z.literal(true).optional(),
});
export type SatelliteBinding = z.infer<typeof satelliteBindingSchema>;

export const satelliteStatusSchema = z.object({
  identity: z.string(),
  directory: z.string().nullable(),
  state: z.enum(SATELLITE_STATES),
  fetchedAt: z.string().nullable(),
  error: z.string().nullable().optional().catch(null),
  prefix: z.string().optional(),
});
export type SatelliteStatusEntry = z.infer<typeof satelliteStatusSchema>;

type RefusedFile = { path: string; reason: string; code?: 'insecure_route' };
type FileDelivery =
  | { state: 'pending'; refused?: never; kept?: never }
  | { state: 'delivered'; refused?: never; kept: string[] }
  | { state: 'refused'; refused: RefusedFile[]; kept?: never };
export type SatelliteView = Pick<SatelliteBinding, 'identity' | 'files'> & {
  state: SatelliteStatusEntry['state'] | 'unknown' | 'sending_files' | 'files_refused' | 'removing';
  directory: string | null;
  fetchedAt: string | null;
  error: string | null;
  refusedFiles: RefusedFile[];
  keptFiles: string[];
};

export class SatelliteError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export const bindingsOf = (node: Pick<NodeRecord, 'satellite'>): SatelliteBinding[] => node.satellite.flatMap((entry) => {
  const parsed = satelliteBindingSchema.safeParse(entry);
  return parsed.success ? [parsed.data] : [];
});

export const cloneUrlOf = (remotes: readonly RepositoryRemote[]) => {
  const remote = satelliteRemoteOf(remotes);
  return remote ? parseSatelliteUrl(remote.fetchUrl, remote.name === 'origin') : null;
};

export const satelliteViewsOf = (bindings: readonly SatelliteBinding[], reported: readonly SatelliteStatusEntry[] | null | undefined, delivered: (binding: SatelliteBinding, status: SatelliteStatusEntry) => FileDelivery | undefined = () => undefined): SatelliteView[] => bindings.map((binding) => {
  const status = reported?.find((entry) => entry.identity === binding.identity);
  const delivery = status && delivered(binding, status);
  let state: SatelliteView['state'] = status?.state ?? 'unknown';
  if (state === 'ready' && binding.files.length > 0 && delivery?.state !== 'delivered') state = delivery?.state === 'refused' ? 'files_refused' : 'sending_files';
  if (binding.removing) state = 'removing';
  return { identity: binding.identity, files: binding.files, state, directory: status?.directory ?? null, fetchedAt: status?.fetchedAt ?? null, error: status?.error ?? null, refusedFiles: delivery?.refused ?? [], keptFiles: delivery?.kept ?? [] };
});

export interface SatelliteSources {
  known: () => Promise<NodeRecord[]>;
  update: (nodeId: string, change: (node: NodeRecord) => NodeRecord) => Promise<NodeRecord | null>;
  reported: (nodeId: string) => SatelliteStatusEntry[] | null;
  prepareMachineFileSeal: PrepareMachineFileSeal;
  callJson: (nodeId: string, request: { method: string; path: string; body?: object; timeoutMs: number }) => Promise<JsonValue | null>;
  readRemotes: (directory: string) => Promise<RepositoryRemote[]>;
  readPrefix: (directory: string) => Promise<string | null>;
  sourceDirectory: (directory: string) => Promise<string | null>;
  isIgnored: (root: string, relative: string) => Promise<boolean>;
  readFile: (root: string, relative: string) => Promise<{ content: Buffer; mode: number } | null>;
  isFilesBlocked: () => boolean;
  isBlocked: () => boolean;
  filesBlockedMessage: string;
  logger?: Pick<Console, 'warn'>;
}

const answerSchema = z.object({ satellite: z.array(satelliteStatusSchema) });
const bindingKey = (binding: SatelliteBinding) => JSON.stringify(binding);

const pathAtDestination = (relative: string, sourcePrefix: string, destinationPrefix: string) => {
  const fromRoot = sourcePrefix ? `${sourcePrefix}/${relative}` : relative;
  if (!destinationPrefix) return fromRoot;
  return fromRoot.startsWith(`${destinationPrefix}/`) ? fromRoot.slice(destinationPrefix.length + 1) : null;
};

export function createSatelliteBindings(sources: SatelliteSources) {
  const logger = sources.logger ?? console;
  const delivered = new Map<string, Map<string, { key: string; directory: string; digest?: string; delivery: FileDelivery }>>();
  const reportedBindings = new Map<string, SatelliteBinding[]>();
  const syncing = new Map<string, Promise<SatelliteStatusEntry[] | null>>();
  const observations = new Map<string, { force: boolean; reported: SatelliteStatusEntry[] | null }>();

  const nodeOf = async (nodeId: string) => (await sources.known()).find((node) => node.id === nodeId) ?? null;
  const nodeBindings = (node: NodeRecord) => {
    const bindings = bindingsOf(node);
    reportedBindings.set(node.id, bindings);
    return bindings;
  };

  const views = (nodeId: string, bindings: SatelliteBinding[], reported: readonly SatelliteStatusEntry[] | null | undefined) => satelliteViewsOf(bindings, reported, (binding, status) => {
    if (binding.files.length === 0) return undefined;
    if (sources.isFilesBlocked()) return { state: 'refused', refused: binding.files.map((path) => ({ path, reason: sources.filesBlockedMessage })) };
    const previous = delivered.get(nodeId)?.get(binding.identity);
    return previous?.key === bindingKey(binding) && previous.directory === status.directory ? previous.delivery : undefined;
  });

  const checkFiles = async (root: string, files: readonly string[]) => {
    const checked = files.map((file) => {
      const relative = relativeProjectPath(file);
      if (!relative) throw new SatelliteError('invalid_path', `${file} is not a path inside the project`);
      return relative;
    });
    if (checked.length > 0 && sources.isFilesBlocked()) throw new SatelliteError('enterprise_mode', sources.filesBlockedMessage, 403);
    for (const relative of checked) {
      if (!await sources.isIgnored(root, relative)) throw new SatelliteError('path_not_ignored', `${relative} is tracked by git, so the machine gets it from the repository`);
    }
    return [...new Set(checked)].sort();
  };

  const sendFiles = async (nodeId: string, binding: SatelliteBinding, status: SatelliteStatusEntry) => {
    const { directory } = status;
    if (binding.removing || binding.files.length === 0 || !directory || status.state !== 'ready') return;
    const byProject = delivered.get(nodeId) ?? new Map();
    delivered.set(nodeId, byProject);
    const key = bindingKey(binding);
    const previous = byProject.get(binding.identity);
    const refuse = (refused: RefusedFile[]) => byProject.set(binding.identity, { key, directory, delivery: { state: 'refused', refused } });
    const refuseAll = (reason: string, code?: RefusedFile['code']) => refuse(binding.files.map((path) => ({ path, reason, ...(code && { code }) })));
    if (sources.isFilesBlocked()) return refuseAll(sources.filesBlockedMessage);
    const root = await sources.sourceDirectory(binding.sourceDirectory);
    if (!root || cloneUrlOf(await sources.readRemotes(root))?.identity !== binding.identity) return refuseAll('The selected checkout no longer has this repository');
    const sourcePrefix = await sources.readPrefix(root);
    if (sourcePrefix !== binding.sourcePrefix) return refuseAll('The selected folder moved inside its repository. Bind the project again');
    if (status.prefix === undefined) return refuseAll('The machine did not report where its project folder is inside the repository');
    const files = [];
    const refused = [];
    let total = 0;
    for (const relative of binding.files) {
      const destination = pathAtDestination(relative, sourcePrefix, status.prefix);
      if (!destination) {
        refused.push({ path: relative, reason: 'The file does not fit inside the project folder registered on the machine' });
        continue;
      }
      if (!await sources.isIgnored(root, relative)) {
        refused.push({ path: relative, reason: 'Git no longer ignores this file in the selected checkout' });
        continue;
      }
      const file = await sources.readFile(root, relative).catch(() => null);
      if (!file || file.content.length > MAX_PROJECT_FILE_BYTES || total + file.content.length > MAX_PROJECT_FILES_TOTAL_BYTES) {
        refused.push({ path: relative, reason: 'The file is missing, unsafe to read, or above the size limit' });
        continue;
      }
      total += file.content.length;
      files.push({ relative, payload: { path: destination, content: file.content.toString('base64'), mode: file.mode & 0o777 } });
    }
    if (refused.length) return refuse(refused);
    const payload = files.map((file) => file.payload);
    const digest = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    if (previous?.key === key && previous.directory === directory && previous.digest === digest) return;
    byProject.set(binding.identity, { key, directory, delivery: { state: 'pending' } });
    try {
      if (sources.isFilesBlocked()) return refuseAll(sources.filesBlockedMessage);
      const seal = await sources.prepareMachineFileSeal(nodeId);
      const body = await seal({ directory, files: payload }, PROJECT_FILES_SEAL_PURPOSE);
      const answer = copiedProjectFilesSchema.safeParse(await sources.callJson(nodeId, { method: 'POST', path: SEALED_PROJECT_FILES_ROUTE, body, timeoutMs: FILES_TIMEOUT_MS }));
      const written = new Set(answer.data?.written);
      const kept = new Set(answer.data?.kept);
      const missing = files.filter((file) => !written.has(file.payload.path) && !kept.has(file.payload.path));
      if (missing.length > 0) {
        return refuse(missing.map((file) => ({ path: file.relative, reason: 'The machine did not confirm writing this file' })));
      }
      byProject.set(binding.identity, { key, directory, digest, delivery: { state: 'delivered', kept: files.filter((file) => kept.has(file.payload.path)).map((file) => file.relative) } });
    } catch (error) {
      if (error instanceof MachineFileSealError) return refuseAll(error.message, error.code === 'insecure_route' ? error.code : undefined);
      if (error instanceof SatelliteError && error.statusCode < 500) return refuseAll(error.message);
      throw error;
    }
  };

  const reconcileOnce = async (nodeId: string, { force, reported }: { force: boolean; reported: SatelliteStatusEntry[] | null }) => {
    const node = await nodeOf(nodeId);
    if (!node || sources.isBlocked()) return null;
    const bindings = nodeBindings(node);
    let status = reported;
    if (force && bindings.length > 0 || bindings.some((binding) => binding.removing || status && !status.some((item) => item.identity === binding.identity))) {
      try {
        const projects = bindings.filter((binding) => !binding.removing).map(({ identity, cloneUrl, sourcePrefix }) => ({ identity, cloneUrl, prefix: sourcePrefix }));
        const answer = answerSchema.safeParse(await sources.callJson(nodeId, { method: 'PUT', path: '/api/openchamber/node/satellite/projects', body: { projects }, timeoutMs: CALL_TIMEOUT_MS }));
        if (answer.success) {
          status = answer.data.satellite;
          const removed = new Set(bindings.filter((binding) => binding.removing).map(bindingKey));
          if (removed.size) {
            const updated = await sources.update(nodeId, (latest) => ({ ...latest, satellite: bindingsOf(latest).filter((binding) => !removed.has(bindingKey(binding))) }));
            if (updated) nodeBindings(updated);
          }
        }
      } catch (error) {
        logger.warn?.(`[nodes] satellite configuration was not confirmed by machine ${nodeId}: ${error instanceof SatelliteError ? error.code : 'unknown_error'}`);
      }
    }
    if (status) for (const binding of bindings) {
      const item = status.find((entry) => entry.identity === binding.identity);
      if (!item || item.state === 'cloning') delivered.get(nodeId)?.delete(binding.identity);
      if (item) await sendFiles(nodeId, binding, item).catch(() => logger.warn?.(`[nodes] satellite files were not confirmed by machine ${nodeId}`));
    }
    return status;
  };

  const reconcile = (nodeId: string, force = false, reported = sources.reported(nodeId)) => {
    observations.set(nodeId, { force: force || observations.get(nodeId)?.force === true, reported });
    const pending = syncing.get(nodeId);
    if (pending) return pending;
    const run = Promise.resolve().then(async () => {
      try {
        let status: SatelliteStatusEntry[] | null = null;
        for (let next = observations.get(nodeId); next; next = observations.get(nodeId)) {
          observations.delete(nodeId);
          status = await reconcileOnce(nodeId, next);
        }
        return status;
      } finally {
        syncing.delete(nodeId);
      }
    });
    syncing.set(nodeId, run);
    return run;
  };

  const push = async (nodeId: string) => {
    const reported = await reconcile(nodeId, true);
    const node = await nodeOf(nodeId);
    if (!node) throw new SatelliteError('node_not_found', 'There is no such machine', 404);
    return views(nodeId, nodeBindings(node), reported);
  };

  const bind = async (nodeId: string, { directory, files }: { directory: string; files: string[] }) => {
    const sourceDirectory = await sources.sourceDirectory(directory);
    if (!sourceDirectory) throw new SatelliteError('invalid_path', 'The source project folder is unavailable');
    const remote = cloneUrlOf(await sources.readRemotes(sourceDirectory));
    if (!remote) throw new SatelliteError('no_origin', 'This project has no supported, credential-free git origin a machine could clone');
    const sourcePrefix = await sources.readPrefix(sourceDirectory);
    if (sourcePrefix === null) throw new SatelliteError('invalid_path', 'Could not locate the project folder inside its repository');
    const { identity } = remote;
    const binding: SatelliteBinding = { ...remote, sourceDirectory, sourcePrefix, files: await checkFiles(sourceDirectory, files) };
    const node = await nodeOf(nodeId);
    if (!node) throw new SatelliteError('node_not_found', 'There is no such machine', 404);
    if (binding.files.length) {
      await sources.prepareMachineFileSeal(nodeId).catch((error) => {
        if (error instanceof MachineFileSealError) throw new SatelliteError(error.code, error.message, error.status);
        throw error;
      });
    }
    const updated = await sources.update(nodeId, (node) => {
      const satellite = [...bindingsOf(node).filter((entry) => entry.identity !== identity), binding];
      if (satellite.filter((binding) => !binding.removing).length > MAX_SATELLITE_PROJECTS) throw new SatelliteError('too_many_satellites', 'This machine already keeps 50 projects ready');
      return { ...node, satellite };
    });
    if (!updated) throw new SatelliteError('node_not_found', 'There is no such machine', 404);
    nodeBindings(updated);
    delivered.get(nodeId)?.delete(identity);
    return push(nodeId);
  };

  const unbind = async (nodeId: string, identity: string) => {
    const updated = await sources.update(nodeId, (node) => ({ ...node, satellite: bindingsOf(node).map((entry) => entry.identity === identity ? { ...entry, removing: true } : entry) }));
    if (!updated) throw new SatelliteError('node_not_found', 'There is no such machine', 404);
    nodeBindings(updated);
    delivered.get(nodeId)?.delete(identity);
    return push(nodeId);
  };

  return {
    bind,
    unbind,
    reconcile,
    start: async () => { for (const node of await sources.known()) nodeBindings(node); },
    forget: (nodeId: string) => {
      observations.delete(nodeId);
      delivered.delete(nodeId);
      reportedBindings.delete(nodeId);
    },
    views: (node: NodeRecord, reported: SatelliteStatusEntry[] | null | undefined) => views(node.id, bindingsOf(node), reported),
    stateOf: (nodeId: string, identity: string) => {
      const status = sources.reported(nodeId);
      const binding = reportedBindings.get(nodeId)?.find((entry) => entry.identity === identity);
      return binding ? views(nodeId, [binding], status)[0]?.state ?? null : status?.find((entry) => entry.identity === identity)?.state ?? null;
    },
  };
}

export type SatelliteBindings = ReturnType<typeof createSatelliteBindings>;
