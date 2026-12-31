import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { access, mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  GUEST_REQUEST_RESPONSE_MAX, GUEST_REQUEST_TIMEOUT_MS, OPENCHAMBER_HOST_CALLBACK_URL,
  OPENCHAMBER_LOCALE_ENV, OPENCHAMBER_LOCALE_HEADER, OPENCHAMBER_SERVICE_DATA_DIR,
  isGuestRequestPath, isOpenChamberLocale, serviceProvides, type ServiceContribution,
} from '@openchamber/sdk';
import { binding } from '../../native.js';
import { waitForOrphanSweep } from '../opencode/managed-process-registry.js';
import { PROCESS_TITLES, processTitleArgs, titledExecutable } from '../process-title.js';
import { isGuestPackageUnloaded } from './catalog.js';
import { hostCallbackUrl } from './host-callback.js';
import { hasErrorMessage, isString } from './input-guards.js';
import { readExtensionStore, updateExtensionStore, type ExtensionStore } from './persist.js';
import { readBoundedResponseBytes } from './response-body.js';
import { SERVICE_TOKEN_ENV, reapOrphanedGuestServices, recordGuestService, releaseGuestService } from './service-registry.js';
import { resolveServiceSocketEnv } from './sockets.js';
import { guestDataDir } from './storage.js';
import type * as API from '../../../contracts/lib/guests/service.js';
import type { GuestServiceRequest } from '../../../contracts/lib/guests/service.js';
export type { GuestServiceRequest };

export const SERVICE_READY_TIMEOUT_MS = 15_000;
export class GuestServiceError extends Error {
  constructor(message: string, public code: API.GuestServiceError['code']) {
    super(message);
    this.name = 'GuestServiceError';
  }
}
type HostOptions = NonNullable<Parameters<typeof API.beginGuestServiceHost>[0]>;
type Host = {
  stop: AbortController;
  registry: string | null;
  sweep: Promise<void>;
  settings: NonNullable<HostOptions['readSettings']>;
};
type Runtime = {
  child: ChildProcess;
  port: number;
  token: string;
  status: ReturnType<typeof API.getServiceStatus>;
  released: Promise<void>;
};
type Start = {
  host: Host;
  epoch: number;
  id: string;
  root: string;
  service: ServiceContribution;
  overrides: Record<string, string>;
  data: string;
};
const allowed = binding<(granted: string[] | undefined, portable: { pinPending?: boolean } | undefined,
  saved: string[] | undefined) => boolean>('spaces.serviceAllowed');
const environment = binding<(source: NodeJS.ProcessEnv) => NodeJS.ProcessEnv>('spaces.serviceEnv');
const setting = binding<(store: ExtensionStore, id: string, change: boolean | string, sockets?: Record<string, string>,
  path?: string) => ExtensionStore>('spaces.serviceSetting');
const live = new Map<string, Runtime>();
const starting = new Map<string, Promise<Runtime>>();
const stopping = new Map<string, Promise<void>>();
const epochs = new Map<string, number>();
const epochOf = (id: string) => epochs.get(id) ?? 0;
const failures = new Map<string, { at: number; output: string }>();
const listeners = new Set<(id: string) => void>();
const holds = new Map<string, number>();
const idle = new Map<string, { timer: NodeJS.Timeout; wait: number; requests: number }>();
let host: Host = { stop: new AbortController(), registry: null, sweep: Promise.resolve(), settings: async () => ({}) };
let provider: Parameters<typeof API.configureGuestOpenCodeProvider>[0] | null = null;
export const configureGuestOpenCodeProvider: typeof API.configureGuestOpenCodeProvider = next => {
  if (provider) throw new Error('Stop the previous OpenCode provider before replacing it.');
  provider = next;
};
export const beginGuestServiceHost: typeof API.beginGuestServiceHost = ({
  registryDir = null, readSettings = async () => ({}), orphanSignal,
} = {}) => {
  if (live.size || starting.size || stopping.size) throw new Error('Guest services must finish stopping before a new host starts.');
  host.stop.abort();
  const stop = new AbortController();
  const sweep = registryDir ? waitForOrphanSweep(stop.signal, async () => {
    const startup = await orphanSignal;
    const signal = startup ? AbortSignal.any([startup, stop.signal]) : stop.signal;
    if (!signal.aborted) await reapOrphanedGuestServices(registryDir, { signal, log: message => console.log(message) });
  }, () => undefined) : Promise.resolve();
  host = { stop, registry: registryDir, settings: readSettings, sweep };
};
export const beginGuestServiceHostWithDeferredSweep: typeof API.beginGuestServiceHostWithDeferredSweep = options => {
  const { promise, resolve: resume } = Promise.withResolvers<AbortSignal>();
  beginGuestServiceHost({ ...options, orphanSignal: promise });
  return resume;
};
export async function readGuestServiceLocale(requested?: string) {
  if (isOpenChamberLocale(requested)) return requested;
  const configured = await host.settings().catch(() => undefined);
  return isOpenChamberLocale(configured?.locale) ? configured.locale : 'en';
}
export function beginGuestServiceShutdown() {
  host.stop.abort();
  provider?.revokeAll();
}
function active(current: Host) {
  if (current.stop.signal.aborted) throw new GuestServiceError('The host is shutting down.', 'NO_SERVICE');
}
export const getServiceFailure = (id: string) => failures.get(id) ?? null;
export const forgetServiceFailure = (id: string) => { failures.delete(id); };
export const getServiceStatus = (id: string) => live.get(id)?.status ?? 'stopped';
export const readServicePid = (id: string) => live.get(id)?.child.pid ?? null;
export function guestIdOfServiceToken(token: string) {
  for (const [id, runtime] of live) {
    if ((runtime.status === 'ready' || runtime.status === 'starting') && runtime.token === token) return id;
  }
  return null;
}
export const onGuestServiceEnded: typeof API.onGuestServiceEnded = listener => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
function ended(id: string) {
  for (const listener of listeners) {
    try { listener(id); }
    catch (error) { console.warn('[guest-service] a service-ended listener failed:', hasErrorMessage(error) ? error.message ?? error : error); }
  }
}
function arm(id: string, wait: number) {
  const previous = idle.get(id);
  clearTimeout(previous?.timer);
  const timer = setTimeout(() => {
    const current = idle.get(id);
    if (!current || current.requests || holds.has(id)) return;
    idle.delete(id);
    void discard(id);
  }, wait);
  timer.unref();
  idle.set(id, { timer, wait, requests: previous?.requests ?? 0 });
}
export function holdGuestService(id: string) {
  holds.set(id, (holds.get(id) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const count = (holds.get(id) ?? 1) - 1;
    if (count) { holds.set(id, count); return; }
    holds.delete(id);
    const item = idle.get(id);
    if (item && live.has(id)) arm(id, item.wait);
  };
}
const exited = (child: ChildProcess) => child.exitCode !== null || !!child.signalCode;
async function discard(id: string) {
  const pending = stopping.get(id);
  if (pending) return pending;
  const runtime = live.get(id);
  if (!runtime) return;
  provider?.revokeGuest(id);
  live.delete(id);
  runtime.status = 'stopped';
  ended(id);
  const { child } = runtime;
  if (exited(child)) return runtime.released;
  const done = new Promise<void>(finish => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(); }, 5000);
    child.once('exit', () => { clearTimeout(timer); finish(); });
    child.kill('SIGTERM');
  });
  stopping.set(id, done);
  try {
    await done;
    if (exited(child)) await runtime.released;
  } finally { stopping.delete(id); }
}
export async function stopGuestService(id: string) {
  epochs.set(id, epochOf(id) + 1);
  provider?.revokeGuest(id);
  clearTimeout(idle.get(id)?.timer);
  idle.delete(id);
  await discard(id);
}
export async function stopAllGuestServices() {
  const ids = new Set([...live.keys(), ...starting.keys(), ...stopping.keys()]);
  await Promise.allSettled([...starting.values(), ...Array.from(ids, stopGuestService)]);
  const previous = provider;
  provider = null;
  await previous?.stop();
}
export const setGuestEnabled: typeof API.setGuestEnabled = async (id, file, enabled) => {
  await updateExtensionStore(file, store => setting({ ...store, disabledGuests: { ...store.disabledGuests },
    pendingSyncRemovals: { ...store.pendingSyncRemovals } }, id, enabled), 'user');
  if (!enabled) await stopGuestService(id);
};
export const setServiceSocketOverride: typeof API.setServiceSocketOverride = async (id, socket, file, path) => {
  await updateExtensionStore(file, store => setting({ ...store, serviceSocketOverrides: { ...store.serviceSocketOverrides } },
    id, socket, { ...store.serviceSocketOverrides?.[id] }, path?.trim() ?? ''));
  await stopGuestService(id);
};
function reservePort() {
  return new Promise<number>((accept, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(error => {
        if (!address || isString(address)) reject(new Error('Could not reserve a loopback port'));
        else if (error) reject(error);
        else accept(address.port);
      });
    });
  });
}
async function health(runtime: Runtime, cancelled: () => boolean) {
  const deadline = Date.now() + SERVICE_READY_TIMEOUT_MS;
  while (Date.now() < deadline && !cancelled() && !exited(runtime.child)) {
    const response = await fetch(`http://127.0.0.1:${runtime.port}/health`, {
      headers: { Accept: 'application/json', authorization: `Bearer ${runtime.token}` },
      signal: AbortSignal.timeout(1500),
    }).catch(() => undefined);
    if (response?.status === 200) return true;
    await delay(200);
  }
  return false;
}
async function track(dir: string | null, child: ChildProcess, guestId: string, token: string, entry: string) {
  if (!dir || child.pid === undefined || !Number.isInteger(child.pid)) return;
  const file = recordGuestService(dir, { guestId, token, entry, child, pid: child.pid, execPath: child.spawnfile });
  const [path] = await Promise.all([file, new Promise<void>(done => child.once('exit', () => done()))]);
  if (path) await releaseGuestService(path);
}
function capture(child: ChildProcess) {
  let out = '';
  let err = '';
  child.stdout?.on('data', (chunk: Buffer | string) => { out = (out + chunk).slice(-2000); });
  child.stderr?.on('data', (chunk: Buffer | string) => { err = (err + chunk).slice(-2000); });
  return () => [err.trim(), out.trim()].filter(Boolean).join('\n');
}
async function launch({ id, root, service, data, overrides, host: current, epoch }: Start): Promise<Runtime> {
  active(current);
  await current.sweep;
  active(current);
  const pending = stopping.get(id);
  if (pending) await pending;
  active(current);
  if (live.has(id)) await discard(id);
  const cancelled = () => current.stop.signal.aborted || epochOf(id) !== epoch;
  const stopped = () => new GuestServiceError('The service was stopped before it became ready.', 'NO_SERVICE');
  const entry = resolve(root, service.entry);
  if (!entry.startsWith(resolve(root) + sep)) throw new GuestServiceError('Service entry must stay inside the package.', 'NO_SERVICE');
  try { await access(entry); }
  catch { throw new GuestServiceError('Service entry is missing.', 'NO_SERVICE'); }
  if (cancelled()) throw stopped();
  const port = await reservePort();
  if (cancelled()) throw stopped();
  const token = randomBytes(24).toString('hex');
  const bindings = service.permissions?.sockets;
  const sockets = bindings?.length ? await resolveServiceSocketEnv(bindings, overrides) : {};
  try { await mkdir(data, { recursive: true, mode: 0o700 }); }
  catch { throw new GuestServiceError("The service's data folder could not be created.", 'SERVICE_FAILED'); }
  if (cancelled()) throw stopped();
  const env = environment(process.env);
  env.OPENCHAMBER_SERVICE_PORT = String(port);
  env[SERVICE_TOKEN_ENV] = token;
  env[OPENCHAMBER_SERVICE_DATA_DIR] = data;
  env[OPENCHAMBER_LOCALE_ENV] = await readGuestServiceLocale();
  env.ELECTRON_RUN_AS_NODE = '1';
  if (Object.keys(sockets).length) env.OPENCHAMBER_SERVICE_SOCKETS = JSON.stringify(sockets);
  env[OPENCHAMBER_HOST_CALLBACK_URL] = await hostCallbackUrl();
  if (serviceProvides(service, 'opencode')) {
    if (!provider) throw new GuestServiceError('OpenCode access is unavailable on this host.', 'NO_SERVICE');
    Object.assign(env, await provider.environmentFor({ guestId: id, token }));
  }
  if (cancelled()) { provider?.revokeGuest(id); throw stopped(); }
  const title = PROCESS_TITLES.extension;
  const child = spawn(titledExecutable(title), [...processTitleArgs(`${title} ${id}`), entry], {
    cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const runtime: Runtime = { child, token, port, status: 'starting', released: track(current.registry, child, id, token, entry) };
  const output = capture(child);
  live.set(id, runtime);
  child.once('exit', (code, signal) => {
    if (live.get(id) !== runtime) return;
    if (code || signal) failures.set(id, { at: Date.now(), output: [output(), signal && `Stopped by ${signal}.`].filter(Boolean).join('\n') });
    runtime.status = runtime.status === 'starting' ? 'failed' : 'stopped';
    provider?.revokeGuest(id);
    ended(id);
  });
  const ready = await health(runtime, cancelled);
  if (cancelled()) {
    if (live.get(id) === runtime) await discard(id);
    throw stopped();
  }
  if (!ready || exited(child)) {
    runtime.status = 'failed';
    const detail = output();
    failures.set(id, { at: Date.now(), output: detail });
    await discard(id);
    throw new GuestServiceError(["The extension's service failed to start.", detail].filter(Boolean).join(' '), 'SERVICE_FAILED');
  }
  runtime.status = 'ready';
  failures.delete(id);
  return runtime;
}
function ensure(start: Start) {
  const { id } = start;
  const prior = starting.get(id);
  if (prior) return prior;
  const task = launch(start).finally(() => { if (starting.get(id) === task) starting.delete(id); });
  starting.set(id, task);
  return task;
}
function failed(id: string, runtime?: Runtime, signal?: AbortSignal): never {
  if (signal?.aborted) throw new GuestServiceError('The request was cancelled.', 'CANCELLED');
  if (runtime) { runtime.status = 'failed'; ended(id); }
  throw new GuestServiceError('Guest service request failed.', 'REQUEST_FAILED');
}
const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const badPath = () => new GuestServiceError('Request path must stay on the service.', 'BAD_PATH');
export const openGuestServiceRequest: typeof API.openGuestServiceRequest = async ({
  guestId: id, guestName, packageRoot: root, service, granted, persistPath, method, path, query, body,
  headers: extra, accept = 'application/json', timeoutMs = GUEST_REQUEST_TIMEOUT_MS, idleStopMs, signal,
}: GuestServiceRequest) => {
  const current = host;
  active(current);
  if (!methods.has(method)) throw new GuestServiceError('Unsupported request method.', 'BAD_METHOD');
  if (!isGuestRequestPath(path)) throw badPath();
  const epoch = epochOf(id);
  const locale = await readGuestServiceLocale(extra?.[OPENCHAMBER_LOCALE_HEADER]);
  const store = await readExtensionStore(persistPath);
  active(current);
  if (store.disabledGuests?.[id]) {
    throw new GuestServiceError(`${guestName?.trim() || 'This extension'} is disabled in Settings → Extensions.`, 'DISABLED');
  }
  if (!allowed(granted, store.portableSources?.[root], store.capabilityGrants[id])) {
    throw new GuestServiceError("Allow this extension's local service in Settings → Extensions.", 'NO_SERVICE');
  }
  if (!service) throw new TypeError("Cannot read properties of undefined (reading 'permissions')");
  let runtime = live.get(id);
  if (runtime?.status !== 'ready' || exited(runtime.child)) {
    if (isGuestPackageUnloaded(root)) throw new GuestServiceError('The extension is being rebuilt; try again once its build finishes.', 'NO_SERVICE');
    runtime = await ensure({ host: current, id, root, service, epoch, data: guestDataDir(persistPath, id),
      overrides: store.serviceSocketOverrides?.[id] ?? {} });
  }
  if (current.stop.signal.aborted || epoch !== epochOf(id)) {
    if (live.get(id) === runtime) await discard(id);
    throw new GuestServiceError('The service was stopped before the request could run.', 'NO_SERVICE');
  }
  let url: URL;
  try { url = new URL(path, `http://127.0.0.1:${runtime.port}/`); }
  catch { throw badPath(); }
  if (url.hostname !== '127.0.0.1' || url.port !== String(runtime.port)) throw badPath();
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  const payload = method === 'GET' ? undefined : body;
  const headers = {
    ...extra, Accept: accept, authorization: `Bearer ${runtime.token}`, [OPENCHAMBER_LOCALE_HEADER]: locale,
    ...(payload !== undefined && { 'Content-Type': isString(payload) ? 'application/json' : 'application/octet-stream' }),
  };
  if (idleStopMs) {
    arm(id, idleStopMs);
    const entry = idle.get(id);
    if (entry) entry.requests++;
  }
  const finished = () => {
    if (!idleStopMs) return;
    const entry = idle.get(id);
    if (entry) entry.requests = Math.max(0, entry.requests - 1);
    if (live.get(id) === runtime) arm(id, idleStopMs);
  };
  try {
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await fetch(url, { method, headers, redirect: 'manual', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ...(payload !== undefined && { body: payload }) });
    return { response, finished };
  } catch {
    finished();
    return failed(id, runtime, signal);
  }
};
export const proxyGuestServiceBytes: typeof API.proxyGuestServiceBytes = async ({ responseMax, ...params }) => {
  const { response, finished } = await openGuestServiceRequest(params);
  const body = await readBoundedResponseBytes(response, responseMax).catch(() => {
    finished();
    return failed(params.guestId, live.get(params.guestId), params.signal);
  });
  finished();
  if (body.tooLarge) throw new GuestServiceError(`The service answered with more than ${responseMax} bytes.`, 'RESPONSE_TOO_LARGE');
  return { status: response.status, bytes: body.bytes };
};
export const proxyGuestServiceRequest: typeof API.proxyGuestServiceRequest = async ({ responseMax = GUEST_REQUEST_RESPONSE_MAX, ...params }) => {
  const { status, bytes } = await proxyGuestServiceBytes({ ...params, responseMax });
  return { status, body: bytes.toString('utf8') };
};
