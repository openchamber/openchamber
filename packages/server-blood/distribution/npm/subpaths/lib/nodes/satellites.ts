import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { satelliteStatusSchema } from '../../satellite-status.js';
import { PROJECT_FILES_SEAL_PURPOSE, SEALED_PROJECT_FILES_ROUTE } from '../node-self/file-seal.js';
import { copiedProjectFilesSchema, MAX_PROJECT_FILE_BYTES, MAX_PROJECT_FILES, MAX_PROJECT_FILES_TOTAL_BYTES,
  relativeProjectPath } from '../node-self/project-files.js';
import { MAX_SATELLITE_PROJECTS } from '../node-self/satellite.js';
import { parseSatelliteUrl, satelliteRemoteOf } from '../node-self/satellite-url.js';
import { MachineFileSealError } from './file-sealing.js';
import type { NodeRecord } from './registry.js';
import type * as API from '../../../contracts/lib/nodes/satellites.js';
export type * from '../../../contracts/lib/nodes/satellites.js';
export { satelliteStatusSchema };

type Binding = API.SatelliteBinding;
type Status = API.SatelliteStatusEntry;
type Deliver = NonNullable<Parameters<typeof API.satelliteViewsOf>[2]>;
type Delivery = NonNullable<ReturnType<Deliver>>;
type Refused = Extract<Delivery, { state: 'refused' }>['refused'];
type Sent = { key: string; directory: string; digest?: string; delivery: Delivery };
type Observation = { force: boolean; reported: Status[] | null };

export const satelliteBindingSchema: typeof API.satelliteBindingSchema = z.object({
  identity: z.string().min(3).max(500), cloneUrl: z.string().min(3).max(2000),
  files: z.array(z.string().min(1).max(1000)).max(MAX_PROJECT_FILES),
  sourceDirectory: z.string().max(4096), sourcePrefix: z.string(), removing: z.literal(true).optional(),
});
export class SatelliteError extends Error {
  constructor(readonly code: string, message: string, readonly statusCode = 400) { super(message); }
}
export const bindingsOf: typeof API.bindingsOf = node => node.satellite.flatMap(row => satelliteBindingSchema.safeParse(row).data ?? []);
export const cloneUrlOf: typeof API.cloneUrlOf = remotes => {
  const remote = satelliteRemoteOf(remotes);
  return remote ? parseSatelliteUrl(remote.fetchUrl, remote.name === 'origin') : null;
};
const viewsOf = binding<(...args: Required<Parameters<typeof API.satelliteViewsOf>>) => API.SatelliteView[]>('spaces.satelliteViews');
export const satelliteViewsOf: typeof API.satelliteViewsOf = (bindings, reported, delivered = () => undefined) =>
  viewsOf(bindings, reported, delivered);
const destination = binding<(file: string, source: string, target: string) => string | null>('spaces.satellitePath');
const answer = z.object({ satellite: z.array(satelliteStatusSchema) });
const keyOf = (item: Binding) => JSON.stringify(item);
const unknownMachine = () => new SatelliteError('node_not_found', 'There is no such machine', 404);

export const createSatelliteBindings: typeof API.createSatelliteBindings = sources => {
  const { logger = console } = sources;
  const sent = new Map<string, Map<string, Sent>>();
  const latest = new Map<string, Binding[]>();
  const pending = new Map<string, Observation>();
  const running = new Map<string, Promise<Status[] | null>>();
  const find = async (id: string) => (await sources.known()).find(node => node.id === id);
  function remember(node: NodeRecord) {
    const bindings = bindingsOf(node);
    latest.set(node.id, bindings);
    return bindings;
  }
  const show = (id: string, bindings: Binding[], reported: Status[] | null | undefined) => satelliteViewsOf(bindings, reported, (item, status) => {
    if (!item.files.length) return undefined;
    if (sources.isFilesBlocked()) {
      return { state: 'refused', refused: item.files.map(path => ({ path, reason: sources.filesBlockedMessage })) };
    }
    const entry = sent.get(id)?.get(item.identity);
    return entry?.directory === status.directory && entry.key === keyOf(item) ? entry.delivery : undefined;
  });
  async function selected(root: string, files: string[]) {
    const paths = new Set(files.map(file => {
      const path = relativeProjectPath(file);
      if (path) return path;
      throw new SatelliteError('invalid_path', `${file} is not a path inside the project`);
    }));
    if (paths.size && sources.isFilesBlocked()) throw new SatelliteError('enterprise_mode', sources.filesBlockedMessage, 403);
    for (const path of paths) {
      if (await sources.isIgnored(root, path)) continue;
      throw new SatelliteError('path_not_ignored', `${path} is tracked by git, so the machine gets it from the repository`);
    }
    return [...paths].sort();
  }
  async function collect(root: string, item: Binding, target: string) {
    const files: { source: string; payload: { path: string; content: string; mode: number } }[] = [];
    const refused: Refused = [];
    let size = 0;
    for (const source of item.files) {
      const refuse = (reason: string) => refused.push({ path: source, reason });
      const path = destination(source, item.sourcePrefix, target);
      if (!path) { refuse('The file does not fit inside the project folder registered on the machine'); continue; }
      if (!await sources.isIgnored(root, source)) { refuse('Git no longer ignores this file in the selected checkout'); continue; }
      const file = await sources.readFile(root, source).catch(() => null);
      const bytes = file?.content.length ?? 0;
      if (!file || bytes > MAX_PROJECT_FILE_BYTES || size + bytes > MAX_PROJECT_FILES_TOTAL_BYTES) {
        refuse('The file is missing, unsafe to read, or above the size limit');
        continue;
      }
      size += bytes;
      files.push({ source, payload: { path, content: file.content.toString('base64'), mode: file.mode & 0o777 } });
    }
    return { files, refused };
  }
  async function deliver(id: string, item: Binding, { directory, state, prefix }: Status) {
    if (item.removing || !item.files.length || !directory || state !== 'ready') return;
    let entries = sent.get(id);
    if (!entries) sent.set(id, entries = new Map());
    const key = keyOf(item);
    const before = entries.get(item.identity);
    const record = (delivery: Delivery, digest?: string) => { entries.set(item.identity, { key, directory, delivery, ...(digest && { digest }) }); };
    const refuse = (refused: Refused) => record({ state: 'refused', refused });
    const refuseAll = (reason: string, code?: 'insecure_route') => refuse(item.files.map(path => ({ path, reason, ...(code && { code }) })));
    if (sources.isFilesBlocked()) return refuseAll(sources.filesBlockedMessage);
    const root = await sources.sourceDirectory(item.sourceDirectory);
    if (!root || cloneUrlOf(await sources.readRemotes(root))?.identity !== item.identity) {
      return refuseAll('The selected checkout no longer has this repository');
    }
    if (await sources.readPrefix(root) !== item.sourcePrefix) {
      return refuseAll('The selected folder moved inside its repository. Bind the project again');
    }
    if (prefix === undefined) return refuseAll('The machine did not report where its project folder is inside the repository');
    const { files, refused } = await collect(root, item, prefix);
    if (refused.length) return refuse(refused);
    const payload = files.map(file => file.payload);
    const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    if (before?.digest === digest && before.key === key && before.directory === directory) return;
    record({ state: 'pending' });
    try {
      if (sources.isFilesBlocked()) return refuseAll(sources.filesBlockedMessage);
      const seal = await sources.prepareMachineFileSeal(id);
      const body = await seal({ directory, files: payload }, PROJECT_FILES_SEAL_PURPOSE);
      const response = await sources.callJson(id, { path: SEALED_PROJECT_FILES_ROUTE, method: 'POST', body, timeoutMs: 60000 });
      const result = copiedProjectFilesSchema.safeParse(response).data ?? { written: [], kept: [] };
      const kept = files.filter(file => result.kept.includes(file.payload.path)).map(file => file.source);
      const lost = files.filter(({ source, payload: { path } }) => !kept.includes(source) && !result.written.includes(path));
      if (lost.length) return refuse(lost.map(file => ({ path: file.source, reason: 'The machine did not confirm writing this file' })));
      record({ state: 'delivered', kept }, digest);
    } catch (error) {
      if (error instanceof MachineFileSealError) return refuseAll(error.message, error.code === 'insecure_route' ? error.code : undefined);
      if (error instanceof SatelliteError && error.statusCode < 500) return refuseAll(error.message);
      throw error;
    }
  }
  async function configure(id: string, bindings: Binding[]) {
    const projects = bindings.filter(item => !item.removing)
      .map(({ identity, cloneUrl, sourcePrefix }) => ({ identity, cloneUrl, prefix: sourcePrefix }));
    const result = answer.safeParse(await sources.callJson(id, {
      path: '/api/openchamber/node/satellite/projects', method: 'PUT', body: { projects }, timeoutMs: 30000,
    }));
    if (!result.success) return null;
    const gone = new Set(bindings.filter(item => item.removing).map(keyOf));
    const saved = gone.size ? await sources.update(id, node => ({ ...node, satellite: bindingsOf(node).filter(item => !gone.has(keyOf(item))) })) : null;
    return { status: result.data.satellite, saved };
  }
  async function sync(id: string, { force, reported }: Observation) {
    const node = await find(id);
    if (!node || sources.isBlocked()) return null;
    const bindings = remember(node);
    let status = reported;
    const changed = bindings.some(item => item.removing || status && !status.some(row => row.identity === item.identity));
    if (changed || force && bindings.length) {
      try {
        const result = await configure(id, bindings);
        if (result) status = result.status;
        if (result?.saved) remember(result.saved);
      } catch (error) {
        logger.warn?.(`[nodes] satellite configuration was not confirmed by machine ${id}: ${error instanceof SatelliteError ? error.code : 'unknown_error'}`);
      }
    }
    if (!status) return status;
    for (const item of bindings) {
      const row = status.find(entry => entry.identity === item.identity);
      if (!row || row.state === 'cloning') sent.get(id)?.delete(item.identity);
      if (row) await deliver(id, item, row).catch(() => logger.warn?.(`[nodes] satellite files were not confirmed by machine ${id}`));
    }
    return status;
  }
  async function drain(id: string) {
    await Promise.resolve();
    let status: Status[] | null = null;
    try {
      for (let next = pending.get(id); next; next = pending.get(id)) {
        pending.delete(id);
        status = await sync(id, next);
      }
      return status;
    } finally { running.delete(id); }
  }
  function reconcile(id: string, force = false, reported = sources.reported(id)) {
    pending.set(id, { reported, force: force || Boolean(pending.get(id)?.force) });
    let run = running.get(id);
    if (!run) running.set(id, run = drain(id));
    return run;
  }
  async function changed(id: string, identity: string, node: NodeRecord | null) {
    if (!node) throw unknownMachine();
    remember(node);
    sent.get(id)?.delete(identity);
    const reported = await reconcile(id, true);
    const current = await find(id);
    if (!current) throw unknownMachine();
    return show(id, remember(current), reported);
  }
  return {
    reconcile,
    async bind(id, { directory, files }) {
      const root = await sources.sourceDirectory(directory);
      if (!root) throw new SatelliteError('invalid_path', 'The source project folder is unavailable');
      const remote = cloneUrlOf(await sources.readRemotes(root));
      if (!remote) throw new SatelliteError('no_origin', 'This project has no supported, credential-free git origin a machine could clone');
      const sourcePrefix = await sources.readPrefix(root);
      if (sourcePrefix === null) throw new SatelliteError('invalid_path', 'Could not locate the project folder inside its repository');
      const item: Binding = { ...remote, sourceDirectory: root, sourcePrefix, files: await selected(root, files) };
      if (!await find(id)) throw unknownMachine();
      if (item.files.length) {
        try { await sources.prepareMachineFileSeal(id); }
        catch (error) {
          throw error instanceof MachineFileSealError ? new SatelliteError(error.code, error.message, error.status) : error;
        }
      }
      return changed(id, item.identity, await sources.update(id, node => {
        const satellite = [...bindingsOf(node).filter(row => row.identity !== item.identity), item];
        if (satellite.filter(row => !row.removing).length <= MAX_SATELLITE_PROJECTS) return { ...node, satellite };
        throw new SatelliteError('too_many_satellites', 'This machine already keeps 50 projects ready');
      }));
    },
    unbind: async (id, identity) => changed(id, identity, await sources.update(id, node => ({
      ...node, satellite: bindingsOf(node).map(item => item.identity === identity ? { ...item, removing: true as const } : item),
    }))),
    async start() { for (const node of await sources.known()) remember(node); },
    forget(id) { for (const map of [pending, sent, latest]) map.delete(id); },
    views: (node, reported) => show(node.id, bindingsOf(node), reported),
    stateOf(id, identity) {
      const reported = sources.reported(id);
      const item = latest.get(id)?.find(row => row.identity === identity);
      if (item) return show(id, [item], reported)[0]?.state ?? null;
      return reported?.find(row => row.identity === identity)?.state ?? null;
    },
  };
};
