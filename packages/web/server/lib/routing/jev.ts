import { z } from 'zod';
import {
  JEV_LINGER_MS,
  JEV_TIMEOUT_MS,
  ROUTING_INSTRUCTIONS,
  SAFETY_CATEGORY_INSTRUCTIONS,
  SAFETY_CATEGORY_KINDS,
  SAFETY_RISKY_CATEGORIES,
  SAFETY_ROUTINE_CATEGORIES,
} from './defaults.js';
import type { ClassifierEndpoint } from './classifier.js';
import type { HistoryEntry } from './history.js';
import type { RoutingCategory } from './store.js';
import type { JsonValue } from '../shared/json-values.js';
import { isRecord } from '../shared/object-guards.js';
import { fetchWithRequestTimeout } from '../shared/request-timeout.js';

export interface JevQuestion {
  type: 'choice' | 'noul';
  instructions: string | string[];
  criteria?: Record<string, string>;
}
export interface JevRequest {
  state: unknown;
  questions: Record<string, JevQuestion>;
}
interface JevAskOptions {
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}
interface JevClientOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  lingerMs?: number;
  lingering?: Set<string>;
}

export const buildRoutingRequest = ({ categories, history, request }: { categories: Pick<RoutingCategory, 'id' | 'description'>[]; history: HistoryEntry[]; request: string }): JevRequest => {
  const criteria: Record<string, string> = {};
  for (const category of categories) criteria[category.id] = category.description;
  return {
    state: { history, request },
    questions: { category: { type: 'choice', instructions: ROUTING_INSTRUCTIONS, criteria } },
  };
};

export interface PermissionState {
  type: JsonValue | undefined;
  patterns?: JsonValue | readonly JsonValue[] | undefined;
  metadata?: JsonValue | undefined;
}

export const buildPermissionRequest = (permission: PermissionState): JevRequest => ({
  state: { permission },
  questions: {
    kind: { type: 'choice', instructions: SAFETY_CATEGORY_INSTRUCTIONS, criteria: { ...SAFETY_RISKY_CATEGORIES, ...SAFETY_ROUTINE_CATEGORIES } },
  },
});

export const buildProbeRequest = (): JevRequest => ({
  state: { request: 'Which of these is a colour: blue or table?' },
  questions: {
    probe: {
      type: 'choice',
      instructions: 'Pick the word that names a colour.',
      criteria: { blue: 'A colour.', table: 'A piece of furniture.' },
    },
  },
});

export const toGeminiDecisionsRequest = ({ state, questions }: JevRequest) => ({
  input: JSON.stringify(state),
  questions: Object.fromEntries(Object.entries(questions).map(([id, question]) => {
    const mapped = { ...question };
    if (Array.isArray(question.instructions)) mapped.instructions = question.instructions.join('\n');
    if (question.type === 'noul' && question.criteria) {
      return [id, { ...mapped, criteria: { true_description: question.criteria.true, false_description: question.criteria.false } }];
    }
    return [id, mapped];
  })),
});

const decisionsInputPart = (state: JevRequest['state']) => (
  isRecord(state) || (Array.isArray(state) && state.every((entry) => isRecord(entry)))
    ? { type: 'input_json' as const, data: state }
    : { type: 'input_text' as const, text: JSON.stringify(state) ?? '' }
);

export const toOpenAIDecisionsRequest = ({ state, questions }: JevRequest) => ({
  input: [{ role: 'user' as const, content: [decisionsInputPart(state)] }],
  questions: Object.entries(questions).map(([name, question]) => {
    const instructions = Array.isArray(question.instructions)
      ? question.instructions.join('\n')
      : question.instructions;
    if (question.type === 'noul') {
      const meanings: string[] = [];
      if (question.criteria?.true !== undefined) meanings.push(`True means: ${question.criteria.true}`);
      if (question.criteria?.false !== undefined) meanings.push(`False means: ${question.criteria.false}`);
      return {
        name,
        type: 'predicate' as const,
        instructions: meanings.length === 0 ? instructions : `${instructions}\n\n${meanings.join('\n')}`,
      };
    }
    return {
      name,
      type: 'choice' as const,
      instructions,
      choices: Object.entries(question.criteria ?? {}).map(([value, description]) => (
        description != null ? { value, description } : { value }
      )),
    };
  }),
});

const requestForEndpoint = (request: JevRequest, format: ClassifierEndpoint['format']) => {
  if (format === 'gemini') return toGeminiDecisionsRequest(request);
  if (format === 'decisions') return toOpenAIDecisionsRequest(request);
  if (format !== 'copilot') return request;
  return {
    ...request,
    questions: Object.fromEntries(Object.entries(request.questions).map(([name, question]) => [name, {
      ...question,
      instructions: Array.isArray(question.instructions) ? question.instructions.join('\n') : question.instructions,
    }])),
  };
};

const choiceAnswerSchema = z.object({ choice: z.string(), confidence: z.number() });

export const isProbeAnswer = (answer: unknown): answer is z.infer<typeof choiceAnswerSchema> => choiceAnswerSchema.safeParse(answer).success;
const permissionAnswersSchema = z.object({ kind: z.object({ choice: z.string() }) });
const isRiskyCategory = (category: string): category is keyof typeof SAFETY_RISKY_CATEGORIES => Object.hasOwn(SAFETY_RISKY_CATEGORIES, category);

export const decideRouting = (answer: JevAnswers[string], { categories, minConfidence }: { categories: RoutingCategory[]; minConfidence: number }) => {
  const parsed = choiceAnswerSchema.safeParse(answer);
  if (!parsed.success) return { category: null, reason: 'unknown-category', confidence: 0 };
  const category = categories.find((c) => c.id === parsed.data.choice) ?? null;
  if (!category) return { category: null, reason: 'unknown-category', confidence: parsed.data.confidence };
  if (parsed.data.confidence < minConfidence) return { category: null, reason: 'low-confidence', confidence: parsed.data.confidence };
  return { category, reason: 'routed', confidence: parsed.data.confidence };
};

export const decidePermission = (answers: JevAnswers) => {
  const category = permissionAnswersSchema.safeParse(answers).data?.kind.choice;
  if (category !== undefined && Object.hasOwn(SAFETY_ROUTINE_CATEGORIES, category)) return { hold: false, category, kind: null };
  if (category !== undefined && isRiskyCategory(category)) return { hold: true, category, kind: SAFETY_CATEGORY_KINDS[category] };
  throw new Error('Jev gave no usable answer');
};

const responseSchema = z.object({ answers: z.record(z.string(), z.unknown()) });
export type JevAnswers = z.infer<typeof responseSchema>['answers'];

const decisionsProbabilitySchema = z.number().min(0).max(1);
const decisionsChoiceValueSchema = z.union([z.string(), z.boolean()]);
const decisionsAnswerSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('predicate'),
    name: z.string(),
    probability: decisionsProbabilitySchema,
  }),
  z.object({
    type: z.literal('choice'),
    name: z.string(),
    choice: decisionsChoiceValueSchema,
    probabilities: z.array(z.object({ value: decisionsChoiceValueSchema, probability: decisionsProbabilitySchema })).optional(),
    confidence: decisionsProbabilitySchema,
  }),
  z.object({
    type: z.literal('score'),
    name: z.string(),
    score: z.number(),
    probabilities: z.array(z.object({ value: z.number().int(), label: z.string(), probability: decisionsProbabilitySchema })).optional(),
    confidence: decisionsProbabilitySchema.optional(),
  }),
  z.object({
    type: z.literal('refusal'),
    name: z.string(),
    message: z.string().optional(),
  }),
]);
const decisionsResponseSchema = z.object({
  answers: z.array(decisionsAnswerSchema),
});
type DecisionsResponse = z.infer<typeof decisionsResponseSchema>;

const decodeOpenAIDecisionsResponse = (body: DecisionsResponse, questions: JevRequest['questions']): JevAnswers => {
  const byName = new Map<string, unknown>();
  for (const answer of body.answers) {
    if (answer.type === 'predicate') {
      byName.set(answer.name, { noul: answer.probability });
    } else if (answer.type === 'choice') {
      byName.set(answer.name, { choice: answer.choice, confidence: answer.confidence });
    } else if (answer.type === 'score') {
      byName.set(answer.name, { score: answer.score });
    } else {
      byName.set(answer.name, answer.message === undefined
        ? { refusal: true }
        : { refusal: true, message: answer.message });
    }
  }
  for (const name of Object.keys(questions ?? {})) {
    if (!byName.has(name)) throw new Error('Jev response has no answers');
  }
  return Object.fromEntries(byName);
};

const lingeringEndpoints = new Set<string>();

export const createJevClient = ({
  fetchImpl = fetch,
  timeoutMs = JEV_TIMEOUT_MS,
  lingerMs = JEV_LINGER_MS,
  lingering = lingeringEndpoints,
}: JevClientOptions = {}) => ({
  ask: async (request: JevRequest, endpoint: ClassifierEndpoint, options: JevAskOptions = {}) => {
    const deadlineMs = options.timeoutMs ?? timeoutMs;
    const abort = new AbortController();
    const signal = options.signal ? AbortSignal.any([abort.signal, options.signal]) : abort.signal;
    signal.throwIfAborted();
    const started = Date.now();
    const call = (async () => {
      let response;
      const payload = requestForEndpoint(request, endpoint.format);
      try {
        response = await fetchWithRequestTimeout(fetchImpl, endpoint.url, {
          method: 'POST',
          headers: { ...endpoint.headers, 'content-type': 'application/json' },
          body: JSON.stringify({ ...payload, model: endpoint.model }),
          signal,
          ...(endpoint.format === 'copilot' ? { redirect: 'error' as const } : {}),
        }, options.timeoutMs);
      } catch (error) {
        if (endpoint.format === 'gemini') throw new Error('Could not reach Google Gemini');
        if (endpoint.format === 'copilot') throw new Error('Could not reach GitHub Copilot');
        throw error;
      }
      const text = await response.text();
      signal.throwIfAborted();
      if (!response.ok) {
        throw Object.assign(new Error(`Jev responded ${response.status}`), { status: response.status });
      }
      if (endpoint.format === 'decisions') {
        const body = decisionsResponseSchema.safeParse(JSON.parse(text));
        if (!body.success) throw new Error('Jev response has no answers');
        return { answers: decodeOpenAIDecisionsResponse(body.data, request.questions), ms: Date.now() - started };
      }
      const body = responseSchema.safeParse(JSON.parse(text));
      if (!body.success) throw new Error('Jev response has no answers');
      return { answers: body.data.answers, ms: Date.now() - started };
    })();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<void>((resolve) => { timer = setTimeout(resolve, deadlineMs); });
    try {
      const result = await Promise.race([call, timedOut.then(() => null)]);
      if (result) return result;
    } finally {
      clearTimeout(timer);
    }
    call.catch(() => {});
    const key = `${endpoint.url}\n${endpoint.model}`;
    if (options.signal || options.timeoutMs !== undefined || lingering.has(key)) {
      abort.abort();
    } else {
      lingering.add(key);
      const cap = setTimeout(() => abort.abort(), lingerMs - deadlineMs);
      cap.unref?.();
      call.finally(() => {
        clearTimeout(cap);
        lingering.delete(key);
      }).catch(() => {});
    }
    throw Object.assign(new Error(`Jev timed out after ${deadlineMs}ms`), { code: 'timeout' });
  },
});
