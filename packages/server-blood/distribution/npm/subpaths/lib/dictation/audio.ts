import { binding } from '../../native.js';

const peak = binding<(samples: Int16Array) => number>('speech.peak');
const frames = binding<(samples: Int16Array, size: number) => number[]>('speech.frames');
const floats = binding<(samples: Int16Array, gain: number, out: Float32Array) => Float32Array<ArrayBuffer>>('speech.floats');
const resample = binding<(samples: Int16Array, state: Pcm16MonoResampler) => number[]>('speech.resample');
const append = binding<(chunks: Buffer[], chunk: Buffer, buffers: typeof Buffer) => void>('speech.append');
const wav = binding<(pcm: Buffer, rate: number, buffers: typeof Buffer) => Buffer<ArrayBuffer>>('speech.wav');

export function parsePcmRateFromFormat(format: string, fallback: number | null = null) {
  const rate = Number(/(?:^|[;,\s])rate\s*=\s*(\d+)(?:$|[;,\s])/i.exec(format)?.[1]);
  return rate > 0 && Number.isFinite(rate) ? rate : fallback;
}

export function toInt16Samples(pcm: Buffer) {
  const view = pcm.byteOffset % 2 ? Buffer.from(pcm) : pcm;
  return new Int16Array(view.buffer, view.byteOffset, view.byteLength / 2);
}

function samples(pcm: Buffer) {
  if (pcm.length % 2) throw new Error(`PCM16 chunk byteLength must be even, got ${pcm.length}`);
  return toInt16Samples(pcm);
}

export function pcm16lePeakAbs(pcm: Buffer) { return pcm?.length ? peak(samples(pcm)) : 0; }
export function pcm16leFrameRms(pcm: Buffer, size: number) {
  return !pcm?.length || size <= 0 ? [] : frames(samples(pcm), size);
}
export function pcm16leToFloat32(pcm: Buffer, gain = 1) {
  const input = samples(pcm);
  return floats(input, gain, new Float32Array(input.length));
}
export function appendPcmChunk(chunks: Buffer[], chunk: Buffer) { append(chunks, chunk, Buffer); }
export function pcm16ToWav(pcm: Buffer | readonly Buffer[], sampleRate: number) {
  return wav(Buffer.isBuffer(pcm) ? pcm : Buffer.concat(pcm), sampleRate, Buffer);
}

export class Pcm16MonoResampler {
  step: number;
  pos = 0;
  carrySample: number | null | undefined = null;
  constructor({ inputRate, outputRate }: { inputRate: number; outputRate: number }) {
    this.step = inputRate / outputRate;
  }
  processChunk(pcm: Buffer) {
    const out = Int16Array.from(resample(samples(pcm), this));
    return Buffer.from(out.buffer, out.byteOffset, out.byteLength);
  }
}
