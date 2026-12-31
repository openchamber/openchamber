import { createRequire } from 'node:module';
import { z } from 'zod';
import { binding } from '../../native.js';
import { bindRelayData, retireMessage, type Socket } from '../../relay-data.js';
import { webPackagePaths } from '../web-package-paths.js';
import { redactSensitiveText } from '../source-control/url-redaction.js';
import { RELAY_PROTOCOL_VERSION, RelayCloseCode } from './e2ee.js';
import { openRelaySocket } from './relay-socket.js';
import type { describeRelayError as Describe, startRelayHost as Start } from '../../../contracts/lib/relay/host-client.js';
export type * from '../../../contracts/lib/relay/host-client.js';
export { openOutboundWebSocket, relayDialBypassesProxy } from './relay-socket.js';

const event = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sync'), connectionIds: z.array(z.unknown()) }),
  z.object({ type: z.enum(['connected', 'disconnected']), connectionId: z.string() }),
  z.object({ type: z.literal('share-state'), shareId: z.string().min(1) }),
  z.object({ type: z.literal('hook-event') }),
]);
type Peer = { failed: number; timer?: NodeJS.Timeout };
type Data = { socket: Socket; timer: NodeJS.Timeout; opened: boolean; link: ReturnType<typeof bindRelayData> };
type Change = (id: string) => void;
const reconcile = binding<(input: z.infer<typeof event>, peers: Map<string, Peer>, data: Map<string, Data>,
  forget: Change, remove: Change, open: Change) => void>('account.controlSync');
const delay = binding<(count: number, phase: 'control' | 'open' | 'data' | 'replaced') => number>('account.controlDelay');
const failure = z.object({ message: z.unknown() });
export const describeRelayError: typeof Describe = cause => redactSensitiveText(String((failure.safeParse(cause).data?.message ?? cause) || ''));
function safely(run: () => void) {
  try { run(); } catch { return; }
}
export const startRelayHost: typeof Start = options => {
  const { identity, relayUrl, createSocket = openRelaySocket, logger = console, onStatus, onHookEvent, onShareState } = options;
  const { version } = createRequire(import.meta.url)(webPackagePaths.packageJson);
  const platform = process.env.OPENCHAMBER_RUNTIME || 'web';
  const window = z.number().nonnegative();
  const windowMs = window.safeParse(options.batchWindowMs).data ??
    window.safeParse(Number.parseInt(process.env.OPENCHAMBER_RELAY_BATCH_WINDOW_MS ?? '', 10)).data ?? 150;
  const peers = new Map<string, Peer>();
  const data = new Map<string, Data>();
  let control: Socket | undefined;
  let retry: NodeJS.Timeout | undefined;
  let stopped = false;
  let state = 'connecting';
  let lastError: string | null = null;
  let failures = 0;
  let replaced: number[] = [];
  function getStatus() {
    const now = Date.now();
    replaced = replaced.filter(at => now - at < 600000);
    return { state, lastError, connectedClients: data.size, identityConflict: replaced.length >= 2 };
  }
  function emit(next = state) {
    state = next;
    safely(() => onStatus?.(getStatus()));
  }
  const warn = (label: string, error: Error) => logger.warn(`[Relay] ${label}: ${describeRelayError(error)}`);
  function dial(role: string, connectionId?: string): Socket {
    const url = new URL(relayUrl);
    const query = { v: String(RELAY_PROTOCOL_VERSION), role, serverId: identity.serverId, appId: 'openchamber', appVersion: String(version), platform };
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    if (connectionId) url.searchParams.set('connectionId', connectionId);
    const { ts, sig, pk } = identity.signRelayAuth(role, connectionId ?? null);
    url.searchParams.set('ts', String(ts));
    url.searchParams.set('sig', sig);
    url.searchParams.set('pk', pk);
    return createSocket(url.toString());
  }
  function cancel(peer: Peer) { clearTimeout(peer.timer); peer.timer = undefined; }
  function forget(id: string) {
    clearTimeout(peers.get(id)?.timer);
    peers.delete(id);
  }
  function redial(id: string) {
    const peer = peers.get(id);
    if (stopped || !peer || peer.timer || control?.readyState !== 1) return;
    peer.timer = setTimeout(() => { peer.timer = undefined; open(id); }, delay(peer.failed++, 'data'));
  }
  function remove(id: string, code?: number, reason = '') {
    const entry = data.get(id);
    if (!entry) return;
    data.delete(id);
    if (!entry.opened) redial(id);
    clearTimeout(entry.timer);
    entry.link.close();
    const { socket } = entry;
    if (socket.readyState <= 1) safely(() => code ? socket.close(code, reason) : socket.terminate());
    emit();
  }
  function open(id: string) {
    if (!peers.has(id)) peers.set(id, { failed: 0 });
    if (stopped || data.has(id)) return;
    const peer = peers.get(id)!;
    cancel(peer);
    let socket;
    try { socket = dial('host-data', id); }
    catch (error) {
      logger.warn(`[Relay] host-data dial failed: ${describeRelayError(error)}`);
      redial(id);
      return;
    }
    const timer = setTimeout(() => {
      logger.warn('[Relay] host-data socket open timeout');
      remove(id);
    }, delay(peer.failed, 'open'));
    const current = () => data.get(id)?.socket === socket;
    const link = bindRelayData({ id, socket, options, windowMs, current, warn,
      remove: (code, reason) => { if (current()) remove(id, code, reason); } });
    const entry = { socket, link, timer, opened: false };
    data.set(id, entry);
    const start = Date.now();
    socket.on('open', () => {
      clearTimeout(timer);
      entry.opened = true;
      peer.failed = 0;
      emit();
    });
    socket.on('close', (code, reason) => {
      logger.info?.(`[Relay] data socket closed connectionId=${id} code=${code}${reason?.length ? ` reason=${reason.toString()}` : ''} after=${Math.round((Date.now() - start) / 1000)}s`);
      if (current()) remove(id);
    });
    socket.on('error', error => warn('host-data socket error', error));
  }
  function handle(raw: string) {
    let parsed;
    try { parsed = event.safeParse(JSON.parse(raw)).data; } catch { return; }
    if (!parsed) return;
    if (parsed.type !== 'share-state' && parsed.type !== 'hook-event') {
      reconcile(parsed, peers, data, forget, remove, open);
      return;
    }
    try {
      if (parsed.type === 'share-state') onShareState?.(parsed.shareId);
      else onHookEvent?.();
    } catch (error) { logger.warn(`[Relay] ${parsed.type} listener failed: ${describeRelayError(error)}`); }
  }
  function reconnect(conflict = false) {
    if (stopped || retry) return;
    const wait = delay(failures++, conflict ? 'replaced' : 'control');
    emit('reconnecting');
    retry = setTimeout(() => { retry = undefined; connect(); }, wait);
  }
  function connect() {
    if (stopped) return;
    emit(failures ? 'reconnecting' : 'connecting');
    let socket: Socket;
    try { socket = dial('host-control'); }
    catch (error) { lastError = describeRelayError(error); reconnect(); return; }
    control = socket;
    const start = Date.now();
    let alive = start;
    let timedOut = false;
    let retired: ReturnType<typeof retireMessage>;
    const timer = setTimeout(() => {
      if (control !== socket) return;
      timedOut = true;
      lastError = 'control socket open timeout';
      logger.warn(`[Relay] ${lastError}`);
      socket.terminate();
    }, 15000);
    const ping = setInterval(() => {
      if (control !== socket || socket.readyState !== 1) return;
      if (Date.now() - alive > 40000) {
        logger.warn('[Relay] control socket unresponsive (missed pong) — reconnecting');
        safely(() => socket.terminate());
      } else safely(() => socket.ping());
    }, 30000).unref();
    socket.on('open', () => {
      clearTimeout(timer);
      if (control !== socket) return;
      failures = 0;
      alive = Date.now();
      lastError = null;
      emit('connected');
    });
    socket.on('pong', () => { alive = Date.now(); });
    socket.on('message', (data, binary) => {
      if (control !== socket || binary) return;
      alive = Date.now();
      const raw = data.toString();
      const retirement = retireMessage(raw);
      if (retirement) { retired = retirement; socket.close(1000); }
      else handle(raw);
    });
    socket.on('error', error => { if (control === socket && !timedOut) lastError = describeRelayError(error); });
    socket.on('close', (original, bytes) => {
      clearTimeout(timer);
      clearInterval(ping);
      if (control !== socket) return;
      control = undefined;
      const code = retired?.code ?? original;
      const reason = retired?.reason ?? bytes?.toString() ?? '';
      logger.info?.(`[Relay] control socket closed code=${code}${reason ? ` reason=${reason}` : ''} after=${Math.round((Date.now() - start) / 1000)}s`);
      if (!lastError && code && code !== 1000) lastError = `control socket closed (${code}${reason ? `: ${reason}` : ''})`;
      peers.forEach(cancel);
      const conflict = code === RelayCloseCode.ControlReplaced;
      if (conflict) replaced.push(Date.now());
      reconnect(conflict);
    });
  }
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [id, entry] of data) {
      if (!entry.link.idle(now)) continue;
      logger.info?.(`[Relay] reaping idle data socket connectionId=${id}`);
      remove(id, 1001, 'client idle timeout');
    }
  }, 30000).unref();
  connect();
  return {
    getStatus,
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(sweep);
      clearTimeout(retry);
      peers.forEach(cancel);
      for (const id of data.keys()) remove(id, 1001, 'host stopping');
      const socket = control;
      control = undefined;
      try { socket?.close(1001, 'host stopping'); } catch { socket?.terminate(); }
      emit('disabled');
    },
  };
};
