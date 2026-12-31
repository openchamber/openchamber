import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { binding } from '../../native.js';
import type { BufferedSessionEvents } from '../../../contracts/lib/dictation/buffered-session.js';
import { appendPcmChunk, pcm16ToWav } from './audio.js';
export type { BufferedSessionEvents } from '../../../contracts/lib/dictation/buffered-session.js';

const commitSegment = binding<(session: BufferedTranscriptionSession, next: string) => string>('speech.commit');

export abstract class BufferedTranscriptionSession extends EventEmitter<BufferedSessionEvents> {
  requiredSampleRate = 16000;
  connected = false;
  segmentId: string = randomUUID();
  previousSegmentId: string | null = null;
  private chunks: Buffer[] = [];
  abstract connect(): Promise<void>;
  protected abstract transcribe(wav: Buffer): Promise<string>;

  appendPcm16(chunk: Buffer) {
    if (this.connected) appendPcmChunk(this.chunks, chunk);
    else this.emit('error', new Error('STT session not connected'));
  }

  commit() {
    if (!this.connected) {
      this.emit('error', new Error('STT session not connected'));
      return;
    }
    const audio = this.chunks;
    const segmentId = commitSegment(this, randomUUID());
    const deliver = async () => {
      try {
        const transcript = await this.transcribe(pcm16ToWav(audio, 16000));
        this.emit('transcript', { segmentId, transcript: transcript.trim(), isFinal: true });
      } catch (error) {
        this.emit('error', error instanceof Error ? error : new Error(String(error)));
      }
    };
    void deliver();
  }

  clear() { this.chunks = []; this.segmentId = randomUUID(); }
  close() { this.connected = false; this.chunks = []; }
}
