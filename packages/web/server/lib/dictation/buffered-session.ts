import { EventEmitter } from 'events';
import { randomUUID } from 'crypto';

import { pcm16ToWav } from './audio.js';

const SAMPLE_RATE = 16000;

export interface BufferedSessionEvents {
  committed: [payload: { segmentId: string; previousSegmentId: string | null }];
  transcript: [payload: { segmentId: string; transcript: string; isFinal: boolean }];
  error: [error: Error];
}

export abstract class BufferedTranscriptionSession extends EventEmitter<BufferedSessionEvents> {
  requiredSampleRate = SAMPLE_RATE;
  connected = false;
  segmentId: string = randomUUID();
  previousSegmentId: string | null = null;
  pcm16: Buffer = Buffer.alloc(0);

  abstract connect(): Promise<void>;
  protected abstract transcribe(wav: Buffer): Promise<string>;

  appendPcm16(chunk: Buffer) {
    if (!this.connected) {
      this.emit('error', new Error('STT session not connected'));
      return;
    }
    this.pcm16 = this.pcm16.length === 0 ? chunk : Buffer.concat([this.pcm16, chunk]);
  }

  commit() {
    if (!this.connected) {
      this.emit('error', new Error('STT session not connected'));
      return;
    }

    const committedId = this.segmentId;
    const previousSegmentId = this.previousSegmentId;
    const committedPcm16 = this.pcm16;
    this.previousSegmentId = committedId;
    this.segmentId = randomUUID();
    this.pcm16 = Buffer.alloc(0);
    this.emit('committed', { segmentId: committedId, previousSegmentId });

    void (async () => {
      try {
        const text = await this.transcribe(pcm16ToWav(committedPcm16, SAMPLE_RATE));
        this.emit('transcript', { segmentId: committedId, transcript: text.trim(), isFinal: true });
      } catch (err) {
        this.emit('error', err instanceof Error ? err : new Error(String(err)));
      }
    })();
  }

  clear() {
    this.pcm16 = Buffer.alloc(0);
    this.segmentId = randomUUID();
  }

  close() {
    this.connected = false;
    this.pcm16 = Buffer.alloc(0);
  }
}
