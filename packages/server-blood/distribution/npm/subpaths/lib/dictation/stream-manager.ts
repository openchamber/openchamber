import type { DictationSessionResult, DictationStreamMessage } from './stream-manager.js';
import { isRecord } from '../shared/object-guards.js';
import { z } from 'zod';
import { binding } from '../../native.js';
import { Pcm16MonoResampler, parsePcmRateFromFormat, pcm16leFrameRms, pcm16lePeakAbs } from './audio.js';
import { resumeOptionsOf, sameResumeOptions } from './stream-resume-options.js';
import type { DictationStartOptions, DictationStreamManagerOptions as Options, DictationStreamState as State, StreamingTranscriptionSession } from '../../../contracts/lib/dictation/stream-manager.js';
export type { DictationStartOptions, StreamingTranscriptionSession, DictationSessionResult, DictationStreamMessage, DictationStreamManagerOptions, DictationStreamState } from '../../../contracts/lib/dictation/stream-manager.js';

const cut = binding<(state: State, frames: number[], size: number) => number | null>('speech.cut');
const segment = binding<(state: State, chunk: Buffer | null, receiver: DictationStreamManager | typeof pcm16lePeakAbs) => void>('speech.segment');
const ready = binding<{
  (state: State, seal: true): boolean | undefined;
  (state: State, seal: false): string | undefined;
}>('speech.ready');
const timeout = binding<(state: State, base: number) => number>('speech.timeout');
const event = binding<{
  (state: State, id: Parameters<State['finalTranscriptSegmentIds']['add']>[0], commit: true): void;
  (state: State, id: Parameters<State['finalTranscriptSegmentIds']['add']>[0], commit: false, text: Parameters<State['transcriptsBySegmentId']['set']>[1], final: Parameters<typeof details.safeParse>[0]): string;
}>('speech.event');
const details = z.object({ retryable: z.boolean().optional(), reasonCode: z.string().optional() });
const message = (error: DictationSessionResult['error']) => (isRecord(error) && error.message) || String(error);
function close(session?: StreamingTranscriptionSession) {
  try { session?.close(); } catch { return; }
}

export class DictationStreamManager {
  emit: Options['emit'];
  createSttSession: Options['createSttSession'];
  correctTranscript: NonNullable<Options['correctTranscript']> | null;
  finalTimeoutMs: number;
  idleReleaseMs: number;
  segmentMinSeconds: number | undefined;
  segmentMaxSeconds: number | undefined;
  streams = new Map<string, State>();
  starting = new Map<string, { format: string; resumeOptions: ReturnType<typeof resumeOptionsOf> }>();
  constructor(options: Options) {
    this.emit = options.emit;
    this.createSttSession = options.createSttSession;
    this.correctTranscript = options.correctTranscript ?? null;
    this.finalTimeoutMs = options.finalTimeoutMs ?? 10000;
    this.idleReleaseMs = options.idleReleaseMs ?? 300000;
    this.segmentMinSeconds = options.segmentMinSeconds;
    this.segmentMaxSeconds = options.segmentMaxSeconds;
  }
  cleanupAll() {
    for (const id of new Set([...this.streams.keys(), ...this.starting.keys()])) this.cleanupStream(id);
  }
  cleanupStream(id: string) {
    this.starting.delete(id);
    const state = this.streams.get(id);
    if (!state) return;
    clearTimeout(state.idleTimer);
    if (state.finalTimeout) clearTimeout(state.finalTimeout);
    close(state.stt);
    this.streams.delete(id);
  }
  handleCancel(id: string) { this.cleanupStream(id); }
  releaseIdleStream(id: string) {
    if (!this.streams.get(id)?.finishRequested) this.failAndCleanupStream(id, 'Dictation stream received no audio and was released', true, 'stream_released');
  }
  emitAck(dictationId: string, ackSeq: number) { this.emit({ type: 'ack', payload: { dictationId, ackSeq } }); }
  failStream(dictationId: string, error: DictationSessionResult['error'], retryable: boolean, reasonCode?: string) {
    const payload: Extract<DictationStreamMessage, { type: 'error' }>['payload'] = { dictationId, error, retryable };
    if (reasonCode) payload.reasonCode = reasonCode;
    this.emit({ type: 'error', payload });
  }
  failAndCleanupStream(id: string, error: DictationSessionResult['error'], retryable: boolean, reasonCode?: string) {
    this.failStream(id, error, retryable, reasonCode);
    this.cleanupStream(id);
  }
  resumeStream(id: string, format: string, options: DictationStartOptions) {
    const state = this.streams.get(id);
    if (!state || state.inputFormat !== format || !sameResumeOptions(state.resumeOptions, resumeOptionsOf(options))) return false;
    state.idleTimer.refresh();
    this.emitAck(id, state.ackSeq);
    return true;
  }
  async handleStart(dictationId: string, format: string, options: DictationStartOptions = {}) {
    if (this.resumeStream(dictationId, format, options)) return;
    const attempt = { format, resumeOptions: resumeOptionsOf(options) };
    const current = this.starting.get(dictationId);
    if (current?.format === format && sameResumeOptions(current.resumeOptions, attempt.resumeOptions)) return;
    this.cleanupStream(dictationId);
    this.starting.set(dictationId, attempt);
    let result;
    try { result = await this.createSttSession(options); }
    catch (error) {
      if (this.starting.get(dictationId) === attempt) {
        this.starting.delete(dictationId);
        this.failStream(dictationId, message(error), true);
      }
      return;
    }
    if (this.starting.get(dictationId) !== attempt) return close(result?.session);
    this.starting.delete(dictationId);
    if (!result || result.error) return this.failStream(dictationId, result?.error || 'Dictation STT not configured', Boolean(result?.retryable), result?.reasonCode);
    const stt = result.session;
    if (!stt) throw new TypeError("Cannot read properties of undefined (reading 'on')");
    const active = () => {
      const state = this.streams.get(dictationId);
      return state?.stt === stt ? state : undefined;
    };
    stt.on('committed', ({ segmentId }) => {
      const state = active();
      if (!state) return;
      event(state, segmentId, true);
      this.maybeFinalizeStream(dictationId);
    });
    stt.on('transcript', ({ segmentId, transcript, isFinal }) => {
      const state = active();
      if (!state) return;
      const text = event(state, segmentId, false, transcript, isFinal);
      this.emit({ type: 'partial', payload: { dictationId, text } });
      this.maybeSealStreamFinish(dictationId);
      this.maybeFinalizeStream(dictationId);
    });
    stt.on('error', error => {
      if (!active()) return;
      const info = details.safeParse(error).data;
      this.failAndCleanupStream(dictationId, message(error), info?.retryable ?? true, info?.reasonCode);
    });
    const inputRate = parsePcmRateFromFormat(format) ?? 16000;
    const outputRate = stt.requiredSampleRate;
    const remote = attempt.resumeOptions.provider !== 'local';
    const bytes = (seconds: number) => seconds > 0 ? Math.max(1, Math.round(seconds * outputRate * 2)) : 0;
    this.streams.set(dictationId, {
      inputFormat: format, resumeOptions: attempt.resumeOptions, stt, outputRate,
      resampler: inputRate === outputRate ? null : new Pcm16MonoResampler({ inputRate, outputRate }),
      receivedChunks: new Map(), nextSeqToForward: 0, ackSeq: -1,
      segmentMinBytes: bytes(this.segmentMinSeconds ?? (remote ? 60 : 15)),
      segmentMaxBytes: bytes(this.segmentMaxSeconds ?? (remote ? 120 : 25)),
      pauseFrameSamples: Math.max(1, Math.round(outputRate / 20)), recentChunkFloors: [], loudestRms: 0,
      quietRunFrames: 0, bytesSinceCommit: 0, peakSinceCommit: 0, committedSegmentIds: [],
      transcriptsBySegmentId: new Map(), finalTranscriptSegmentIds: new Set(), pendingCommits: 0,
      pendingCommitBytes: [], pendingAudioBySegmentId: new Map(), finishRequested: false, finishSealed: false,
      finalSeq: null, finalTimeout: null, idleTimer: setTimeout(() => this.releaseIdleStream(dictationId), this.idleReleaseMs),
      correction: options.correct === true && this.correctTranscript ? { language: options.language } : null, correcting: false,
    });
    this.emitAck(dictationId, -1);
  }
  handleChunk({ dictationId, seq, audioBase64 }: { dictationId: string; seq: number; audioBase64: string }) {
    const state = this.streams.get(dictationId);
    if (!state) return this.failStream(dictationId, 'Dictation stream not started', true, 'stream_released');
    state.idleTimer.refresh();
    if (!Number.isInteger(seq) || seq < 0) return;
    if (seq < state.nextSeqToForward) return this.emitAck(dictationId, state.ackSeq);
    const chunks = state.receivedChunks;
    if (!chunks.has(seq)) {
      let audio;
      try { audio = Buffer.from(audioBase64, 'base64'); } catch { return; }
      chunks.set(seq, audio.length % 2 ? audio.subarray(0, -1) : audio);
    }
    while (chunks.has(state.nextSeqToForward)) {
      const next = chunks.get(state.nextSeqToForward);
      if (!next) throw new TypeError("Cannot read properties of undefined (reading 'length')");
      chunks.delete(state.nextSeqToForward);
      const pcm = state.resampler?.processChunk(next) ?? next;
      try { if (pcm.length) this.forwardAudio(state, pcm); }
      catch (error) { return this.failAndCleanupStream(dictationId, message(error), true); }
      state.ackSeq = state.nextSeqToForward++;
    }
    this.emitAck(dictationId, state.ackSeq);
    this.maybeSealStreamFinish(dictationId);
    this.maybeFinalizeStream(dictationId);
  }
  handleFinish(dictationId: string, finalSeq: number) {
    const state = this.streams.get(dictationId);
    if (!state) return this.failStream(dictationId, 'Dictation stream not started', true, 'stream_released');
    state.finishRequested = true;
    state.finalSeq = Math.max(state.finalSeq ?? finalSeq, finalSeq);
    if (state.finalSeq >= 0 && state.ackSeq < 0 && !state.nextSeqToForward && !state.receivedChunks.size) {
      return this.failAndCleanupStream(dictationId, 'Dictation finished but no audio chunks were received', true);
    }
    this.maybeSealStreamFinish(dictationId);
    this.maybeFinalizeStream(dictationId);
    const active = this.streams.get(dictationId);
    if (!active) return;
    const timeoutMs = this.estimateFinalizationTimeout(active);
    if (active.finalTimeout) clearTimeout(active.finalTimeout);
    active.finalTimeout = setTimeout(() => this.failAndCleanupStream(dictationId, 'Timed out waiting for final transcription', true), timeoutMs);
    this.emit({ type: 'finish_accepted', payload: { dictationId, timeoutMs } });
  }
  estimateFinalizationTimeout(state: State) { return timeout(state, this.finalTimeoutMs); }
  forwardAudio(state: State, pcm: Buffer) {
    const offset = state.finishRequested ? null : cut(state, pcm16leFrameRms(pcm, state.pauseFrameSamples), pcm.length);
    if (offset === null) return this.appendToSegment(state, pcm);
    this.appendToSegment(state, pcm.subarray(0, offset));
    this.endSegment(state);
    this.appendToSegment(state, pcm.subarray(offset));
  }
  appendToSegment(state: State, pcm: Buffer) { segment(state, pcm, pcm16lePeakAbs); }
  endSegment(state: State) { segment(state, null, this); }
  commitSegment(state: State, bytes: number) {
    state.pendingCommits++;
    state.pendingCommitBytes.push(bytes);
    try { state.stt.commit(); }
    catch (error) { state.pendingCommits--; state.pendingCommitBytes.pop(); throw error; }
  }
  maybeSealStreamFinish(id: string) {
    const state = this.streams.get(id);
    if (!state || !ready(state, true)) return;
    if (state.bytesSinceCommit > 0) {
      const silent = state.peakSinceCommit < 300;
      try { this.endSegment(state); }
      catch (error) { return this.failAndCleanupStream(id, message(error), true); }
      if (silent) this.dropUncommittedNonFinalTranscripts(state);
    }
    state.finishSealed = true;
  }
  dropUncommittedNonFinalTranscripts(state: State) {
    const keep = new Set([...state.committedSegmentIds, ...state.finalTranscriptSegmentIds]);
    for (const id of state.transcriptsBySegmentId.keys()) if (!keep.has(id)) state.transcriptsBySegmentId.delete(id);
  }
  maybeFinalizeStream(dictationId: string) {
    const state = this.streams.get(dictationId);
    if (!state) return;
    const original = ready(state, false);
    if (original === undefined) return;
    const finish = (text: string) => {
      if (this.streams.get(dictationId) !== state) return;
      this.emit({ type: 'final', payload: { dictationId, text } });
      this.cleanupStream(dictationId);
    };
    if (!state.correction || !original) return finish(original);
    state.correcting = true;
    if (!this.correctTranscript) throw new TypeError('this.correctTranscript is not a function');
    void this.correctTranscript(original, state.correction).catch(() => original).then(finish);
  }
}
