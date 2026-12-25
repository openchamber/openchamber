import { z } from 'zod';

import type { NodesHost } from '../nodes/host.js';
import { readAnswerText } from '../nodes/transport.js';
import type { JsonValue } from '../shared/json-values.js';

export type RequestNode = NodesHost['request'];

export interface NodeJsonAnswer {
  status: number;
  body: JsonValue;
}

const parseJson = (text: string): JsonValue => {
  try {
    const parsed: JsonValue = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
};

const errorBodySchema = z.object({ error: z.string() });
const codeBodySchema = z.object({ code: z.string() });

export const callNodeJson = async (requestNode: RequestNode, nodeId: string, method: string, path: string, body?: JsonValue, { timeoutMs = 30_000, answerLimit }: { timeoutMs?: number; answerLimit?: number | undefined } = {}): Promise<NodeJsonAnswer> => {
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
  const requestHeaders = payload ? { accept: 'application/json', 'content-type': 'application/json' } : { accept: 'application/json' };
  const answer = await requestNode(nodeId, {
    method,
    path,
    headers: requestHeaders,
    body: payload,
    timeoutMs,
  });
  return { status: answer.status, body: parseJson(await readAnswerText(answer.body, answer.status < 300 ? answerLimit : undefined)) };
};

export const answerError = (answer: NodeJsonAnswer) => errorBodySchema.safeParse(answer.body).data?.error ?? `the machine answered ${answer.status}`;

export const answerCode = (answer: NodeJsonAnswer) => codeBodySchema.safeParse(answer.body).data?.code ?? 'machine_refused';
