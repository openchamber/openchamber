import { fork, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { binding } from '../../../native.js';
import { applySherpaLoaderEnv } from './sherpa-loader.js';
import {
  committedPayloadSchema, createSessionResultSchema, pronunciationSchema, responseHeadSchema,
  synthesizeResultSchema, transcriptPayloadSchema, workerMessageSchema, type WorkerMessage,
} from './worker-protocol.js';
import type { DictationWorkerClient as Client, LocalModelConfig } from '../../../../contracts/lib/dictation/local/worker-client.js';
export type { LocalModelConfig };

type Input = Parameters<Client['sendRequest']>[0];
type Pending = Client['pendingRequests'] extends Map<string, infer T> ? T : never;
const settle = binding<(client: DictationWorkerClient, id: string, clear: typeof clearTimeout) => Pending | undefined>('speechLocal.settle');
const attempt = (run: () => void) => { try { run(); } catch { return; } };

export class DictationWorkerClient {
  requestTimeoutMs: number;
  idleTtlMs: number;
  pendingRequests = new Map<string, Pending>();
  sessionEmitters = new Map<string, EventEmitter>();
  worker: ChildProcess | null = null;
  stderrTail = '';
  inFlightRequests = 0;
  idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor({ requestTimeoutMs = 30000, idleTtlMs = 300000 } = {}) {
    this.requestTimeoutMs = requestTimeoutMs;
    this.idleTtlMs = idleTtlMs;
  }
  async pronounceEnglish(text: string) {
    return pronunciationSchema.parse(await this.sendRequest({ type: 'tts.english', text }));
  }
  async synthesizeSpeech(params: Parameters<Client['synthesizeSpeech']>[0]) {
    const result = await this.sendRequest({ type: 'tts.synthesize', ...params }, { timeoutMs: 120000 });
    const parsed = synthesizeResultSchema.safeParse(result);
    if (!parsed.success) throw new Error('Dictation worker answered tts.synthesize with a malformed result');
    const { audio, format } = parsed.data;
    return { audio: Buffer.isBuffer(audio) ? audio : Buffer.from(audio), format: format || 'audio/wav' };
  }
  async createSession({ modelDir, modelId, language, vocabulary }: LocalModelConfig, emitter: EventEmitter) {
    const sessionId = randomUUID();
    try {
      const request = this.sendRequest({ type: 'session.create', sessionId, modelDir, modelId, language, vocabulary });
      this.sessionEmitters.set(sessionId, emitter);
      return { sessionId, requiredSampleRate: createSessionResultSchema.parse(await request)?.requiredSampleRate ?? 16000 };
    } catch (error) {
      this.sessionEmitters.delete(sessionId);
      this.scheduleIdleShutdownIfReady();
      throw error;
    }
  }
  private notify(input: Extract<Input, { sessionId: string }>) {
    if (this.sessionWorker()) void this.sendRequest(input, { timeoutMs: 0 }).catch(error => this.emitSessionError(input.sessionId, error));
  }
  appendSessionAudio(sessionId: string, audio: Buffer) { this.notify({ type: 'session.append', sessionId, audio }); }
  commitSession(sessionId: string) { this.notify({ type: 'session.commit', sessionId }); }
  clearSession(sessionId: string) { this.notify({ type: 'session.clear', sessionId }); }
  closeSession(sessionId: string) {
    this.sessionEmitters.delete(sessionId);
    if (this.liveWorker()) void this.sendRequest({ type: 'session.close', sessionId }, { timeoutMs: 0 }).catch(() => undefined);
    this.scheduleIdleShutdownIfReady();
  }
  shutdown() {
    this.clearIdleTimer();
    this.rejectAllPending(new Error('Dictation worker shut down'));
    this.sessionEmitters.clear();
    const worker = this.worker;
    this.worker = null;
    if (worker && !worker.killed) {
      attempt(() => { if (worker.connected) worker.disconnect(); });
      attempt(() => { worker.kill(); });
    }
  }
  sendRequest(input: Input, { timeoutMs = this.requestTimeoutMs } = {}) {
    const worker = this.ensureWorker();
    const requestId = randomUUID();
    this.inFlightRequests++;
    this.clearIdleTimer();
    return new Promise<unknown>((resolve, reject) => {
      const fail = (error: Error) => settle(this, requestId, clearTimeout)?.reject(error);
      const timeout = timeoutMs > 0 ? setTimeout(() => fail(new Error(`Dictation worker request timed out: ${input.type}`)), timeoutMs) : undefined;
      this.pendingRequests.set(requestId, { timeout, resolve, reject });
      try { worker.send({ ...input, requestId }, error => { if (error) fail(error); }); }
      catch (error) { fail(error instanceof Error ? error : new Error(String(error))); }
    });
  }
  liveWorker() { return this.worker?.connected && !this.worker.killed ? this.worker : null; }
  sessionWorker() {
    const active = this.liveWorker();
    if (!active && this.worker) this.handleWorkerExit(this.worker, null, null);
    return active;
  }
  ensureWorker() {
    const active = this.sessionWorker();
    if (active) return active;
    const env = { ...process.env };
    applySherpaLoaderEnv(env);
    const options = { env, windowsHide: true, serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'] } as const;
    const worker = fork(new URL('./worker-process.js', import.meta.url), [], { ...options, stdio: [...options.stdio] });
    this.worker = worker;
    this.stderrTail = '';
    worker.stderr?.on('data', chunk => {
      if (this.worker === worker) this.stderrTail = (this.stderrTail + String(chunk)).slice(-2000);
    });
    worker.on('message', raw => { if (this.worker === worker) this.handleWorkerMessage(raw); });
    worker.on('close', (code, signal) => this.handleWorkerExit(worker, code, signal));
    return worker;
  }
  handleWorkerMessage(raw: unknown) {
    const message = workerMessageSchema.safeParse(raw);
    if (message.success) return this.dispatchWorkerMessage(message.data);
    const { requestId } = responseHeadSchema.parse(raw);
    if (requestId !== undefined && this.pendingRequests.has(requestId)) {
      this.dispatchWorkerMessage({ type: 'response', requestId, ok: false, error: 'Dictation worker sent a malformed response' });
    }
  }
  dispatchWorkerMessage(message: WorkerMessage) {
    if (message.type === 'response') {
      const entry = settle(this, message.requestId, clearTimeout);
      if (message.ok) entry?.resolve(message.result);
      else entry?.reject(new Error(message.error || 'Dictation worker request failed'));
      return;
    }
    const emitter = this.sessionEmitters.get(message.sessionId);
    if (!emitter) return;
    if (message.type === 'session.error') {
      emitter.emit('error', new Error(message.error));
      return;
    }
    const committed = message.type === 'session.committed';
    const payload = (committed ? committedPayloadSchema : transcriptPayloadSchema).safeParse(message.payload);
    if (payload.success) emitter.emit(committed ? 'committed' : 'transcript', payload.data);
    else emitter.emit('error', new Error(`Dictation worker sent a malformed ${committed ? 'committed segment' : 'transcript'}`));
  }
  handleWorkerExit(worker: ChildProcess, code: number | null, signal: NodeJS.Signals | null) {
    if (this.worker !== worker) return;
    const tail = this.stderrTail.trim().slice(-500);
    const error = new Error(`Dictation worker exited (code ${code}${signal ? `, signal ${signal}` : ''}).${tail ? ` Last stderr: ${tail}` : ''}`);
    this.worker = null;
    this.clearIdleTimer();
    this.rejectAllPending(error);
    for (const id of this.sessionEmitters.keys()) this.emitSessionError(id, error);
    this.sessionEmitters.clear();
    this.inFlightRequests = 0;
  }
  rejectAllPending(error: Error) {
    for (const [id, request] of this.pendingRequests) {
      clearTimeout(request.timeout);
      request.reject(error);
      this.pendingRequests.delete(id);
    }
  }
  emitSessionError(sessionId: string, error: unknown) {
    const emitter = this.sessionEmitters.get(sessionId);
    if (emitter?.listenerCount('error')) emitter.emit('error', error instanceof Error ? error : new Error(String(error)));
  }
  scheduleIdleShutdownIfReady() {
    if (!this.worker || this.inFlightRequests > 0 || this.sessionEmitters.size) return;
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      if (!this.inFlightRequests && !this.sessionEmitters.size) this.shutdown();
    }, this.idleTtlMs);
  }
  clearIdleTimer() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}

export class WorkerBackedTranscriptionSession extends EventEmitter {
  connectedSessionId: string | null = null;
  connecting: Promise<void> | null = null;
  requiredSampleRate = 16000;
  client: DictationWorkerClient;
  modelConfig: LocalModelConfig;
  constructor(client: DictationWorkerClient, modelConfig: LocalModelConfig) {
    super();
    this.client = client;
    this.modelConfig = modelConfig;
  }
  async connect() {
    if (this.connectedSessionId) return;
    this.connecting ??= this.client.createSession(this.modelConfig, this).then(({ sessionId, requiredSampleRate }) => {
      this.connectedSessionId = sessionId;
      this.requiredSampleRate = requiredSampleRate;
    }).finally(() => { this.connecting = null; });
    await this.connecting;
  }
  appendPcm16(chunk: Buffer) {
    if (this.connectedSessionId) this.client.appendSessionAudio(this.connectedSessionId, chunk);
    else this.emit('error', new Error('Local STT session not connected'));
  }
  commit() {
    if (this.connectedSessionId) this.client.commitSession(this.connectedSessionId);
    else this.emit('error', new Error('Local STT session not connected'));
  }
  clear() { if (this.connectedSessionId) this.client.clearSession(this.connectedSessionId); }
  close() {
    const id = this.connectedSessionId;
    this.connectedSessionId = null;
    if (id) this.client.closeSession(id);
  }
}
