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

export function deriveTitle(text: string, key?: string) {
  let source = trim(trim(text.replace(identifiers, ' ')).replace(label, ''));
  if (key && source.startsWith(key) && /^(?:$|[\s:.)\]-])/.test(source.slice(key.length))) {
    source = trim(source.slice(key.length)).replace(label, '');
  }
  const clause = trim(source.split(/[\r\n,;!?。！？；，：]|[.:](?=\s)|\s[–—-]\s/u, 1)[0] ?? '').replace(/\s+/g, ' ');
  const chars = Array.from(clause);
  if (chars.length <= 60) return clause;
  const prefix = chars.slice(0, 60).join('');
  return trim(chars[60] === ' ' ? prefix : prefix.replace(/\s+\S*$/, ''));
}

export function taskTitle(task: { title?: string | undefined; key: string; brief: string }) {
  return readable(task.title, task.key) ?? (deriveTitle(task.brief, task.key) || 'Assigned work');
}

export function squadTitle(pool: { title?: string | undefined; poolId: string; goal: string }) {
  return readable(pool.title, pool.poolId) ?? (deriveTitle(pool.goal) || 'Squad');
}

export function namePool(pool: Pool) {
  pool.title = squadTitle(pool);
  for (const task of pool.tasks) {
    task.title = pool.requests && task.key === 'coordinator' ? coordinatorTitle : taskTitle(task);
  }
  return pool;
}
