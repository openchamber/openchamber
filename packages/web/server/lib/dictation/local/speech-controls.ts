import { setImmediate as yieldToIO } from 'node:timers/promises';
import { pcm16ToWav, toInt16Samples } from '../audio.js';

function matchWave(input: Int16Array, output: Int16Array, offset: number, center: number, window: number, overlap: number) {
  const radius = Math.floor(window / 4);
  const lower = Math.max(0, center - radius);
  const upper = Math.min(input.length - window, center + radius);
  let best = center;
  let score = 0;
  function search(start: number, end: number, step: number) {
    for (let candidate = start; candidate <= end; candidate += step) {
      let dot = 0;
      let power = 0;
      for (let j = 0; j < overlap; j += 3) {
        const sample = input[candidate + j] ?? 0;
        dot += sample * (output[offset + j] ?? 0);
        power += sample * sample;
      }
      const similarity = dot / Math.sqrt(1 + power) * (1 - 0.02 * Math.abs(center - candidate) / radius);
      if (similarity > score) {
        score = similarity;
        best = candidate;
      }
    }
  }
  search(lower, upper, 4);
  search(Math.max(lower, best - 3), Math.min(upper, best + 3), 1);
  return best;
}

async function stretch(input: Int16Array, length: number, rate: number) {
  if (length === input.length) return input;
  const window = Math.min(Math.round(rate * 0.032), Math.floor(Math.min(input.length, length) / 2));
  if (window < 4) return Int16Array.from({ length }, (_, i) => input[Math.floor(i * input.length / length)] ?? 0);
  const output = new Int16Array(length);
  output.set(input.subarray(0, window));
  const steps = Math.ceil((length - window) / (window / 2));
  let previous = 0;
  let deadline = performance.now() + 6;
  for (let i = 1; i <= steps; i++) {
    const offset = Math.round((length - window) * i / steps);
    const overlap = previous + window - offset;
    const center = Math.round((input.length - window) * i / steps);
    const start = i === steps ? center : matchWave(input, output, offset, center, window, overlap);
    for (let j = 0; j < overlap; j++) {
      const mix = j / overlap;
      output[offset + j] = Math.round((1 - mix) * (output[offset + j] ?? 0) + mix * (input[start + j] ?? 0));
    }
    output.set(input.subarray(start + overlap, start + window), offset + overlap);
    previous = offset;
    if (performance.now() >= deadline) {
      await yieldToIO();
      deadline = performance.now() + 6;
    }
  }
  return output;
}

function factor(value = 1) {
  return Number.isFinite(value) ? Math.max(0.5, Math.min(2, value)) : 1;
}

export async function speechWav(pcm: Buffer, rate: number, speed?: number, pitch?: number) {
  const tempo = factor(speed);
  const shift = factor(pitch);
  if (tempo === 1 && shift === 1) return pcm16ToWav(pcm, rate);
  const input = toInt16Samples(pcm);
  const length = Math.round(input.length / tempo);
  const stretched = await stretch(input, Math.round(length * shift), rate);
  if (shift === 1) return pcm16ToWav(Buffer.from(stretched.buffer), rate);
  const output = new Int16Array(length);
  for (let i = 0; i < length; i++) {
    const position = i * stretched.length / length;
    const index = Math.floor(position);
    const left = stretched[index] ?? 0;
    output[i] = Math.round(left + ((stretched[index + 1] ?? left) - left) * (position - index));
  }
  return pcm16ToWav(Buffer.from(output.buffer), rate);
}
