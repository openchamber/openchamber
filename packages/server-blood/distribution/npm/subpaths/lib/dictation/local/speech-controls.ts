import { setImmediate } from 'node:timers/promises';
import { binding } from '../../../native.js';
import { pcm16ToWav, toInt16Samples } from '../audio.js';

const stretch = binding<(samples: Int16Array, output: Int16Array, shift: number, rate: number) => void>('speechLocal.pcm');
function factor(value = 1) { return Number.isFinite(value) ? Math.min(2, Math.max(.5, value)) : 1; }

export async function speechWav(pcm: Buffer, rate: number, speed?: number, pitch?: number) {
  const tempo = factor(speed);
  const shift = factor(pitch);
  if (tempo === 1 && shift === 1) return pcm16ToWav(pcm, rate);
  const input = toInt16Samples(pcm);
  const output = new Int16Array(Math.round(input.length / tempo));
  if (input.length > rate / 4) await setImmediate();
  stretch(input, output, shift, rate);
  return pcm16ToWav(Buffer.from(output.buffer), rate);
}
