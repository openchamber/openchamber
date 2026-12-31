import { z } from 'zod';
import { binding } from '../../native.js';
import { attachRelayChannel } from '../../relay-uplink.js';
import { createClientHandshake } from './client-handshake.js';
import { RELAY_PROTOCOL_VERSION } from './e2ee.js';
import { openRelayWire } from './relay-wire.js';
import { abortError, createTunnelFetch, createTunnelSocketOpener, isText, toError } from './tunnel-streams.js';
import type { ActiveChannel, WaitForChannel } from './tunnel-streams.js';
import type { createRelayTunnelClient as Create, RelayTunnelStatus, TunnelWireSocket } from '../../../contracts/lib/relay/tunnel-client.js';
export type * from '../../../contracts/lib/relay/tunnel-client.js';

export const RelayClientCloseCode = { DuplicateClient: 4002, AuthFailed: 4010, LimitExceeded: 4029 } as const;
const terminal = binding<(code: number) => string | null>('account.uplinkClose');
const retire = z.object({ type: z.literal('relay-retire'), code: z.number().int() });
const retirement = (data: string) => {
  try { return retire.safeParse(JSON.parse(data)).data?.code; } catch { return undefined; }
};
function quietly(call: () => void) {
  try { call(); } catch { return; }
}
type Listener = (status: RelayTunnelStatus) => void;
type Waiter = (result: ActiveChannel | Error) => void;
export const createRelayTunnelClient: typeof Create = options => {
  const listeners = new Set<Listener>();
  const waiters = new Set<Waiter>();
  let status: RelayTunnelStatus = { state: 'idle' };
  let ended = false;
  let stopped: Error | undefined;
  let failures = 0;
  let retryTimer: NodeJS.Timeout | undefined;
  let active: ReturnType<typeof attachRelayChannel> | undefined;
  let shutdown: ((error: Error) => void) | undefined;
  function publish(next: RelayTunnelStatus) {
    if (status.state === next.state && status.lastError === next.lastError &&
      status.terminal === next.terminal && status.closeCode === next.closeCode) return;
    status = next;
    for (const listener of listeners) quietly(() => listener(status));
  }
  function settle(result: ActiveChannel | Error) {
    for (const waiter of [...waiters]) waiter(result);
  }
  const wait: WaitForChannel = async signal => {
    if (ended) throw new Error('relay tunnel closed');
    if (signal?.aborted) throw abortError();
    if (stopped) throw stopped;
    if (active && !active.channel.dead) return active.channel;
    return new Promise<ActiveChannel>((resolve, reject) => {
      function abort() { complete(abortError()); }
      function complete(result: ActiveChannel | Error) {
        signal?.removeEventListener('abort', abort);
        waiters.delete(complete);
        if (result instanceof Error) reject(result);
        else resolve(result);
      }
      waiters.add(complete);
      signal?.addEventListener('abort', abort, { once: true });
    });
  };
  function dial() {
    const url = new URL(options.relayUrl);
    const params = { v: String(RELAY_PROTOCOL_VERSION), role: 'client', serverId: options.serverId,
      appId: 'openchamber', appVersion: options.appVersion, platform: options.platform };
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const open = options.createWireSocket ?? openRelayWire;
    return open(url.toString());
  }
  async function connect() {
    if (ended) return;
    clearTimeout(retryTimer);
    const next: RelayTunnelStatus = { state: failures ? 'reconnecting' : 'connecting' };
    if (status.lastError !== undefined) next.lastError = status.lastError;
    publish(next);
    let wire: TunnelWireSocket | undefined;
    let finished = false;
    let hello: NodeJS.Timeout | undefined;
    let timeout: NodeJS.Timeout | undefined;
    function clear() { clearInterval(hello); clearTimeout(timeout); }
    function finish(error: Error, fatal = false, code?: number) {
      if (finished) return;
      finished = true;
      clear();
      if (code !== undefined) stopped = error;
      const current = active;
      active = undefined;
      shutdown = undefined;
      current?.dispose(ended ? error : new Error(`relay tunnel reset: ${error.message}`));
      settle(error);
      quietly(() => {
        if (wire?.readyState === 1) wire.close(1000, 'retired');
        else if (wire?.readyState === 0) wire.close();
      });
      if (ended) return;
      failures++;
      if (code !== undefined) {
        publish({ state: 'error', lastError: error.message, terminal: true, closeCode: code });
        return;
      }
      publish({ state: fatal ? 'error' : 'reconnecting', lastError: error.message });
      if (!ended) retryTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** Math.min(failures - 1, 5))).unref();
    }
    shutdown = finish;
    function onClose(code: number) {
      const message = terminal(code);
      if (message) finish(new Error(message), true, code);
      else finish(new Error(`relay socket closed (code ${code})`));
    }
    let handshake;
    try { handshake = await createClientHandshake(options.hostEncPubJwk); }
    catch (error) { finish(toError(error), true); return; }
    if (finished || ended) return;
    try { wire = dial(); }
    catch (error) { finish(toError(error)); return; }
    const socket = wire;
    const started = Date.now();
    let chain = Promise.resolve();
    socket.onopen = () => {
      if (finished) return;
      const greet = () => quietly(() => socket.send(handshake.helloText));
      greet();
      hello = setInterval(greet, 1000).unref();
    };
    socket.onclose = event => onClose(event.code);
    socket.onerror = () => undefined;
    socket.onmessage = ({ data }) => {
      if (finished) return;
      const code = isText(data) ? retirement(data) : undefined;
      if (code !== undefined) { onClose(code); return; }
      chain = chain.then(async () => {
        if (finished) return;
        if (!isText(data)) {
          if (!active) throw new Error('encrypted frame before handshake completed');
          await active.receive(data);
          return;
        }
        const reply = await handshake.handleText(data);
        if (finished) return;
        if (reply.type === 'fail') throw new Error(`relay handshake failed: ${reply.reason}`);
        if (reply.type !== 'established' || active) return;
        clear();
        const link = attachRelayChannel(socket, reply.channel, reply.batch, reply.flowControl,
          options.abortDeliveryMs ?? 30000, finish, started);
        active = link;
        failures = 0;
        publish({ state: 'connected' });
        settle(link.channel);
      }).catch(error => finish(toError(error)));
    };
    timeout = setTimeout(() => finish(new Error('relay handshake timeout'), true), 30000).unref();
  }
  void connect();
  return {
    getStatus: () => status,
    subscribeStatus(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    fetch: createTunnelFetch(wait),
    openWebSocket: createTunnelSocketOpener(wait),
    retry() {
      if (ended || !stopped) return;
      stopped = undefined;
      void connect();
    },
    close() {
      if (ended) return;
      ended = true;
      clearTimeout(retryTimer);
      const error = new Error('relay tunnel closed');
      shutdown?.(error);
      settle(error);
      publish({ state: 'idle' });
    },
  };
};
