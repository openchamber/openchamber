import { isBoolean, isString } from '../shared/object-guards.js';
import { EventEmitter } from 'node:events';
import { binding } from '../../native.js';
import type { DictationSessionResult, StreamingTranscriptionSession } from '../../../contracts/lib/dictation/stream-manager.js';
import type { PendingTranscriptionSession as Pending } from '../../../contracts/lib/dictation/pending-session.js';

type Events = {
  committed: [payload: { segmentId: unknown }];
  transcript: [payload: { segmentId: unknown; transcript: unknown; isFinal: unknown }];
  error: [cause: unknown];
};
const enqueue = binding<(state: Pending, item: Pending['operations'][number]) => void>('speech.pending');
const drain = binding<(state: Pending) => void>('speech.drain');
const stop = binding<(state: Pending) => void>('speech.close');

class PendingSessionError extends Error {
  retryable: boolean;
  reasonCode?: string;
  constructor(message: string, retryable: boolean, reason?: string) {
    super(message);
    this.name = 'PendingSessionError';
    this.retryable = retryable;
    if (reason) this.reasonCode = reason;
  }
}

export class PendingTranscriptionSession extends EventEmitter<Events> {
  requiredSampleRate = 16000;
  startupTimeoutMs = 60000;
  session: StreamingTranscriptionSession | null = null;
  closed = false;
  operations: Pending['operations'] = [];
  constructor({ connect }: ConstructorParameters<typeof Pending>[0]) {
    super();
    const begin = async () => {
      try { return await connect(); }
      catch (error) { return { error: String(error), retryable: true }; }
    };
    const connection = begin();
    setImmediate(() => { void this.initialize(connection); });
  }
  async initialize(connection: Promise<DictationSessionResult>) {
    const result: DictationSessionResult = await connection.catch(error => ({ error: String(error), retryable: true }));
    if (this.closed) return this.closeLateSession(result);
    this.startupTimeoutMs = 0;
    const session = result?.session;
    if (!result || result.error || !session || session.requiredSampleRate !== this.requiredSampleRate) {
      this.closeLateSession(result);
      this.operations = [];
      if (!result || result.error) {
        this.emit('error', new PendingSessionError(String(result?.error || 'Dictation STT not configured'),
          isBoolean(result?.retryable) ? result.retryable : true,
          isString(result?.reasonCode) ? result.reasonCode : undefined));
      } else if (!session) this.emit('error', new TypeError("Cannot read properties of undefined (reading 'on')"));
      else this.emit('error', new PendingSessionError(`Local speech model needs ${session.requiredSampleRate} Hz audio, but the stream was started at ${this.requiredSampleRate} Hz`, false, 'stt_unavailable'));
      return;
    }
    this.session = session;
    session.on('committed', ({ segmentId }) => { if (!this.closed) this.emit('committed', { segmentId }); });
    session.on('transcript', ({ segmentId, transcript, isFinal }) => {
      if (!this.closed) this.emit('transcript', { segmentId, transcript, isFinal });
    });
    session.on('error', error => { if (!this.closed) this.emit('error', error); });
    drain(this);
  }
  closeLateSession(result: DictationSessionResult | null | undefined) {
    try { result?.session?.close(); } catch { return; }
  }
  appendPcm16(audio: Buffer) { enqueue(this, { type: 'append', audio }); }
  clear() { enqueue(this, { type: 'clear' }); }
  commit() { enqueue(this, { type: 'commit' }); }
  close() { stop(this); }
}
