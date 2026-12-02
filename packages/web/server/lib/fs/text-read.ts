import type nodeFsPromises from 'node:fs/promises';

import { decodeText, detectTextEncoding } from './text-encoding.js';

const EMPTY_READ_RETRIES = 3;

export const readTextFile = async (fsPromises: Pick<typeof nodeFsPromises, 'readFile'>, filePath: string, statSize: number) => {
  let bytes = await fsPromises.readFile(filePath);
  if (bytes.length === 0 && statSize > 0) {
    for (let attempt = 0; attempt < EMPTY_READ_RETRIES; attempt++) {
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
      bytes = await fsPromises.readFile(filePath);
      if (bytes.length > 0) break;
    }
    if (bytes.length === 0) {
      console.warn(`Read retry exhausted for ${filePath}: stat reported ${statSize} bytes but content is empty`);
    }
  }
  const encoding = detectTextEncoding(bytes);
  return { encoding, text: decodeText(bytes, encoding) };
};
