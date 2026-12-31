import type fs from 'node:fs/promises';
import { decodeText, detectTextEncoding } from './text-encoding.js';

export async function readTextFile(files: Pick<typeof fs, 'readFile'>, file: string, size: number) {
  let bytes = await files.readFile(file);
  if (size > 0) {
    for (const delay of [50, 100, 150]) {
      if (bytes.length) break;
      await new Promise(resolve => setTimeout(resolve, delay));
      bytes = await files.readFile(file);
    }
    if (!bytes.length) console.warn(`Read retry exhausted for ${file}: stat reported ${size} bytes but content is empty`);
  }
  const encoding = detectTextEncoding(bytes);
  return { encoding, text: decodeText(bytes, encoding) };
}
