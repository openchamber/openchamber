import { DEV_TUNNEL_PATH } from '../../dev-tunnel-path.js';
import { listenTunnel } from '../dev-tunnel/client.js';
import { hasRelayProvenance } from '../relay/provenance.js';
import { isLoopbackHostHeader } from '../security/client-address.js';
import { BUN_OUTDATED, failureCode, failureMessage } from './errors.js';
import { refusalPage } from './shown-refusals.js';
import type * as API from '../../../contracts/lib/nodes/preview-listeners.js';
export type { PreviewListeners } from '../../../contracts/lib/nodes/preview-listeners.js';

export const PREVIEW_IDLE_MS = 60000;
const forwarded = /^(?:(?:forwarded|x-real-ip|cf-connecting-ip|true-client-ip)$|x-forwarded-)/i;
export const isOnHubComputer: typeof API.isOnHubComputer = async (request, checks) => {
  const address = request.socket?.remoteAddress?.trim().toLowerCase() ?? '';
  return (address === '::1' || /^(?:::ffff:)?127\./.test(address)) && !hasRelayProvenance(request)
    && isLoopbackHostHeader(request.headers.host) && !Object.keys(request.headers).some(key => forwarded.test(key))
    && checks.isLocalScope(request) && !await checks.isHubCaller(request);
};
type Listener = Awaited<ReturnType<typeof listenTunnel>>;
type Dial = Parameters<typeof listenTunnel>[0]['dial'];
type Entry = { opened: Promise<number>; renew(): void; close(): void };
export const createPreviewListeners: typeof API.createPreviewListeners = ({
  want, openSocket, idleMs = PREVIEW_IDLE_MS, setTimer = setTimeout, clearTimer = clearTimeout, logger = console,
}) => {
  const entries = new Map<string, Entry>();
  const dial = (node: string, port: number): Dial => events => {
    let remote: Awaited<ReturnType<typeof openSocket>> | undefined;
    let closed = false;
    let refusal: string | undefined;
    const reason = 'The browser closed the connection';
    want(node);
    openSocket(node, { pathWithQuery: `${DEV_TUNNEL_PATH}?port=${port}`, protocols: [], sendOrigin: false }).then(socket => {
      if (closed) return socket.close(1000, reason);
      remote = socket;
      socket.onMessage(({ data }) => events.data(Buffer.isBuffer(data) ? data : Buffer.from(data)));
      socket.onClose(events.close);
      events.open();
    }, error => {
      if (failureCode(error) !== BUN_OUTDATED) return events.error(error instanceof Error ? error : new Error(String(error)));
      refusal = failureMessage(error);
      logger.warn?.(`[nodes] preview of machine ${node} failed: ${BUN_OUTDATED}: ${refusal}`);
      events.open();
    });
    return {
      send(data) {
        if (refusal === undefined) return remote?.send({ data, binary: true }) ?? null;
        const response = refusalPage(data, refusal);
        refusal = undefined;
        if (response) events.data(response);
        events.close();
        return null;
      },
      close() {
        if (!closed) remote?.close(1000, reason);
        closed = true;
      },
      pause: () => remote?.pause(), resume: () => remote?.resume(),
    };
  };
  function open(node: string, port: number) {
    const key = `${node}|${port}`;
    const entry = entries.get(key);
    if (entry) {
      entry.renew();
      return entry.opened;
    }
    let listener: Listener | undefined;
    let clients = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function disarm() {
      if (timer !== undefined) clearTimer(timer);
      timer = undefined;
    }
    function close() {
      disarm();
      if (entries.get(key)?.close === close) entries.delete(key);
      listener?.close();
    }
    function renew() {
      if (!listener || clients || entries.get(key)?.close !== close) return;
      disarm();
      timer = setTimer(close, idleMs);
      timer.unref?.();
    }
    const opened = listenTunnel({
      remotePort: port, dial: dial(node, port), logger,
      onConnection() { clients++; disarm(); },
      onConnectionClosed() { clients--; renew(); },
    }).then(bound => {
      listener = bound;
      if (entries.get(key)?.close !== close) bound.close();
      else renew();
      return bound.localPort;
    });
    entries.set(key, { opened, renew, close });
    opened.catch(close);
    return opened;
  }
  return { open, closeAll() { for (const entry of [...entries.values()]) entry.close(); } };
};
