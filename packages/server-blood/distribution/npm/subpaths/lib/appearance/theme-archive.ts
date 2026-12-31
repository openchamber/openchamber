import { crc32, inflateRaw } from 'node:zlib';
import { promisify } from 'node:util';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/appearance/theme-archive.js';
export type { ZipLimits } from '../../../contracts/lib/appearance/theme-archive.js';

type Entry = { size: number; method: number; offset: number; compressed: number };
const inflate = promisify(inflateRaw);
const signature = Buffer.from([80, 75, 5, 6]);
const directory = binding<(bytes: Buffer, limits: API.ZipLimits, end: Buffer) => Map<string, Entry>>('theme.directory');
const slice = binding<(bytes: Buffer, entry: Entry | undefined, name: string, limit: number) => Buffer>('theme.extract');
const store = binding<(files: Parameters<typeof API.writeStoredZip>[0], buffer: typeof Buffer, crc: typeof crc32) => Buffer>('theme.store');

export const writeStoredZip: typeof API.writeStoredZip = files => store(files, Buffer, crc32);
export const openZipArchive: typeof API.openZipArchive = (bytes, limits) => {
  const entries = directory(bytes, limits, signature);
  return {
    names: [...entries.keys()],
    async read(name) {
      const entry = entries.get(name);
      const data = slice(bytes, entry, name, limits.maxFileBytes);
      const output = entry?.method === 8 ? await inflate(data, { maxOutputLength: limits.maxFileBytes }) : data;
      if (output.length !== entry?.size) throw new Error('Invalid archive file size');
      return output;
    },
  };
};
export const openThemeArchive: typeof API.openThemeArchive = bytes => {
  const zip = openZipArchive(bytes, { maxEntries: 5000, maxFileBytes: 524288, maxTotalBytes: 104857600 });
  return async name => (await zip.read(name)).toString('utf8');
};
