import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { binding } from '../../native.js';
import { openChamberDataDir } from '../shared/data-dir.js';

export const GOAL_OBJECTIVE_CHAR_LIMIT = 5000;
const valid = binding<(id: string) => boolean>('core.goalKey');
const normalize = binding<(content: unknown) => string>('core.goalContent');
const directory = () => join(openChamberDataDir(), 'goals');
const pathFor = (id: string) => join(directory(), `${id}.md`);

export async function writeObjective(id: string, value: unknown) {
  if (!valid(id)) throw Object.assign(new Error('invalid session id'), { statusCode: 400 });
  const content = normalize(value);
  if (!content) throw Object.assign(new Error('objective content is required'), { statusCode: 400 });
  await mkdir(directory(), { recursive: true });
  await writeFile(pathFor(id), content, 'utf8');
  return { content };
}

export async function readObjective(id: string) {
  if (!valid(id)) return null;
  try { return normalize(await readFile(pathFor(id), 'utf8')); }
  catch { return null; }
}

export async function deleteObjective(id: string) {
  if (valid(id)) await unlink(pathFor(id)).catch(() => undefined);
}
