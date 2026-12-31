import { trackRequestClientConnection } from '../client-auth/client-connections.js';
import { directoryHeaderFailure, requestedDirectories, stripCredentialQuery } from '../upstreams/forwarder.js';
import { createSocketTracker, createUpgradeAuthorizer, refuseUpgrade } from '../upstreams/sockets.js';
import { classifySpacePath, describeFailure, forwardRequestHeaders, isDirectoryOfSpace, spaceRouteOf } from './dispatcher.js';
import { SpaceError } from './errors.js';
import { failureProperty as field } from './failure.js';
import { isSpaceId } from './labels.js';
import { SPACE_SERVER_HOST, SPACE_SERVER_PORT, spaceWorkPath } from './layout.js';
import type { Duplex } from 'node:stream';
import type * as Api from '../../../contracts/lib/spaces/websocket.js';

type Pair = { socket: Duplex & { setNoDelay?: (enabled: boolean) => void }; stream: Duplex | null };
type Answer = NonNullable<ReturnType<typeof Api.parseHandshakeAnswer>>;
type Upgrade = { stream: Duplex; answer: Answer };
const paths = new Set(['/api/terminal/ws', '/api/dev-tunnel', '/api/event/ws', '/api/global/event/ws']);
const requestHeaders = ['sec-websocket-key', 'sec-websocket-version', 'sec-websocket-protocol', 'sec-websocket-extensions'];
const answerHeaders = new Set(['upgrade', 'connection', 'sec-websocket-accept', 'sec-websocket-protocol', 'sec-websocket-extensions']);
const unreachable = (message: string) => new SpaceError('space_unreachable', message);

export const closeFrame: typeof Api.closeFrame = (code, reason) => {
  const text = Buffer.from(String(reason ?? '')).subarray(0, 123);
  const frame = Buffer.alloc(4 + text.length);
  frame.writeUInt8(0x88, 0);
  frame.writeUInt8(2 + text.length, 1);
  frame.writeUInt16BE(code, 2);
  text.copy(frame, 4);
  return frame;
};
export const buildHandshake: typeof Api.buildHandshake = ({ innerPath, search, requestHeaders: incoming, cookie }) => {
  const headers = { ...forwardRequestHeaders(incoming, cookie), connection: 'Upgrade', upgrade: 'websocket',
    origin: `http://${SPACE_SERVER_HOST}:${SPACE_SERVER_PORT}` };
  for (const name of requestHeaders) {
    const value = incoming[name];
    if (value !== undefined) Object.assign(headers, { [name]: Array.isArray(value) ? value.join(', ') : value });
  }
  const lines = Object.entries(headers).map(([name, value]) => {
    if (/[\r\n]/.test(String(value))) throw new SpaceError('invalid_request', `The header ${name} holds a line break`);
    return `${name}: ${value}`;
  });
  return [`GET ${innerPath}${search} HTTP/1.1`, ...lines, '', ''].join('\r\n');
};
export const parseHandshakeAnswer: typeof Api.parseHandshakeAnswer = buffer => {
  const end = buffer.indexOf('\r\n\r\n');
  if (end < 0) return null;
  const [first = '', ...lines] = buffer.subarray(0, end).toString('utf8').split('\r\n');
  const status = /^HTTP\/1\.[01] (\d{3})/.exec(first)?.[1];
  if (status === undefined) throw unreachable('The server inside the space answered the upgrade with something that is not HTTP');
  const headers: Answer['headers'] = {};
  for (const entry of lines) {
    const colon = entry.indexOf(':');
    if (colon > 0) headers[entry.slice(0, colon).trim().toLowerCase()] = entry.slice(colon + 1).trim();
  }
  return { status: Number(status), headers, rest: buffer.subarray(end + 4) };
};

export const createSpaceWebSocketForwarder: typeof Api.createSpaceWebSocketForwarder = ({
  dispatcher, connect, uiAuthController, isRequestOriginAllowed, logger = console, maxSocketsPerSpace = 72,
}) => {
  const tracker = createSocketTracker<Pair>();
  const authorize = createUpgradeAuthorizer({ uiAuthController, isRequestOriginAllowed });

  const handshake = (id: string, request: string, signal: AbortSignal) => new Promise<Upgrade>((resolve, reject) => {
    let stream: Duplex | undefined;
    let settled = false;
    let received = Buffer.alloc(0);
    function settle() {
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
    function fail<Cause>(error: Cause) {
      if (settled) return;
      settle();
      stream?.destroy();
      reject(error);
    }
    function abort() { fail(new SpaceError('client_gone', 'The client left before the upgrade was answered')); }
    const timer = setTimeout(() => fail(unreachable('The server inside the space did not answer the upgrade in time')), 30000);
    timer.unref();
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    connect(id).then(opened => {
      if (settled) { opened.destroy(); return; }
      stream = opened;
      const ended = () => fail(unreachable('The server inside the space closed the upgrade'));
      function read(chunk: Buffer) {
        received = Buffer.concat([received, chunk]);
        let answer;
        try { answer = parseHandshakeAnswer(received); } catch (error) { return fail(error); }
        if (!answer) {
          if (received.length > 16384) fail(unreachable('The server inside the space sent too many bytes before its upgrade answer'));
          return;
        }
        settle();
        opened.off('data', read).off('end', ended).pause();
        resolve({ stream: opened, answer });
      }
      opened.on('error', fail).on('end', ended).on('data', read);
      opened.write(request);
    }, fail);
  });

  function join(id: string, pair: Pair, { stream, answer }: Upgrade, early: Buffer) {
    const { socket } = pair;
    pair.stream = stream;
    const headers = Object.entries(answer.headers).filter(([name]) => answerHeaders.has(name)).map(([name, value]) => `${name}: ${value}`);
    socket.write(['HTTP/1.1 101 Switching Protocols', ...headers, '', ''].join('\r\n'));
    if (answer.rest.length) socket.write(answer.rest);
    if (early.length) stream.write(early);
    socket.setNoDelay?.(true);
    let ended = false;
    const end = (code: number, reason: string) => () => {
      if (ended) return;
      ended = true;
      if (!socket.destroyed) {
        try { socket.end(closeFrame(code, reason)); } catch { socket.destroy(); }
        setTimeout(() => socket.destroy(), 1000).unref();
      }
      stream.destroy();
    };
    const closed = end(1012, 'space_closed');
    const gone = end(1011, 'client_gone');
    stream.on('error', end(1011, 'space_unreachable')).on('end', closed).on('close', closed);
    socket.on('close', () => tracker.untrack(id, pair)).on('error', gone).on('end', gone).on('close', gone);
    stream.pipe(socket, { end: false });
    socket.pipe(stream, { end: false });
  }

  async function forward(id: string, path: string, search: string, headers: Parameters<typeof buildHandshake>[0]['requestHeaders'], socket: Duplex, head: Buffer) {
    const { isKnownSpace, cookieFor, renew } = dispatcher.spaceSessions;
    if (!await isKnownSpace(id)) return refuseUpgrade(socket, 404, 'space_not_found', 'There is no such space.');
    if (tracker.count(id) >= maxSocketsPerSpace) return refuseUpgrade(socket, 503, 'space_socket_limit', `Space ${id} has too many open sockets.`);
    const pair: Pair = { socket, stream: null };
    tracker.track(id, pair);
    const gone = new AbortController();
    const leave = () => gone.abort();
    const early = [head];
    const keep = (chunk: Buffer) => { early.push(chunk); };
    socket.on('data', keep).on('end', leave).on('close', leave);
    const attempt = (cookie: string) => handshake(id, buildHandshake({ innerPath: path, search, requestHeaders: headers, cookie }), gone.signal);
    let upgrade;
    try {
      upgrade = await attempt(await cookieFor(id));
      if (upgrade.answer.status === 401) {
        upgrade.stream.destroy();
        upgrade = await attempt(await renew(id));
      }
      const { status } = upgrade.answer;
      if (status !== 101) {
        upgrade.stream.destroy();
        throw new SpaceError('space_socket_refused', `The server inside the space refused the socket with status ${status}.`, { status: status >= 400 && status < 600 ? status : 502 });
      }
    } catch (error) {
      tracker.untrack(id, pair);
      throw error;
    } finally { socket.off('data', keep).off('end', leave).off('close', leave); }
    join(id, pair, upgrade, Buffer.concat(early));
  }

  return {
    upgradeHandler(req, socket, head) {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const route = spaceRouteOf(req, url);
      if (!route) return;
      const { spaceId } = route;
      if (!url.pathname.toLowerCase().startsWith('/api/spaces/')) req.url = `/api/spaces/${encodeURIComponent(spaceId)}${url.pathname.slice(4)}${url.search}`;
      socket.on('error', () => {});
      const refuse = <Status, Code, Message>(status: Status, code: Code, message: Message) => refuseUpgrade(socket, status, code, message);
      const invalid = directoryHeaderFailure(req);
      if (invalid) return refuse(invalid.status, invalid.code, invalid.message);
      if (!isSpaceId(spaceId)) return refuse(404, 'space_not_found', 'There is no such space.');
      const rule = classifySpacePath(route.path);
      if (rule === 'host_only') return refuse(403, 'host_only_route', 'This route exists on the host only and is not forwarded to a space.');
      if (rule) return refuse(403, rule, 'This action does not cross the boundary of an isolated space.');
      const path = route.path.toLowerCase();
      if (!paths.has(path)) return refuse(404, 'space_socket_unknown', 'No socket of a space answers at this path.');
      void (async () => {
        const denied = await authorize(req, path);
        if (denied) return refuse(denied.status, denied.code, denied.message);
        socket.once('close', trackRequestClientConnection(req, () => socket.destroy()));
        if (!requestedDirectories(req, url).every(directory => isDirectoryOfSpace(directory, spaceId))) {
          return refuse(400, 'directory_outside_space', `A request to space ${spaceId} may name a directory under ${spaceWorkPath(spaceId)} only.`);
        }
        stripCredentialQuery(url);
        await forward(spaceId, path, url.search, req.headers, socket, head);
      })().catch(error => {
        const code = field(error, 'code');
        if (code === 'client_gone') { socket.destroy(); return; }
        if (code === 'space_socket_refused') return refuse(field(field(error, 'details'), 'status'), code, field(error, 'message'));
        const failure = describeFailure(error);
        logger.warn?.(`[spaces] socket to space ${spaceId} failed: ${failure.code}`);
        refuse(failure.status, failure.code, failure.message);
      });
    },
    close() {
      for (const { socket, stream } of tracker.all()) { stream?.destroy(); socket.destroy(); }
      tracker.clear();
    },
    openSocketCount: id => tracker.count(id),
  };
};
