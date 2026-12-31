import { z } from 'zod';
import { binding } from '../../native.js';
import { fetchWithRequestTimeout } from '../shared/request-timeout.js';
import * as defaults from './defaults.js';
import type * as API from '../../../contracts/lib/routing/jev.js';
import type { RoutingCategory } from './store.js';
export type { JevAnswers, JevQuestion, JevRequest, PermissionState } from '../../../contracts/lib/routing/jev.js';

type Names = typeof defaults;
type Verdict = ReturnType<typeof API.decidePermission>;
const routing = binding<(input: Parameters<typeof API.buildRoutingRequest>[0], instructions: Names['ROUTING_INSTRUCTIONS']) => API.JevRequest>('jev.routing');
const permission = binding<(state: API.PermissionState, names: Names) => API.JevRequest>('jev.permission');
export const buildProbeRequest = binding<typeof API.buildProbeRequest>('jev.probe');
export const toGeminiDecisionsRequest = binding<typeof API.toGeminiDecisionsRequest>('jev.gemini');
export const toOpenAIDecisionsRequest = binding<typeof API.toOpenAIDecisionsRequest>('jev.openai');
export const buildRoutingRequest: typeof API.buildRoutingRequest = input => routing(input, defaults.ROUTING_INSTRUCTIONS);
export const buildPermissionRequest: typeof API.buildPermissionRequest = state => permission(state, defaults);

const choice = z.object({ choice: z.string(), confidence: z.number() });
const kind = z.object({ kind: z.object({ choice: z.string() }) });
const decide = binding<(answer: z.output<typeof choice> | undefined, rows: RoutingCategory[], floor: number) => ReturnType<typeof API.decideRouting>>('jev.category');
const verdict = binding<(category: string | undefined, names: Names) => Verdict | null>('jev.verdict');
export const isProbeAnswer: typeof API.isProbeAnswer = (answer): answer is z.output<typeof choice> => choice.safeParse(answer).success;
export const decideRouting: typeof API.decideRouting = (answer, { categories, minConfidence }) =>
  decide(choice.safeParse(answer).data, categories, minConfidence);
export const decidePermission: typeof API.decidePermission = answers => {
  const result = verdict(kind.safeParse(answers).data?.kind.choice, defaults);
  if (!result) throw new Error('Jev gave no usable answer');
  return result;
};

const share = z.number().min(0).max(1);
const name = z.string();
const value = z.union([z.string(), z.boolean()]);
const decision = z.discriminatedUnion('type', [
  z.object({ type: z.literal('predicate'), name, probability: share }),
  z.object({ type: z.literal('choice'), name, choice: value, confidence: share,
    probabilities: z.array(z.object({ value, probability: share })).optional() }),
  z.object({ type: z.literal('score'), name, score: z.number(), confidence: share.optional(),
    probabilities: z.array(z.object({ value: z.number().int(), label: z.string(), probability: share })).optional() }),
  z.object({ type: z.literal('refusal'), name, message: z.string().optional() }),
]);
const decisions = z.object({ answers: z.array(decision) });
const response = z.object({ answers: z.record(z.string(), z.unknown()) });
const decode = binding<(rows: z.output<typeof decision>[], questions: API.JevRequest['questions']) => API.JevAnswers | null>('jev.decode');
function answersOf(body: string, request: API.JevRequest, format: string | undefined) {
  const json: unknown = JSON.parse(body);
  const rows = format === 'decisions' ? decisions.safeParse(json).data?.answers : undefined;
  const answers = format === 'decisions' ? rows && decode(rows, request.questions) : response.safeParse(json).data?.answers;
  if (!answers) throw new Error('Jev response has no answers');
  return answers;
}
const lingeringEndpoints = new Set<string>();
export const createJevClient: typeof API.createJevClient = ({
  fetchImpl = fetch, timeoutMs = defaults.JEV_TIMEOUT_MS, lingerMs = defaults.JEV_LINGER_MS, lingering = lingeringEndpoints,
} = {}) => ({
  async ask(request, endpoint, options = {}) {
    const deadline = options.timeoutMs ?? timeoutMs;
    const abort = new AbortController();
    const signal = options.signal ? AbortSignal.any([abort.signal, options.signal]) : abort.signal;
    signal.throwIfAborted();
    const started = Date.now();
    async function send() {
      const { format, headers, model, url } = endpoint;
      const payload = format === 'gemini' ? toGeminiDecisionsRequest(request) : format === 'decisions' ? toOpenAIDecisionsRequest(request) : request;
      const init = { method: 'POST', signal, headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ ...payload, model }) };
      const reply = await fetchWithRequestTimeout(fetchImpl, url, init, options.timeoutMs).catch(error => {
        throw format === 'gemini' ? new Error('Could not reach Google Gemini') : error;
      });
      const body = await reply.text();
      signal.throwIfAborted();
      if (!reply.ok) throw Object.assign(new Error(`Jev responded ${reply.status}`), { status: reply.status });
      return { answers: answersOf(body, request, format), ms: Date.now() - started };
    }
    const call = send();
    const { promise: expired, resolve: expire } = Promise.withResolvers<null>();
    const timer = setTimeout(expire, deadline, null);
    try {
      const result = await Promise.race([call, expired]);
      if (result) return result;
    } finally { clearTimeout(timer); }
    call.catch(() => {});
    const key = `${endpoint.url}\n${endpoint.model}`;
    if (options.signal || options.timeoutMs !== undefined || lingering.has(key)) abort.abort();
    else {
      lingering.add(key);
      const cap = setTimeout(() => abort.abort(), lingerMs - deadline);
      cap.unref?.();
      call.finally(() => {
        clearTimeout(cap);
        lingering.delete(key);
      }).catch(() => {});
    }
    throw Object.assign(new Error(`Jev timed out after ${deadline}ms`), { code: 'timeout' });
  },
});
