import type { Readable } from 'node:stream';
import { NodeError } from './lib/nodes/errors.js';
import type { JsonValue } from './lib/shared/json-values.js';

const maximum = 8 * 1024 * 1024;
export async function readAnswerBytes(body: Readable, limit = maximum) {
  const parts: Buffer[] = [];
  let total = 0;
  for await (const chunk of body) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += part.length;
    if (total > limit) throw new NodeError('node_answer_too_large', 'The machine sent more than the hub reads');
    parts.push(part);
  }
  return Buffer.concat(parts, total);
}
export async function readAnswerText(body: Readable, limit = maximum) {
  return (await readAnswerBytes(body, limit)).toString('utf8');
}
export function parseJsonOrNull(text: string): JsonValue {
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}
