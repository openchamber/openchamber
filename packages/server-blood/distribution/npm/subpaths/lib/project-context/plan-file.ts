import { constants, type BigIntStats } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import type { PlanFiles } from '../../../contracts/lib/project-context/plan-file.js';
import { PROJECT_PLAN_BODY_MAX_LENGTH, hasErrorCode } from './contracts.js';

export type { PlanFiles };
export const PLAN_FILE_MAX_BYTES = 4 * PROJECT_PLAN_BODY_MAX_LENGTH;
export const PLAN_FILE_TOO_LARGE = 'plan_file_too_large';
const absent = new Set(['ENOENT', 'ELOOP', 'EISDIR', 'ENXIO', 'ENOTDIR']);

export async function withPlanFile<T>(
  fs: PlanFiles, file: string, access: 'read' | 'write', run: (handle: FileHandle, stat: BigIntStats) => Promise<T>,
) {
  const noFollow = constants.O_NOFOLLOW ?? 0;
  const flags = noFollow | (constants.O_NONBLOCK ?? 0) | (access === 'read' ? constants.O_RDONLY : constants.O_RDWR);
  try {
    const before = noFollow ? null : await fs.lstat(file, { bigint: true });
    if (before && !before.isFile()) return null;
    const handle = await fs.open(file, flags);
    try {
      const stat = await handle.stat({ bigint: true });
      if (!stat.isFile() || (before && (stat.dev !== before.dev || stat.ino !== before.ino))) return null;
      return await run(handle, stat);
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (hasErrorCode(error) && absent.has(String(error.code))) return null;
    throw error;
  }
}

export async function readPlanHandle(handle: FileHandle, limit = PLAN_FILE_MAX_BYTES) {
  const pieces: Buffer[] = [];
  let offset = 0;
  while (offset <= limit) {
    const buffer = Buffer.allocUnsafe(Math.min(65536, limit - offset + 1));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
    if (!bytesRead) break;
    pieces.push(buffer.subarray(0, bytesRead));
    offset += bytesRead;
  }
  return { text: Buffer.concat(pieces).subarray(0, limit).toString('utf8'), complete: offset <= limit };
}

export function readPlanFile(fs: PlanFiles, file: string) {
  return withPlanFile(fs, file, 'read', async handle => {
    const { text, complete } = await readPlanHandle(handle);
    if (complete) return text;
    throw Object.assign(new Error(`The plan file is larger than ${PLAN_FILE_MAX_BYTES / 1000} kB`), {
      status: 413, code: PLAN_FILE_TOO_LARGE,
    });
  });
}

export function writePlanFile(fs: PlanFiles, file: string, text: string, expected: string | undefined) {
  return withPlanFile(fs, file, 'write', async handle => {
    if (expected !== undefined) {
      const current = await readPlanHandle(handle);
      if (!current.complete || current.text !== expected) return 'changed' as const;
    }
    await handle.truncate(0);
    await handle.writeFile(text, 'utf8');
    return 'written' as const;
  });
}
