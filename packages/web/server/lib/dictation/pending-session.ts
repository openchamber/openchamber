import { EventEmitter } from 'events';
import { z } from 'zod';

import type { DictationSessionResult, StreamingTranscriptionSession } from './stream-manager.js';

type PendingOperation =
  | { type: 'append'; audio: Buffer }
  | { type: 'clear' }
  | { type: 'commit' };

type PendingSessionEvents = {
  committed: [payload: { segmentId: unknown }];
  transcript: [payload: { segmentId: unknown; transcript: unknown; isFinal: unknown }];
  error: [cause: unknown];
};

const DEFAULT_LOCAL_SAMPLE_RATE = 16000;
const DEFAULT_STARTUP_TIMEOUT_MS = 60000;
const errorMessageSchema = z.string();
const retryableSchema = z.boolean();
const reasonCodeSchema = z.string();

class PendingSessionError extends Error {
  retryable: boolean;
  reasonCode?: string;

  constructor(message: string, retryable: boolean, reasonCode?: string) {
    super(message);
    this.name = 'PendingSessionError';
    this.retryable = retryable;
    if (reasonCode) {
      this.reasonCode = reasonCode;
    }
  }
}

export class PendingTranscriptionSession extends EventEmitter<PendingSessionEvents> {
  declare connectTask: () => Promise<DictationSessionResult>;
  declare requiredSampleRate: number;
  declare startupTimeoutMs: number;
  declare session: StreamingTranscriptionSession | null;
  declare closed: boolean;
  declare operations: PendingOperation[];

  constructor(options: {
    connect: () => Promise<DictationSessionResult>;
    requiredSampleRate?: number;
    startupTimeoutMs?: number;
  }) {
    super();
    this.connectTask = options.connect;
    this.requiredSampleRate = options.requiredSampleRate ?? DEFAULT_LOCAL_SAMPLE_RATE;
    this.startupTimeoutMs = options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
    this.session = null;
    this.closed = false;
    this.operations = [];
    let connection: Promise<DictationSessionResult>;
    try {
      connection = Promise.resolve(this.connectTask());
    } catch (error) {
      connection = Promise.resolve({ error: String(error), retryable: true });
    }
    setImmediate(() => {
      void this.initialize(connection);
    });
  }

  async initialize(connection: Promise<DictationSessionResult>) {
    let result: DictationSessionResult | null | undefined;
    try {
      result = await connection;
    } catch (error) {
      result = { error: String(error), retryable: true };
    }
    if (this.closed) {
      this.closeLateSession(result);
      return;
    }
    this.startupTimeoutMs = 0;
    if (!result || result.error) {
      this.closeLateSession(result);
      this.operations = [];
      const parsed = errorMessageSchema.safeParse(result?.error);
      const message = parsed.success ? parsed.data : result?.error ? String(result.error) : 'Dictation STT not configured';
      const retryable = retryableSchema.safeParse(result?.retryable);
      const reasonCode = reasonCodeSchema.safeParse(result?.reasonCode);
      this.emit(
        'error',
        new PendingSessionError(
          message,
          retryable.success ? retryable.data : true,
          reasonCode.success ? reasonCode.data : undefined,
        ),
      );
      return;
    }
    const session = result.session;
    if (session === undefined) {
      this.operations = [];
      this.emit('error', new TypeError("Cannot read properties of undefined (reading 'on')"));
      return;
    }
    if (session.requiredSampleRate !== this.requiredSampleRate) {
      this.closeLateSession(result);
      this.operations = [];
      this.emit(
        'error',
        new PendingSessionError(
          `Local speech model needs ${session.requiredSampleRate} Hz audio, but the stream was started at ${this.requiredSampleRate} Hz`,
          false,
          'stt_unavailable',
        ),
      );
      return;
    }
    this.session = session;
    session.on('committed', ({ segmentId }) => {
      if (!this.closed) {
        this.emit('committed', { segmentId });
      }
    });
    session.on('transcript', ({ segmentId, transcript, isFinal }) => {
      if (!this.closed) {
        this.emit('transcript', { segmentId, transcript, isFinal });
      }
    });
    session.on('error', (error) => {
      if (!this.closed) {
        this.emit('error', error);
      }
    });
    const operations = this.operations;
    this.operations = [];
    for (const operation of operations) {
      if (this.closed) {
        break;
      }
      if (operation.type === 'append') {
        session.appendPcm16(operation.audio);
      } else if (operation.type === 'commit') {
        session.commit();
      } else {
        session.clear();
      }
    }
  }

  closeLateSession(result: DictationSessionResult | null | undefined) {
    try {
      result?.session?.close();
    } catch {
      void 0;
    }
  }

  appendPcm16(audio: Buffer) {
    if (this.closed) {
      return;
    }
    if (this.session) {
      this.session.appendPcm16(audio);
      return;
    }
    this.operations.push({ type: 'append', audio });
  }

  commit() {
    if (this.closed) {
      return;
    }
    if (this.session) {
      this.session.commit();
      return;
    }
    this.operations.push({ type: 'commit' });
  }

  clear() {
    if (this.closed) {
      return;
    }
    if (this.session) {
      this.session.clear();
      return;
    }
    this.operations.push({ type: 'clear' });
  }

  close() {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.operations = [];
    const session = this.session;
    this.session = null;
    session?.close();
  }
}
