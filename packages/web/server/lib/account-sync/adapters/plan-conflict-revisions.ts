import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { isTimestamp } from '../../project-context/contracts.js';
import type { ItemBody } from '../contracts.js';
import { revisionOf } from './support.js';

const conflictRevision = z.object({ hash: z.string(), edit: z.number().nullable() });

export const planEditRevision = (item: ItemBody) => isTimestamp(item.meta.updatedAt) ? item.meta.updatedAt : null;

export const createPlanConflictRevisions = (root: string) => {
  const dir = path.join(root, 'plans', 'conflict-edits');
  const fileOf = (key: string) => path.join(dir, `${revisionOf(key)}.json`);
  const read = (key: string) => {
    try {
      return conflictRevision.parse(JSON.parse(readFileSync(fileOf(key), 'utf8')));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
      throw error;
    }
  };
  const write = (key: string, value: z.output<typeof conflictRevision>) => {
    const file = fileOf(key);
    const temporary = `${file}.tmp-${crypto.randomUUID()}`;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
      writeFileSync(temporary, JSON.stringify(value), { flag: 'wx', mode: 0o600, flush: true });
      renameSync(temporary, file);
    } finally {
      rmSync(temporary, { force: true });
    }
  };
  const remove = (key: string) => rmSync(fileOf(key), { force: true });
  return { read, write, remove };
};
