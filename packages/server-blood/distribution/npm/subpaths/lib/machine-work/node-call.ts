import { parseJsonOrNull, readAnswerText } from '../../machine-answer.js';
import type * as NodeCall from '../../../contracts/lib/machine-work/node-call.js';

export const callNodeJson: typeof NodeCall.callNodeJson = async (
  request, nodeId, method, path, body, { timeoutMs = 30_000, answerLimit } = {},
) => {
  const bytes = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const mime = 'application/json';
  const answer = await request(nodeId, {
    method, path, headers: bytes ? { accept: mime, 'content-type': mime } : { accept: mime },
    body: bytes, timeoutMs,
  });
  const text = await readAnswerText(answer.body, answer.status < 300 ? answerLimit : undefined);
  return { status: answer.status, body: parseJsonOrNull(text) };
};
function field({ body }: NodeCall.NodeJsonAnswer, key: 'error' | 'code') {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return;
  const value = body[key];
  if (typeof value === 'string') return value;
}
export const answerError = (answer: NodeCall.NodeJsonAnswer) => field(answer, 'error') ?? `the machine answered ${answer.status}`;
export const answerCode = (answer: NodeCall.NodeJsonAnswer) => field(answer, 'code') ?? 'machine_refused';
