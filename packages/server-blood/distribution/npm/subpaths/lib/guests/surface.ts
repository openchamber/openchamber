import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import * as sdk from '@openchamber/sdk';
import { surfaceClipboardAnswerSchema, surfaceResizeAnswerSchema, surfaceViewerMessageSchema } from '@openchamber/sdk/schemas';
import type { SurfaceHostMessage, SurfaceViewerMessage } from '@openchamber/sdk/schemas';
import { WebSocketServer } from 'ws';
import { binding } from '../../native.js';
import { asMessage } from '../nodes/upstream-socket.js';
import { isOpaqueOriginRequest, isPasswordlessSocketOriginAllowed, needsSocketAuth } from '../security/request-security.js';
import { GuestServiceError, holdGuestService, openGuestServiceRequest } from './service.js';
import type { JsonValue } from '../shared/json-values.js';
import type { RawData, WebSocket } from '../shared/websocket-contracts.js';
import type { GuestRecord } from '../../../contracts/lib/guests/contracts.js';
import type { GuestServiceRequest } from '../../../contracts/lib/guests/service.js';
import type { SurfaceEndReason, SurfaceFrame, SurfaceGuest, SurfaceSession, SurfaceViewer } from '../../../contracts/lib/guests/surface-contracts.js';
import type * as API from '../../../contracts/lib/guests/surface.js';

type Session = SurfaceSession;
type Viewer = SurfaceViewer;
type FrameMessage = Extract<SurfaceHostMessage, { type: 'frame' }>;
type InputEvents = Extract<SurfaceViewerMessage, { type: 'input' }>['events'];
type ServiceCall = Pick<GuestServiceRequest, 'method' | 'path'> & Partial<Pick<GuestServiceRequest, 'query' | 'body' | 'accept' | 'headers' | 'timeoutMs' | 'signal'>>;
const decide = binding<(session: Session, viewer: Viewer, deliberate: boolean, handoff: number) => 'ignore' | 'held' | 'take' | 'send'>('spaces.surfaceInput');
const nextFrame = binding<(frame: SurfaceFrame | null, viewer: Viewer) => FrameMessage | null>('spaces.surfaceFrame');
const quickMs = 10000;
const route = /^\/api\/guests\/([a-z][a-z0-9-]*)\/surface\/ws$/;
const ignore = () => undefined;

export const isSurfaceGuest: typeof API.isSurfaceGuest = (guest: GuestRecord | null | undefined): guest is SurfaceGuest =>
  Boolean(guest && guest.enabled !== false && guest.service?.surface === true && sdk.isGuestApproved({
    requested: sdk.requestedGuestCapabilities(guest), granted: Array.isArray(guest.capabilityGrants) ? guest.capabilityGrants : [],
  }));
const mimeOf = (value: string) => sdk.SURFACE_FRAME_MIMES.find(mime => mime === value.split(';')[0]?.trim());
function json(text: string): JsonValue | undefined {
  try { return JSON.parse(text); } catch { return undefined; }
}
async function readFrame({ headers, ...response }: Pick<Response, 'headers' | 'arrayBuffer'>): Promise<SurfaceFrame | null> {
  if (Number(headers.get('content-length')) > sdk.SURFACE_FRAME_MAX_BYTES) return null;
  const mime = mimeOf(headers.get('content-type') ?? '');
  const [seq, width, height] = [sdk.SURFACE_SEQ_HEADER, sdk.SURFACE_WIDTH_HEADER, sdk.SURFACE_HEIGHT_HEADER].map(name => {
    const value = Number(headers.get(name));
    return Number.isInteger(value) && value > 0 ? value : 0;
  });
  if (!mime || !seq || !width || !height) return null;
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > sdk.SURFACE_FRAME_MAX_BYTES) return null;
  const title = (headers.get(sdk.SURFACE_TITLE_HEADER) ?? '').slice(0, sdk.SURFACE_TITLE_MAX);
  return { seq, serviceSeq: seq, width, height, mime, bytes, agentActive: headers.get(sdk.SURFACE_AGENT_ACTIVE_HEADER) === '1', ...(title && { title }) };
}
function transmit(viewer: Viewer, data: string | Buffer, binary: boolean) {
  if (viewer.ws.readyState !== 1) return;
  try { viewer.ws.send(data, { binary }); } catch { return; }
}
const send = (viewer: Viewer, message: SurfaceHostMessage) => transmit(viewer, JSON.stringify(message), false);
const refuse = (viewer: Viewer, code: string, message: string) => send(viewer, { type: 'error', code, message });
function shut(socket: Pick<WebSocket, 'close'>, ...args: Parameters<WebSocket['close']>) {
  try { socket.close(...args); } catch { return; }
}
const holder = ({ controller }: Session) => controller === 'none' || controller === 'agent' ? controller : 'user';
function deliver(session: Session, viewer: Viewer) {
  const { latest } = session;
  const meta = viewer.ws.readyState === 1 && nextFrame(latest, viewer);
  if (!meta || !latest) return;
  send(viewer, meta);
  transmit(viewer, latest.bytes, true);
}

export const createGuestSurfaceRuntime: typeof API.createGuestSurfaceRuntime = ({
  server, uiAuthController, isRequestOriginAllowed, rejectWebSocketUpgrade, persistPath, findGuest, idleStopMs,
  openServiceRequest = openGuestServiceRequest, holdService = holdGuestService, createViewerId = () => `viewer-${randomUUID()}`,
  setTimer = setTimeout, clearTimer = clearTimeout,
}) => {
  const sessions = new Map<string, Session>();
  const open = ({ guestId, guest }: Session, call: ServiceCall) => openServiceRequest({
    guestId, guestName: guest.name, packageRoot: guest.packageRoot, service: guest.service, granted: guest.capabilityGrants, persistPath, idleStopMs, ...call,
  });
  async function ask(session: Session, call: ServiceCall) {
    const { response, finished } = await open(session, { timeoutMs: quickMs, ...call });
    const text = await response.text().catch(() => '');
    finished();
    return { status: response.status, text };
  }
  function enqueue(session: Session, task: () => Promise<void>) {
    session.queue = session.queue.then(async () => { if (!session.ended) await task(); }).catch(ignore);
  }
  function calm(session: Session) {
    if (session.agentTimer) clearTimer(session.agentTimer);
    session.agentTimer = null;
  }
  function announce(session: Session) {
    const controller = holder(session);
    for (const viewer of session.viewers.values()) send(viewer, { type: 'control', controller, mine: session.controller === viewer.id });
    const body = JSON.stringify(controller === 'user' ? { controller, viewer: session.controller } : { controller });
    enqueue(session, async () => { await ask(session, { method: 'POST', path: sdk.SURFACE_CONTROL_PATH, body }); });
  }
  function control(session: Session, next: string) {
    if (session.controller === next) return;
    session.controller = next;
    calm(session);
    announce(session);
  }
  function release(session: Session) {
    session.handoffs++;
    control(session, 'none');
  }
  function halt(session: Session) {
    calm(session);
    session.pumpAbort?.abort();
    session.pumpAbort = null;
  }
  function forget(session: Session) {
    session.ended = true;
    sessions.delete(session.guestId);
    session.releaseHold?.();
    session.releaseHold = null;
  }
  function end(session: Session, reason: SurfaceEndReason) {
    if (session.ended) return;
    halt(session);
    forget(session);
    for (const viewer of session.viewers.values()) {
      send(viewer, { type: 'ended', reason });
      shut(viewer.ws, 1000, reason);
    }
    session.viewers.clear();
  }
  async function poll(session: Session, signal: AbortSignal, after: number) {
    const { response, finished } = await open(session, {
      method: 'GET', path: sdk.SURFACE_FRAME_PATH, query: { after: String(after), wait: String(sdk.SURFACE_FRAME_WAIT_MS) },
      accept: sdk.SURFACE_FRAME_MIMES.join(', '), timeoutMs: sdk.SURFACE_FRAME_WAIT_MS + quickMs, signal,
    });
    let frame: SurfaceFrame | null = null;
    if (response.status === 200) {
      frame = await readFrame({ headers: response.headers, arrayBuffer: () => response.arrayBuffer() }).catch(() => null);
    } else await response.arrayBuffer().catch(ignore);
    finished();
    return { idle: response.status === 204, frame };
  }
  async function pump(session: Session) {
    const { signal } = session.pumpAbort = new AbortController();
    while (!signal.aborted && session.viewers.size) {
      const after = session.latest?.seq ?? 0;
      let result: Awaited<ReturnType<typeof poll>>;
      try { result = await poll(session, signal, after); }
      catch (error) {
        const gone = error instanceof GuestServiceError && (error.code === 'DISABLED' || error.code === 'NO_SERVICE');
        if (!signal.aborted) end(session, gone ? 'extension-unavailable' : 'service-stopped');
        return;
      }
      if (result.idle) continue;
      const { frame } = result;
      if (signal.aborted) return;
      if (!frame) return end(session, 'service-stopped');
      frame.seq = Math.max(frame.seq, after + 1);
      session.latest = frame;
      for (const viewer of session.viewers.values()) deliver(session, viewer);
    }
  }
  async function input(session: Session, viewer: Viewer, events: InputEvents, handoff: number, seq: number) {
    const deliberate = events.some(event => event.type !== 'pointer' || event.action !== 'move' || event.buttons !== 0);
    const action = decide(session, viewer, deliberate, handoff);
    if (action === 'held') send(viewer, { type: 'control', controller: 'user', mine: false });
    if (action === 'held' || action === 'ignore') return;
    if (action === 'take') control(session, viewer.id);
    try {
      const { status } = await ask(session, { method: 'POST', path: sdk.SURFACE_INPUT_PATH, body: JSON.stringify({ events }),
        headers: { [sdk.SURFACE_VIEWER_HEADER]: viewer.id, [sdk.SURFACE_FRAME_SEQ_HEADER]: String(seq) } });
      if (status === 409) refuse(viewer, 'INPUT_STALE', 'The picture changed before this input arrived; it was not applied.');
      else if (status < 200 || status >= 300) refuse(viewer, 'INPUT_REJECTED', `The extension refused this input (HTTP ${status}).`);
    } catch (error) {
      refuse(viewer, 'INPUT_FAILED', error instanceof GuestServiceError ? error.message : 'The input could not be delivered.');
    }
  }
  async function resize(session: Session, viewer: Viewer, width: number, height: number) {
    if (session.controller !== viewer.id && holder(session) === 'user') return;
    const { status, text } = await ask(session, { method: 'POST', path: sdk.SURFACE_RESIZE_PATH, body: JSON.stringify({ width, height }) });
    const size = status === 200 ? surfaceResizeAnswerSchema.safeParse(json(text)).data : undefined;
    if (size) send(viewer, { type: 'resized', width: size.width, height: size.height });
  }
  async function copy(session: Session, viewer: Viewer, id: string) {
    if (session.controller !== viewer.id) return refuse(viewer, 'NOT_CONTROLLING', 'Take control of the surface to copy from it.');
    const answer = await ask(session, { method: 'GET', path: sdk.SURFACE_CLIPBOARD_PATH }).catch(() => null);
    const content = answer?.status === 200 ? surfaceClipboardAnswerSchema.safeParse(json(answer.text)).data : undefined;
    if (content) send(viewer, { type: 'clipboard', id, text: content.text });
    else refuse(viewer, 'CLIPBOARD_UNAVAILABLE', 'The extension did not provide clipboard text.');
  }
  function receive(session: Session, viewer: Viewer, raw: RawData) {
    const message = surfaceViewerMessageSchema.safeParse(json(String(asMessage(raw, false).data))).data;
    if (!message) return refuse(viewer, 'BAD_MESSAGE', 'Not a surface message.');
    if (message.type === 'ack' && message.seq === viewer.sentSeq) {
      viewer.awaitingAck = false;
      viewer.shownServiceSeq = viewer.sentServiceSeq;
      deliver(session, viewer);
    }
    if (message.type === 'input') {
      const { handoffs } = session;
      const { shownServiceSeq } = viewer;
      enqueue(session, () => input(session, viewer, message.events, handoffs, shownServiceSeq));
    }
    if (message.type === 'release' && session.controller === viewer.id) release(session);
    if (message.type === 'resize') enqueue(session, () => resize(session, viewer, message.width, message.height));
    if (message.type === 'clipboard-read') enqueue(session, () => copy(session, viewer, message.id));
  }
  function start(guestId: string, guest: SurfaceGuest) {
    const session: Session = {
      guestId, guest, viewers: new Map(), latest: null, controller: 'none', agentTimer: null, pumpAbort: null,
      releaseHold: holdService(guestId), ended: false, queue: Promise.resolve(), handoffs: 0,
    };
    sessions.set(guestId, session);
    return session;
  }
  function attach(guestId: string, guest: SurfaceGuest, ws: WebSocket) {
    const session = sessions.get(guestId) ?? start(guestId, guest);
    session.guest = guest;
    const viewer: Viewer = { id: createViewerId(), ws, sentSeq: 0, sentServiceSeq: 0, shownServiceSeq: 0, awaitingAck: false, gone: false };
    session.viewers.set(viewer.id, viewer);
    if (!session.pumpAbort) void pump(session);
    send(viewer, { type: 'hello', viewerId: viewer.id });
    send(viewer, { type: 'control', controller: holder(session), mine: false });
    deliver(session, viewer);
    ws.on('message', (raw, binary) => { if (!binary) receive(session, viewer, raw); });
    ws.on('error', () => shut(ws));
    ws.on('close', () => {
      viewer.gone = true;
      session.viewers.delete(viewer.id);
      if (session.ended) return;
      if (session.controller === viewer.id) release(session);
      if (session.viewers.size) return;
      halt(session);
      void session.queue.then(() => { if (!session.ended && !session.viewers.size) forget(session); });
    });
  }
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 262144 });
  async function refusal(req: IncomingMessage): Promise<[status: number, reason: string] | null> {
    const origin: [number, string] = [403, 'Invalid origin'];
    if (isOpaqueOriginRequest(req)) return origin;
    if (!needsSocketAuth(uiAuthController?.enabled, req)) {
      return await isPasswordlessSocketOriginAllowed(req, isRequestOriginAllowed) ? null : origin;
    }
    if (!await uiAuthController?.ensureSessionToken?.(req, null)) return [401, 'UI authentication required'];
    return await isRequestOriginAllowed(req) ? null : origin;
  }
  async function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const url = URL.parse(req.url || '/', 'http://localhost');
    const id = url && route.exec(url.pathname)?.[1];
    if (!id) return;
    try {
      const refused = await refusal(req);
      if (refused) return rejectWebSocketUpgrade(socket, ...refused);
      const guest = await findGuest(id).catch(() => null);
      if (!isSurfaceGuest(guest)) return rejectWebSocketUpgrade(socket, 404, 'No surface for this extension');
      sockets.handleUpgrade(req, socket, head, ws => attach(id, guest, ws));
    } catch { rejectWebSocketUpgrade(socket, 500, 'Upgrade failed'); }
  }
  server.on('upgrade', upgrade);
  return {
    userControls(id) {
      const session = sessions.get(id);
      return session !== undefined && holder(session) === 'user';
    },
    noteAgentActivity(id) {
      const session = sessions.get(id);
      if (!session || holder(session) === 'user') return;
      const first = session.controller !== 'agent';
      session.controller = 'agent';
      calm(session);
      session.agentTimer = setTimer(() => {
        session.agentTimer = null;
        if (session.controller === 'agent') control(session, 'none');
      }, sdk.SURFACE_AGENT_HOLD_MS);
      session.agentTimer.unref?.();
      if (first) announce(session);
    },
    endForGuest(id) {
      const session = sessions.get(id);
      if (session) end(session, 'extension-unavailable');
    },
    viewerHeaders(id, viewerId) {
      const session = sessions.get(id);
      const viewer = session?.viewers.get(viewerId);
      if (!session || !viewer) return null;
      return {
        [sdk.SURFACE_VIEWER_HEADER]: viewer.id,
        [sdk.SURFACE_VIEWER_CONTROLS_HEADER]: session.controller === viewer.id ? '1' : '0',
        [sdk.SURFACE_FRAME_SEQ_HEADER]: String(viewer.shownServiceSeq),
      };
    },
    sessionOf: id => sessions.get(id) ?? null,
    stop() {
      server.off('upgrade', upgrade);
      for (const session of [...sessions.values()]) end(session, 'host-shutdown');
      for (const client of sockets.clients ?? []) shut(client, 1001, 'server shutting down');
      sockets.close();
    },
  };
};
