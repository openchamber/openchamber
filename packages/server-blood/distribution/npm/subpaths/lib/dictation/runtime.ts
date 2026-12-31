import { isRecord as record, isString, isNumber } from '../shared/object-guards.js';
import type { DictationStreamMessage } from './stream-manager.js';
import { WebSocketServer } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { WebSocket, WebSocketServer as SocketServer } from '../shared/websocket-contracts.js';
import { binding } from '../../native.js';
import { DictationStreamManager } from './stream-manager.js';
import { createDictationService, languageVoicesSchema } from './service.js';
import { createTranscriptCorrector } from './transcript-correction.js';
import { isOpaqueOriginRequest, isPasswordlessSocketOriginAllowed, needsSocketAuth } from '../security/request-security.js';
import { trackRequestClientConnection } from '../client-auth/client-connections.js';
import type { DictationRuntimeDependencies } from '../../../contracts/lib/dictation/runtime.js';
export type { DictationRuntimeDependencies } from '../../../contracts/lib/dictation/runtime.js';

type ReadinessFailure = { error: string; retryable: boolean; reasonCode?: string };
const string = (value: Parameters<typeof isString>[0]) => isString(value) ? value : undefined;
const number = (value: Parameters<typeof isNumber>[0]) => isNumber(value) ? value : undefined;
const detail = (error: Parameters<typeof record>[0], fallback: string) => record(error) && error.message || fallback;
function send(socket: WebSocket, message: { type: 'ready'; opencodeVoice: true } | ({ type: string } & DictationStreamMessage['payload'])) {
  if (socket.readyState !== 1) return;
  try { socket.send(JSON.stringify(message)); } catch { return; }
}
function registerHttp({ app, express }: DictationRuntimeDependencies, service: ReturnType<typeof createDictationService>) {
  app.post('/api/dictation/tts/speak', express.json({ limit: '1mb' }), async (req, res) => {
    try {
      const body = record(req.body) ? req.body : {};
      const text = string(body.text)?.trim();
      if (!text) return res.status(400).json({ error: 'Text is required' });
      const result = await service.synthesizeSpeech({ text, model: string(body.model),
        speakerId: Number.isInteger(body.speakerId) ? number(body.speakerId) : undefined,
        speed: number(body.speed), pitch: number(body.pitch), language: body.language === 'auto' ? 'auto' : undefined,
        languageSample: string(body.languageSample)?.slice(0, 4000), languageVoices: languageVoicesSchema.safeParse(body.languageVoices).data });
      if (result.error) {
        const failure: ReadinessFailure = { error: result.error, retryable: result.retryable !== false };
        if (result.reasonCode) failure.reasonCode = result.reasonCode;
        return res.status(503).json(failure);
      }
      res.setHeader('Content-Type', result.format || 'audio/wav');
      if (result.modelId !== undefined) res.setHeader('X-Speech-Model', result.modelId);
      if (result.language) res.setHeader('X-Speech-Language', result.language);
      res.send(result.audio);
    } catch (error) { res.status(500).json({ error: detail(error, 'Failed to synthesize speech') }); }
  });
  app.get('/api/dictation/status', async (req, res) => {
    try { res.json(await service.getStatus({ provider: string(req.query.provider), localModel: string(req.query.localModel) })); }
    catch (error) { res.status(500).json({ error: detail(error, 'Failed to read dictation status') }); }
  });
  app.post('/api/dictation/models/:modelId/download', express.json({ limit: '1kb' }), async (req, res) => {
    try {
      const result = await service.requestModelDownload(req.params.modelId, record(req.body) ? string(req.body.acceptedLicense) : undefined);
      if (!result.ok) return res.status(400).json({ error: result.error });
      res.json(result);
    } catch (error) { res.status(500).json({ error: detail(error, 'Failed to start model download') }); }
  });
  app.delete('/api/dictation/models/:modelId', async (req, res) => {
    try {
      const result = await service.deleteModel(req.params.modelId);
      if (!result.ok) return res.status(400).json({ error: result.error });
      res.json(result);
    } catch (error) { res.status(500).json({ error: detail(error, 'Failed to delete model') }); }
  });
}

export function createDictationRuntime(deps: DictationRuntimeDependencies) {
  const { server, uiAuthController, isRequestOriginAllowed, rejectWebSocketUpgrade } = deps;
  const service = deps.service ?? createDictationService({ modelsDir: deps.modelsDir });
  registerHttp(deps, service);
  const sockets: SocketServer = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
  const owners = new Map<string, WebSocket>();
  const detached = new Map<string, ReturnType<typeof setTimeout>>();
  const finals = new Map<string, { text: string; at: number; timer: ReturnType<typeof setTimeout> }>();
  function clearDetach(id: string) {
    clearTimeout(detached.get(id));
    detached.delete(id);
  }
  function forget(id: string) {
    clearDetach(id);
    owners.delete(id);
    clearTimeout(finals.get(id)?.timer);
    finals.delete(id);
  }
  const manager = new DictationStreamManager({
    createSttSession: options => service.createSttSession(options),
    correctTranscript: createTranscriptCorrector({ generate: async input => (await import('../small-model/index.js')).generateSmallModelText({
      ...input, directory: undefined, maxOutputTokens: undefined, model: undefined, preferredModelID: undefined,
      preferredProviderID: undefined, responseSchema: undefined, variant: undefined,
    }) }),
    emit({ type, payload }) {
      const id = payload.dictationId;
      const socket = owners.get(id);
      if (socket) send(socket, { type, ...payload });
      if (type === 'error' && payload.reasonCode === 'stream_released') owners.delete(id);
      if (type === 'final' && 'text' in payload) {
        forget(id);
        const timer = setTimeout(() => finals.delete(id), 30000);
        timer.unref?.();
        finals.set(id, { text: payload.text, at: Date.now(), timer });
      }
    },
  });
  const context = { manager, owners, send, forget,
    attach(id: string, socket: WebSocket) { clearDetach(id); owners.set(id, socket); },
    cached(id: string) {
      const entry = finals.get(id);
      if (!entry || Date.now() - entry.at > 30000) return null;
      return entry.text;
    },
  };
  const dispatch = binding<(message: Parameters<typeof record>[0], socket: WebSocket, ctx: typeof context) => void>('speech.wire');
  sockets.on('connection', socket => {
    send(socket, { type: 'ready', opencodeVoice: true });
    const heartbeat = setInterval(() => {
      try { if (socket.readyState === 1) socket.ping(); } catch { return; }
    }, 30000);
    socket.on('message', (raw, binary) => {
      if (binary) return;
      let message: unknown;
      try { message = JSON.parse(raw.toString('utf8')); } catch { return; }
      dispatch(message, socket, context);
    });
    socket.on('close', () => {
      clearInterval(heartbeat);
      for (const [id, owner] of owners) {
        if (owner !== socket) continue;
        owners.delete(id);
        const timer = setTimeout(() => { detached.delete(id); manager.cleanupStream(id); }, 30000);
        timer.unref?.();
        detached.set(id, timer);
      }
    });
    socket.on('error', () => undefined);
  });
  async function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const pathname = URL.parse(String(req.url), 'http://localhost')?.pathname ?? req.url?.split('?')[0];
    if (pathname !== '/api/dictation/ws') return;
    const deny = () => rejectWebSocketUpgrade(socket, 403, 'Invalid origin');
    try {
      if (isOpaqueOriginRequest(req)) return deny();
      if (needsSocketAuth(uiAuthController?.enabled, req)) {
        if (!await uiAuthController?.ensureSessionToken?.(req, null)) return rejectWebSocketUpgrade(socket, 401, 'UI authentication required');
        if (!await isRequestOriginAllowed(req)) return deny();
      } else if (!await isPasswordlessSocketOriginAllowed(req, isRequestOriginAllowed)) return deny();
      sockets.handleUpgrade(req, socket, head, client => {
        client.once('close', trackRequestClientConnection(req, () => client.terminate()));
        sockets.emit('connection', client, req);
      });
    } catch { rejectWebSocketUpgrade(socket, 500, 'Upgrade failed'); }
  }
  const handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => { void upgrade(req, socket, head); };
  server.on('upgrade', handleUpgrade);
  return { stop() {
    server.off('upgrade', handleUpgrade);
    if (!sockets.clients) throw new TypeError('wsServer.clients is not iterable');
    for (const client of sockets.clients) {
      try { client.close(1001, 'server shutting down'); } catch { continue; }
    }
    try { sockets.close(); } catch { void 0; }
    for (const id of detached.keys()) clearDetach(id);
    for (const id of finals.keys()) forget(id);
    owners.clear();
    manager.cleanupAll();
    service.shutdown();
  } };
}
