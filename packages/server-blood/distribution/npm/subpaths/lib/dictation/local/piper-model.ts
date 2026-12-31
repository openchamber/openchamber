import { appendFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { binding } from '../../../native.js';

const metadata = binding<(rate: string) => string>('speechLocal.piper');
const configSchema = z.object({
  audio: z.object({ sample_rate: z.number().int().positive() }),
  espeak: z.object({ voice: z.literal('uk') }),
  phoneme_type: z.literal('espeak'),
  phoneme_id_map: z.record(z.string(), z.tuple([z.number().int().nonnegative()])),
  num_speakers: z.literal(1),
});

export async function preparePiperModel(modelPath: string, tokensPath: string, config: Buffer) {
  const parsed = configSchema.parse(JSON.parse(config.toString('utf8')));
  const tokens = Object.entries(parsed.phoneme_id_map).map(([key, [id]]) => `${key} ${id}\n`).join('');
  if (!tokens) throw new Error('Piper configuration contains no phonemes');
  await writeFile(tokensPath, tokens);
  await appendFile(modelPath, metadata(String(parsed.audio.sample_rate)));
}
