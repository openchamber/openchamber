import { appendFile, writeFile } from 'fs/promises';
import { z } from 'zod';

const piperConfig = z.object({
  audio: z.object({ sample_rate: z.number().int().positive() }),
  espeak: z.object({ voice: z.literal('uk') }),
  phoneme_type: z.literal('espeak'),
  phoneme_id_map: z.record(z.string(), z.tuple([z.number().int().nonnegative()])),
  num_speakers: z.literal(1),
});

function metadataEntry(key: string, value: string) {
  const k = Buffer.from(key);
  const v = Buffer.from(value);
  const size = k.length + v.length + 4;
  if (size >= 128) throw new Error(`Piper metadata too long: ${key}`);
  return Buffer.concat([Buffer.from([0x72, size, 0x0a, k.length]), k, Buffer.from([0x12, v.length]), v]);
}

export async function preparePiperModel(modelPath: string, tokensPath: string, config: Buffer) {
  const { audio, espeak, phoneme_id_map, num_speakers } = piperConfig.parse(JSON.parse(config.toString('utf8')));
  const tokens = Object.entries(phoneme_id_map).map(([symbol, [id]]) => `${symbol} ${id}\n`).join('');
  if (!tokens) throw new Error('Piper configuration contains no phonemes');
  await writeFile(tokensPath, tokens);
  const metadata = {
    model_type: 'vits', comment: 'piper', language: 'Ukrainian', voice: espeak.voice,
    version: '1', has_espeak: '1', has_g2pw: '0',
    n_speakers: String(num_speakers), sample_rate: String(audio.sample_rate),
  };
  await appendFile(modelPath, Buffer.concat(Object.entries(metadata).map(([key, value]) => metadataEntry(key, value))));
}
