import type { Pool } from './contracts.js';

export const titleInstruction = 'title is three to six words the user will read, in the language of the outcome, naming what the task delivers: "Project transfer between machines", not "Task 2" and not the key.';
export const coordinatorTitle = 'Squad coordinator';

const identifiers = /\b(?:(?:ses|squad|pool|wf|msg|run|task|sh)_[\w./-]+|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\b/gi;
const label = /^(?:task\b\s*(?:#?\d+)?|task\d+\b)[\s:.)\]–—-]*/i;
const trim = (text: string) => text.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '');

export function readable(title?: string, key?: string) {
  const value = title?.trim();
  return value && value !== key && !/^task\s*\d+$/i.test(value) && /[\p{L}\p{N}]/u.test(value.replace(identifiers, '')) ? value : undefined;
}

const connectors = new Set([
  ...'a an the and or but nor so yet if when while because as at by for from in into of on onto per to via with without within about above across after against along among around before below between beyond during except over past since through throughout toward towards under until upon using including all'.split(' '),
  ...'і й та або чи а але проте однак що щоб якщо коли бо як у в на до з із зі від для за під над перед між поміж через після без по біля про при проти крім щодо серед об попри відповідно'.split(' '),
]);

function titlePrefix(text: string, key?: string) {
  let source = trim(trim(text.replace(identifiers, ' ')).replace(label, ''));
  if (key && source.startsWith(key) && /^(?:$|[\s:.)\]-])/.test(source.slice(key.length))) {
    source = trim(source.slice(key.length)).replace(label, '');
  }
  const clause = trim(source.split(/[\r\n,;!?。！？；，：]|[.:](?=\s)|\s[–—-]\s/u, 1)[0] ?? '').replace(/\s+/g, ' ');
  const chars = Array.from(clause);
  if (chars.length <= 60) return { prefix: clause, cut: false };
  const prefix = chars.slice(0, 60).join('');
  return { prefix: trim(chars[60] === ' ' ? prefix : prefix.replace(/\s+\S*$/, '')), cut: true };
}

function finishTitle(prefix: string) {
  let title = prefix;
  for (;;) {
    const split = title.lastIndexOf(' ');
    if (split < 0 || !connectors.has(title.slice(split + 1).toLowerCase())) return title;
    title = trim(title.slice(0, split));
  }
}

export function deriveTitle(text: string, key?: string) {
  const { prefix, cut } = titlePrefix(text, key);
  return cut || /[\/\\\p{Ps}]\s*$/u.test(text) ? finishTitle(prefix) : prefix;
}

function restoredTitle(saved: string | undefined, text: string, key?: string) {
  if (!saved) return deriveTitle(text, key);
  if (finishTitle(saved) === saved) return saved;
  const { prefix, cut } = titlePrefix(text, key);
  return cut && saved === prefix ? finishTitle(prefix) : saved;
}

export function taskTitle(task: { title?: string | undefined; key: string; brief: string }) {
  return restoredTitle(readable(task.title, task.key), task.brief, task.key) || 'Assigned work';
}

export function squadTitle(pool: { title?: string | undefined; poolId: string; goal: string }) {
  return restoredTitle(readable(pool.title, pool.poolId), pool.goal) || 'Squad';
}

export function namePool(pool: Pool) {
  pool.title = squadTitle(pool);
  for (const task of pool.tasks) {
    task.title = pool.requests && task.key === 'coordinator' ? coordinatorTitle : taskTitle(task);
  }
  return pool;
}
