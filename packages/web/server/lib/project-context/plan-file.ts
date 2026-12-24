import { constants as fsConstants, type BigIntStats } from 'node:fs';
import type fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { hasErrorCode, PROJECT_PLAN_BODY_MAX_LENGTH } from './contracts.js';
import { formatPlanMarkdown, parsePlanMarkdown } from './stored-inputs.js';

export type PlanFiles = Pick<typeof fs, 'open' | 'lstat'>;

export const PLAN_FILE_MAX_BYTES = PROJECT_PLAN_BODY_MAX_LENGTH * 4;
const READ_CHUNK_BYTES = 64 * 1024;

const MISSING_PLAN_FILE_CODES = new Set(['ENOENT', 'ELOOP', 'EISDIR', 'ENXIO', 'ENOTDIR']);

export const withPlanFile = async <T>(
  fsPromises: PlanFiles,
  filePath: string,
  access: 'read' | 'write',
  operate: (handle: FileHandle, stat: BigIntStats) => Promise<T>,
): Promise<T | null> => {
  const noFollow = fsConstants.O_NOFOLLOW ?? 0;
  try {
    const before = noFollow ? null : await fsPromises.lstat(filePath, { bigint: true });
    if (before && !before.isFile()) return null;
    const mode = access === 'read' ? fsConstants.O_RDONLY : fsConstants.O_RDWR;
    const handle = await fsPromises.open(filePath, mode | noFollow | (fsConstants.O_NONBLOCK ?? 0));
    try {
      const opened = await handle.stat({ bigint: true });
      if (!opened.isFile() || (before && (opened.dev !== before.dev || opened.ino !== before.ino))) return null;
      return await operate(handle, opened);
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (hasErrorCode(error) && MISSING_PLAN_FILE_CODES.has(String(error.code))) return null;
    throw error;
  }
};

export const readPlanHandle = async (handle: FileHandle, limit = PLAN_FILE_MAX_BYTES): Promise<{ text: string; complete: boolean }> => {
  const chunks: Buffer[] = [];
  let total = 0;
  while (total <= limit) {
    const chunk = Buffer.allocUnsafe(Math.min(READ_CHUNK_BYTES, limit + 1 - total));
    const { bytesRead } = await handle.read(chunk, 0, chunk.length, total);
    if (bytesRead === 0) return { text: Buffer.concat(chunks).toString('utf8'), complete: true };
    chunks.push(chunk.subarray(0, bytesRead));
    total += bytesRead;
  }
  return { text: Buffer.concat(chunks).subarray(0, limit).toString('utf8'), complete: false };
};

export const PLAN_FILE_TOO_LARGE = 'plan_file_too_large';

const tooLarge = () => Object.assign(
  new Error(`The plan file is larger than ${PLAN_FILE_MAX_BYTES / 1000} kB`),
  { status: 413 as const, code: PLAN_FILE_TOO_LARGE },
);

export const readPlanFile = (fsPromises: PlanFiles, filePath: string) => withPlanFile(fsPromises, filePath, 'read', async (handle) => {
  const { text, complete } = await readPlanHandle(handle);
  if (!complete) throw tooLarge();
  return text;
});

const storedForm = (raw: string) => {
  const { title, body } = parsePlanMarkdown(raw);
  return formatPlanMarkdown(title, body);
};

const isExpectedText = (current: string, expectedRaw: string) => {
  const stored = current.trimEnd();
  return stored === expectedRaw.trimEnd() || stored === storedForm(expectedRaw).trimEnd();
};

export const writePlanFile = (fsPromises: PlanFiles, filePath: string, raw: string, expectedRaw: string | undefined) => (
  withPlanFile(fsPromises, filePath, 'write', async (handle) => {
    if (expectedRaw !== undefined) {
      const current = await readPlanHandle(handle);
      if (!current.complete || !isExpectedText(current.text, expectedRaw)) return 'changed' as const;
    }
    await handle.truncate(0);
    await handle.writeFile(raw, 'utf8');
    return 'written' as const;
  })
);
