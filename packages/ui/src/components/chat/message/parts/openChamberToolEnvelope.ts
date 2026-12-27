import { z } from 'zod';

import type { ToolInput } from '@/lib/opencode/model';
import { openRouterSpendSelection } from '@/lib/quota/windowKeys';
import { workflowRunSchema, workflowRunStateSchema } from '@/lib/workflows/model';
import { waitArgsSchema } from '@/sync/extension-waits';


const envelopeSchema = z.object({
  ok: z.boolean(),
  action: z.string().min(1),
  data: z.unknown().optional(),
  error: z.object({ message: z.string().optional() }).passthrough().optional().catch(undefined),
});

export type OpenChamberEnvelope = {
  ok: boolean;
  action: string;
  data: unknown;
  errorMessage: string | undefined;
};

const jsonText = z.string().transform((text, context) => {
  try {
    return z.json().parse(JSON.parse(text));
  } catch {
    context.addIssue({ code: 'custom', message: 'not JSON' });
    return z.NEVER;
  }
});

export const parseOpenChamberEnvelope = (output: string | undefined): OpenChamberEnvelope | null => {
  const outer = jsonText.safeParse(output?.trim() ?? '');
  if (!outer.success) return null;
  const inner = jsonText.safeParse(outer.data);
  const parsed = envelopeSchema.safeParse(inner.success ? inner.data : outer.data);
  if (!parsed.success) return null;
  return {
    ok: parsed.data.ok,
    action: parsed.data.action,
    data: parsed.data.data,
    errorMessage: parsed.data.error?.message?.trim() || undefined,
  };
};

const text = z.string().trim().min(1).optional().catch(undefined);

const linkedEntrySchema = z.object({
  id: text,
  number: z.number().optional().catch(undefined),
  title: text,
  url: z.string().url(),
  kind: text,
});

export const linkedSchema = z.object({ linked: linkedEntrySchema });
export const unlinkedSchema = z.object({ unlinked: z.array(linkedEntrySchema).min(1) });

export const dispatchedSchema = z.object({
  sessionId: z.string().min(1),
  directory: text,
  title: text,
  agent: text,
  model: z.object({ providerID: text, modelID: text }).optional().catch(undefined),
});

export const movedSchema = z.object({
  sessionId: z.string().min(1),
  directory: text,
  worktree: z.object({ name: text, branch: text, path: text }).optional().catch(undefined),
  stashNotDropped: text,
});

export const memorySavedSchema = z.object({
  memory: z.object({
    title: text,
    type: z.enum(['fact', 'preference', 'reference']).optional().catch(undefined),
    scope: z.enum(['global', 'project']).optional().catch(undefined),
  }),
  replaced: z.boolean().optional().catch(undefined),
  warning: text,
});

export const knowledgeSavedSchema = z.object({
  todo: z.object({ text: text, completed: z.boolean().optional().catch(undefined) }).optional().catch(undefined),
  note: z.object({ body: text }).optional().catch(undefined),
  plan: z.object({ title: text, path: text }).optional().catch(undefined),
  warning: text,
}).refine((saved) => Boolean(saved.todo?.text || saved.note?.body || saved.plan?.path), 'nothing to show');

const scheduledTaskSchema = z.object({
  name: text,
  enabled: z.boolean().optional().catch(undefined),
  schedule: z.object({
    kind: z.enum(['daily', 'weekly', 'once', 'cron']),
    times: z.array(z.string()).optional().catch(undefined),
    time: text,
    date: text,
    weekdays: z.array(z.number()).optional().catch(undefined),
    cron: text,
    timezone: text,
  }),
});

export const scheduledSchema = z.object({ task: scheduledTaskSchema });

const notifiedSchema = z.object({ delivered: z.boolean() });

export const projectsListedSchema = z.object({
  projects: z.array(z.object({ id: z.string(), path: text, label: text })),
});

export const sessionsListedSchema = z.object({
  sessions: z.array(z.object({
    id: z.string().min(1),
    title: text,
    parentID: text,
    directory: text,
    location: z.object({ directory: text }).optional().catch(undefined),
  }).transform(({ location, ...session }) => ({ ...session, directory: session.directory ?? location?.directory }))),
});

const modelRefSchema = z.object({ providerID: z.string(), modelID: z.string() });

export const modelPreferencesSchema = z.object({
  defaultModel: text,
  defaultVariant: text,
  defaultAgent: text,
  favoriteModels: z.array(modelRefSchema).catch([]),
  recentModels: z.array(modelRefSchema).catch([]),
});

export const modelsFoundSchema = z.object({
  models: z.array(z.object({ id: z.string().min(1), name: text, provider: text })),
  total: z.number().optional().catch(undefined),
  next: z.number().nullable().optional().catch(undefined),
});

export const memoriesListedSchema = z.object({
  memories: z.array(z.object({
    memoryId: z.string(),
    title: text,
    type: z.enum(['fact', 'preference', 'reference']).optional().catch(undefined),
    scope: z.enum(['global', 'project']).optional().catch(undefined),
  })),
  globalUnavailable: z.boolean().optional().catch(undefined),
  projectUnavailable: z.boolean().optional().catch(undefined),
});

export const knowledgeListedSchema = z.object({
  notes: z.array(z.object({ id: z.string(), body: text })).catch([]),
  todos: z.array(z.object({ id: z.string(), text: text, completed: z.boolean().optional().catch(undefined) })).catch([]),
  plans: z.array(z.object({
    id: z.string(),
    title: text,
    path: text,
    progress: z.object({ done: z.number(), total: z.number() }).optional().catch(undefined),
  })).catch([]),
});

export const scheduleListedSchema = z.object({
  tasks: z.array(scheduledTaskSchema.extend({ id: z.string() })),
});

export const pageOpenedSchema = z.object({ url: z.string().url(), title: text });

export const screenshotSchema = z.object({
  path: z.string().trim().min(1),
  url: z.string().url().optional().catch(undefined),
  title: text,
});

const windowSchema = z.object({
  usedPercent: z.number().nullable().catch(null),
  remainingPercent: z.number().nullable().catch(null),
  resetAt: z.number().nullable().catch(null),
  resetAtFormatted: z.string().nullable().optional().catch(null),
  resetAfterFormatted: z.string().nullable().optional().catch(null),
  valueLabel: z.string().nullable().optional().catch(undefined),
  value: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('requests'), count: z.number().finite().nonnegative() }),
    z.object({ kind: z.literal('spend'), spent: z.number().finite().nonnegative().nullable(), limit: z.number().finite().positive().nullable() }),
  ]).optional().catch(undefined),
}).passthrough();

export const usageSchema = z.object({
  providers: z.array(z.object({
    providerId: z.string(),
    providerName: text,
    ok: z.boolean(),
    error: text,
    usage: z.object({ windows: z.record(z.string(), windowSchema).optional().catch(undefined) }).nullable().optional().catch(null),
  })),
});

type UsageProviderRow = z.infer<typeof usageSchema>['providers'][number];
type UsageWindowRow = z.infer<typeof windowSchema>;

export const tightestWindow = (provider: UsageProviderRow): { key: string; window: UsageWindowRow } | null => {
  let best: { key: string; window: UsageWindowRow } | null = null;
  const windows = provider.usage?.windows ?? {};
  for (const [key, window] of Object.entries(windows)) {
    if (window.usedPercent === null) continue;
    if (!best || window.usedPercent > (best.window.usedPercent ?? -1)) best = { key, window };
  }
  if (best) return best;
  const openRouter = openRouterSpendSelection(provider.providerId, windows);
  if (!openRouter) return null;
  const key = openRouter.capKeys[0] ?? openRouter.fallbackKey;
  return { key, window: windows[key] };
};

export const memoryReadSchema = z.object({
  memory: z.object({
    title: text,
    body: text,
    type: z.enum(['fact', 'preference', 'reference']).optional().catch(undefined),
    scope: z.enum(['global', 'project']).optional().catch(undefined),
  }),
});

const deletedSchema = z.object({ deleted: z.literal(true) });
const knowledgeShownSchema = z.object({ planId: z.string(), shown: z.literal(true) });

export const sessionStatusSchema = z.object({
  sessionId: z.string().min(1),
  directory: text,
  sessionStatus: z.object({ type: z.enum(['idle', 'busy', 'waiting']) }),
});

export const sessionMessagesSchema = z.object({
  sessionId: z.string().min(1),
  directory: text,
  messages: z.array(z.object({
    id: z.string(),
    role: z.enum(['user', 'assistant']),
    createdAt: z.number().nullable().catch(null),
    model: z.string().nullable().catch(null),
    text: z.string(),
  })),
});

export const prWatchedSchema = z.object({
  watching: z.object({
    url: z.string().url(),
    number: z.number().nullable().optional().catch(undefined),
    title: z.string().optional().catch(undefined),
    status: z.enum(['waking', 'unknown', 'pending', 'passed', 'failed', 'open']).optional().catch(undefined),
  }),
});

const waitEntrySchema = z.object({
  waitId: z.string().min(1),
  source: z.string().min(1),
  extension: z.string().nullable().optional().catch(undefined),
  title: z.string().min(1),
  label: z.string().nullable().optional().catch(undefined),
  args: waitArgsSchema.optional().catch(undefined),
  status: z.enum(['waiting', 'waking']).optional().catch(undefined),
});
export type WaitEntry = z.infer<typeof waitEntrySchema>;

export const waitStartedSchema = z.union([prWatchedSchema, z.object({ waiting: waitEntrySchema })]);

export const waitListedSchema = z.object({
  waiting: z.array(waitEntrySchema),
  sources: z.array(z.object({
    source: z.string().min(1),
    extension: z.string().nullable().optional().catch(undefined),
    title: z.string().min(1),
  })),
});

const waitStoppedSchema = z.object({ stopped: z.number() });

const prUnwatchedSchema = z.object({ watching: z.union([z.literal(false), z.array(z.unknown())]), stopped: z.boolean() });

export const workNamedSchema = z.object({
  title: text,
  named: z.boolean(),
  reason: text,
  branch: text,
});

export const fileOpenedSchema = z.object({ path: z.string().trim().min(1), opened: z.literal(true) });

export const scheduleRanSchema = z.object({
  task: scheduledTaskSchema,
  sessionId: z.string().min(1),
  directory: text,
  persistError: text,
});

const scheduleDeletedSchema = z.object({ deleted: z.literal(true), tasks: z.array(z.unknown()) });

const pageSchema = z.object({ url: z.string().url().optional().catch(undefined) });

export const browserSnapshotSchema = pageSchema.extend({
  title: text,
  elements: z.array(z.unknown()).catch([]),
  viewport: z.object({ width: z.number().nullable(), height: z.number().nullable() }).optional().catch(undefined),
  consoleProblems: z.array(z.object({ level: z.string(), message: z.string() })).optional().catch(undefined),
});

export const browserClickedSchema = pageSchema.extend({ clicked: text, label: text });
export const browserTypedSchema = pageSchema.extend({ selector: z.string().min(1) });
export const browserSelectedSchema = pageSchema.extend({ selector: z.string().min(1), label: text, value: z.string().optional().catch(undefined) });
export const browserScrolledSchema = z.object({
  scrollY: z.number(),
  maxScrollY: z.number(),
  atTop: z.boolean().optional().catch(undefined),
  atBottom: z.boolean().optional().catch(undefined),
});
export const browserNavigatedSchema = z.object({ title: z.string(), settled: z.boolean().optional().catch(undefined) });
export const browserInspectedSchema = z.object({
  selector: z.string().min(1),
  tag: text,
  label: text,
  styles: z.record(z.string(), z.string()).catch({}),
});
export const browserResizedSchema = z.object({
  viewport: z.object({ width: z.number().nullable(), height: z.number().nullable() }),
});
const browserClosedSchema = z.object({ closed: z.literal(true) });

export const workflowCheckedSchema = z.object({
  name: z.string(),
  description: text,
  phases: z.array(z.string()).catch([]),
});

export const workflowListedSchema = z.object({
  workflows: z.array(z.object({ name: z.string(), description: text, error: text })).catch([]),
  runs: z.array(z.object({ runId: z.string(), name: z.string(), state: workflowRunStateSchema.optional().catch(undefined) })).catch([]),
});

export const workflowResultSchema = z.union([
  z.object({ runId: z.string(), agent: z.object({ label: z.string(), state: z.string(), result: z.json().optional().catch(undefined), error: text }) }),
  z.object({ runId: z.string(), state: workflowRunStateSchema, result: z.json().optional().catch(undefined), error: text }),
]);

export const workflowStoppedSchema = z.object({ runId: z.string(), state: z.string(), reused: z.number().optional().catch(undefined) });
export const workflowSavedSchema = z.object({ name: z.string(), path: z.string() });

export const leadBriefReadSchema = z.object({ brief: z.string(), strands: z.array(z.object({ id: z.string(), text: z.string() })).catch([]), length: z.number().optional().catch(undefined), limit: z.number(), empty: z.boolean().catch(false), file: text });
export const leadBriefSavedSchema = z.object({ saved: z.literal(true), length: z.number(), limit: z.number(), file: text });

const digestOptionSchema = z.union([z.string().transform((label) => ({ label, effect: undefined })), z.object({ label: z.string(), effect: text })]);
const digestQuestionSchema = z.object({
  id: z.string(),
  close: z.boolean().optional().catch(undefined),
  title: text,
  question: text,
  options: z.array(digestOptionSchema).optional().catch(undefined),
  recommended: text,
});
const digestTrackSchema = z.object({ id: z.string(), close: z.boolean().optional().catch(undefined), title: text, line: text });

const leadDigestSavedBeforeCardsSchema = z.object({
  saved: z.literal(true),
  digest: z.object({
    needsYou: z.array(z.object({ question: z.string(), options: z.array(z.string()).catch([]), recommended: text })),
    now: z.array(z.string()),
    news: z.array(z.string()),
    suggestions: z.array(z.string()),
  }).refine((digest) => digest.needsYou.length + digest.now.length + digest.news.length + digest.suggestions.length > 0),
  droppedFromSuggestions: z.array(z.string()).catch([]),
});

const leadDigestWrittenSchema = z.object({
  saved: z.literal(true),
  questions: z.array(z.string()),
  tracks: z.array(z.string()),
  news: z.number(),
  answeredRemoved: z.array(z.string()).catch([]),
  droppedFromSuggestions: z.array(z.string()).catch([]),
});

const leadDigestReadSchema = z.object({
  empty: z.literal(false),
  digest: z.object({
    questions: z.array(digestQuestionSchema).catch([]),
    tracks: z.array(digestTrackSchema).catch([]),
    news: z.array(z.object({ text: z.string() })).catch([]),
    suggestions: z.array(z.string()).catch([]),
  }),
});

export const leadDigestSchema = z.union([leadDigestSavedBeforeCardsSchema, leadDigestWrittenSchema, leadDigestReadSchema]);

type LeadDigestQuestionView = { id: string; closed: boolean; title: string; question: string; options: Array<{ label: string; effect?: string | undefined }>; recommended: string | undefined };
type LeadDigestTrackView = { id: string; closed: boolean; title: string; line: string };
type LeadDigestView = {
  questions: LeadDigestQuestionView[];
  tracks: LeadDigestTrackView[];
  news: string[];
  suggestions: string[];
  answeredRemoved: string[];
  dropped: string[];
};

const digestListInput = <Item extends z.ZodType>(item: Item) => z.preprocess((value) => {
  const text = z.string().safeParse(value);
  if (!text.success) return value;
  const trimmed = text.data.trim();
  if (!trimmed.startsWith('[')) return trimmed ? trimmed.split(/\r?\n/) : [];
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed;
  } catch {
    return [];
  }
}, z.array(item).nullish().catch(undefined));

const leadDigestFields = z.object({
  questions: digestListInput(digestQuestionSchema),
  tracks: digestListInput(digestTrackSchema),
  news: digestListInput(z.string()),
  suggestions: digestListInput(z.string()),
});
const leadDigestCallSchema = leadDigestFields.extend({ parameters: leadDigestFields.optional().catch(undefined) }).catch({});

const digestQuestionView = ({ id, close, title, question, options, recommended }: z.infer<typeof digestQuestionSchema>): LeadDigestQuestionView => ({
  id, closed: close === true, title: title ?? '', question: question ?? '', options: options ?? [], recommended,
});
const digestTrackView = ({ id, close, title, line }: z.infer<typeof digestTrackSchema>): LeadDigestTrackView => ({ id, closed: close === true, title: title ?? '', line: line ?? '' });

export const readLeadDigestView = (answer: z.infer<typeof leadDigestSchema>, input: ToolInput | undefined): LeadDigestView => {
  if ('saved' in answer && 'digest' in answer) {
    const { needsYou, now, news, suggestions } = answer.digest;
    return {
      questions: needsYou.map(({ question, options, recommended }) => ({ id: question, closed: false, title: question, question: '', options: options.map((label) => ({ label })), recommended })),
      tracks: now.map((line, index) => ({ id: String(index), closed: false, title: '', line })),
      news, suggestions, answeredRemoved: [], dropped: answer.droppedFromSuggestions,
    };
  }
  if ('empty' in answer) {
    const { questions, tracks, news, suggestions } = answer.digest;
    return { questions: questions.map(digestQuestionView), tracks: tracks.map(digestTrackView), news: news.map((item) => item.text), suggestions, answeredRemoved: [], dropped: [] };
  }
  const call = leadDigestCallSchema.parse(input ?? {});
  const nested = call.parameters;
  return {
    questions: (nested?.questions ?? call.questions ?? []).map(digestQuestionView),
    tracks: (nested?.tracks ?? call.tracks ?? []).map(digestTrackView),
    news: nested?.news ?? call.news ?? [],
    suggestions: nested?.suggestions ?? call.suggestions ?? [],
    answeredRemoved: answer.answeredRemoved,
    dropped: answer.droppedFromSuggestions,
  };
};

const VIEW_SCHEMAS: ReadonlyMap<string, z.ZodType> = new Map<string, z.ZodType>([
  ['session.link', linkedSchema],
  ['session.unlink', unlinkedSchema],
  ['session.create', dispatchedSchema],
  ['session.send', dispatchedSchema],
  ['session.fork', dispatchedSchema],
  ['session.moveToWorktree', movedSchema],
  ['session.markDone', dispatchedSchema],
  ['session.track', dispatchedSchema],
  ['memory.save', memorySavedSchema],
  ['knowledge.save', knowledgeSavedSchema],
  ['schedule.create', scheduledSchema],
  ['schedule.update', scheduledSchema],
  ['notify.send', notifiedSchema],
  ['usage.read', usageSchema],
  ['projects.list', projectsListedSchema],
  ['session.list', sessionsListedSchema],
  ['models.list', modelPreferencesSchema],
  ['models.search', modelsFoundSchema],
  ['memory.list', memoriesListedSchema],
  ['knowledge.list', knowledgeListedSchema],
  ['schedule.list', scheduleListedSchema],
  ['browser.open', pageOpenedSchema],
  ['browser.capture', screenshotSchema],
  ['memory.read', memoryReadSchema],
  ['memory.delete', deletedSchema],
  ['knowledge.show', knowledgeShownSchema],
  ['knowledge.delete', deletedSchema],
  ['session.status', sessionStatusSchema],
  ['session.messages', sessionMessagesSchema],
  ['pr.watch', prWatchedSchema],
  ['pr.unwatch', prUnwatchedSchema],
  ['wait.start', waitStartedSchema],
  ['wait.list', waitListedSchema],
  ['wait.stop', waitStoppedSchema],
  ['work.name', workNamedSchema],
  ['file.open', fileOpenedSchema],
  ['schedule.run', scheduleRanSchema],
  ['schedule.delete', scheduleDeletedSchema],
  ['schedule.toggle', scheduledSchema],
  ['browser.snapshot', browserSnapshotSchema],
  ['browser.click', browserClickedSchema],
  ['browser.type', browserTypedSchema],
  ['browser.select', browserSelectedSchema],
  ['browser.scroll', browserScrolledSchema],
  ['browser.back', browserNavigatedSchema],
  ['browser.forward', browserNavigatedSchema],
  ['browser.inspect', browserInspectedSchema],
  ['browser.resize', browserResizedSchema],
  ['browser.close', browserClosedSchema],
  ['workflow.check', workflowCheckedSchema],
  ['workflow.status', workflowRunSchema],
  ['workflow.result', workflowResultSchema],
  ['workflow.list', workflowListedSchema],
  ['workflow.stop', workflowStoppedSchema],
  ['workflow.resume', workflowStoppedSchema],
  ['workflow.save', workflowSavedSchema],
  ['lead.brief', z.union([leadBriefSavedSchema, leadBriefReadSchema])],
  ['lead.digest', leadDigestSchema],
]);

export const hasOpenChamberView = (envelope: OpenChamberEnvelope): boolean => {
  if (!envelope.ok) return false;
  const schema = VIEW_SCHEMAS.get(envelope.action);
  return schema ? schema.safeParse(envelope.data).success : false;
};
const secretRunSchema = z.object({
  answer: z.union([
    z.object({
      status: z.literal('ran'),
      outcome: z.enum(['exited', 'timeout', 'killed', 'not-started']).catch('killed'),
      exitCode: z.number().int().nullable().catch(null),
    }),
    z.object({ status: z.literal('declined') }),
    z.object({ answered: z.literal(false) }),
  ]),
  stdout: z.string().optional().catch(undefined),
  stderr: z.string().optional().catch(undefined),
  error: z.string().optional().catch(undefined),
  notSaved: z.array(z.string()).optional().catch(undefined),
});

type SecretRunVerbKey =
  | 'chat.toolPart.openchamber.action.secretRun'
  | 'chat.toolPart.openchamber.action.secretRunFailed'
  | 'chat.toolPart.openchamber.action.secretRunTimedOut'
  | 'chat.toolPart.openchamber.action.secretRunNotStarted'
  | 'chat.toolPart.openchamber.action.secretRunStopped'
  | 'chat.toolPart.openchamber.action.secretRunDeclined'
  | 'chat.toolPart.openchamber.action.secretRunNotRun'
  | 'chat.toolPart.openchamber.action.secretRequestSaved'
  | 'chat.toolPart.openchamber.action.secretRequestDeclined'
  | 'chat.toolPart.openchamber.action.secretRequestNotGiven';

const secretRequestSchema = z.object({
  answer: z.union([
    z.object({ status: z.literal('saved'), file: z.string().optional().catch(undefined) }),
    z.object({ status: z.literal('declined') }),
    z.object({ answered: z.literal(false) }),
  ]),
});

export const secretRowView = (
  envelope: Pick<OpenChamberEnvelope, 'ok' | 'action'> & { data?: unknown } | null,
): { key: SecretRunVerbKey; code?: number; output?: string; file?: string; notSaved?: string[] } | null => {
  if (envelope?.ok !== true) return null;
  if (envelope.action === 'secret.request') {
    const request = secretRequestSchema.safeParse(envelope.data);
    if (!request.success) return null;
    const { answer } = request.data;
    if ('answered' in answer) return { key: 'chat.toolPart.openchamber.action.secretRequestNotGiven' };
    if (answer.status === 'declined') return { key: 'chat.toolPart.openchamber.action.secretRequestDeclined' };
    return { key: 'chat.toolPart.openchamber.action.secretRequestSaved', file: answer.file };
  }
  if (envelope.action !== 'secret.run') return null;
  const parsed = secretRunSchema.safeParse(envelope.data);
  if (!parsed.success) return null;
  const { answer, stdout = '', stderr = '', error = '', notSaved = [] } = parsed.data;
  const output = [stdout, stderr, error].map((part) => part.trimEnd()).filter(Boolean).join('\n');
  if ('answered' in answer) return { key: 'chat.toolPart.openchamber.action.secretRunNotRun', output };
  if (answer.status === 'declined') return { key: 'chat.toolPart.openchamber.action.secretRunDeclined', output };
  const saveFailed = notSaved.length > 0 ? { notSaved } : {};
  if (answer.outcome === 'timeout') return { key: 'chat.toolPart.openchamber.action.secretRunTimedOut', output, ...saveFailed };
  if (answer.outcome === 'not-started') return { key: 'chat.toolPart.openchamber.action.secretRunNotStarted', output, ...saveFailed };
  if (answer.outcome === 'killed' || answer.exitCode === null) return { key: 'chat.toolPart.openchamber.action.secretRunStopped', output, ...saveFailed };
  if (answer.exitCode !== 0) return { key: 'chat.toolPart.openchamber.action.secretRunFailed', code: answer.exitCode, output, ...saveFailed };
  return { key: 'chat.toolPart.openchamber.action.secretRun', output, ...saveFailed };
};

export const OPENCHAMBER_ACTION_VERB_KEYS = {
  'projects.list': 'chat.toolPart.openchamber.action.projectsList',
  'models.list': 'chat.toolPart.openchamber.action.modelsList',
  'models.search': 'chat.toolPart.openchamber.action.modelsSearch',
  'session.list': 'chat.toolPart.openchamber.action.sessionList',
  'session.create': 'chat.toolPart.openchamber.action.sessionCreate',
  'session.send': 'chat.toolPart.openchamber.action.sessionSend',
  'session.fork': 'chat.toolPart.openchamber.action.sessionFork',
  'session.status': 'chat.toolPart.openchamber.action.sessionStatus',
  'session.messages': 'chat.toolPart.openchamber.action.sessionMessages',
  'session.moveToWorktree': 'chat.toolPart.openchamber.action.sessionMoveToWorktree',
  'session.link': 'chat.toolPart.openchamber.action.sessionLink',
  'session.unlink': 'chat.toolPart.openchamber.action.sessionUnlink',
  'session.markDone': 'chat.toolPart.openchamber.action.sessionMarkDone',
  'session.track': 'chat.toolPart.openchamber.action.sessionTrack',
  'pr.watch': 'chat.toolPart.openchamber.action.prWatch',
  'pr.unwatch': 'chat.toolPart.openchamber.action.prUnwatch',
  'wait.list': 'chat.toolPart.openchamber.action.waitList',
  'wait.start': 'chat.toolPart.openchamber.action.waitStart',
  'wait.stop': 'chat.toolPart.openchamber.action.waitStop',
  'work.name': 'chat.toolPart.openchamber.action.workName',
  'file.open': 'chat.toolPart.openchamber.action.fileOpen',
  'schedule.list': 'chat.toolPart.openchamber.action.scheduleList',
  'schedule.create': 'chat.toolPart.openchamber.action.scheduleCreate',
  'schedule.update': 'chat.toolPart.openchamber.action.scheduleUpdate',
  'schedule.run': 'chat.toolPart.openchamber.action.scheduleRun',
  'schedule.delete': 'chat.toolPart.openchamber.action.scheduleDelete',
  'schedule.toggle': 'chat.toolPart.openchamber.action.scheduleToggle',
  'knowledge.list': 'chat.toolPart.openchamber.action.knowledgeList',
  'knowledge.save': 'chat.toolPart.openchamber.action.knowledgeSave',
  'knowledge.delete': 'chat.toolPart.openchamber.action.knowledgeDelete',
  'knowledge.show': 'chat.toolPart.openchamber.action.knowledgeShow',
  'memory.read': 'chat.toolPart.openchamber.action.memoryRead',
  'memory.list': 'chat.toolPart.openchamber.action.memoryList',
  'memory.save': 'chat.toolPart.openchamber.action.memorySave',
  'memory.delete': 'chat.toolPart.openchamber.action.memoryDelete',
  'notify.send': 'chat.toolPart.openchamber.action.notifySend',
  'usage.read': 'chat.toolPart.openchamber.action.usageRead',
  'browser.open': 'chat.toolPart.openchamber.action.browserOpen',
  'browser.snapshot': 'chat.toolPart.openchamber.action.browserSnapshot',
  'browser.click': 'chat.toolPart.openchamber.action.browserClick',
  'browser.type': 'chat.toolPart.openchamber.action.browserType',
  'browser.select': 'chat.toolPart.openchamber.action.browserSelect',
  'browser.scroll': 'chat.toolPart.openchamber.action.browserScroll',
  'browser.back': 'chat.toolPart.openchamber.action.browserBack',
  'browser.forward': 'chat.toolPart.openchamber.action.browserForward',
  'browser.inspect': 'chat.toolPart.openchamber.action.browserInspect',
  'browser.capture': 'chat.toolPart.openchamber.action.browserCapture',
  'browser.resize': 'chat.toolPart.openchamber.action.browserResize',
  'browser.close': 'chat.toolPart.openchamber.action.browserClose',
  'image.generate': 'chat.toolPart.openchamber.action.imageGenerate',
  'render.page': 'chat.toolPart.openchamber.action.renderPage',
  'secret.request': 'chat.toolPart.openchamber.action.secretRequest',
  'secret.run': 'chat.toolPart.openchamber.action.secretCommand',
  'secret.forget': 'chat.toolPart.openchamber.action.secretForget',
  'secret.list': 'chat.toolPart.openchamber.action.secretList',
  'workflow.check': 'chat.toolPart.openchamber.action.workflowCheck',
  'workflow.run': 'chat.toolPart.openchamber.action.workflowRun',
  'workflow.status': 'chat.toolPart.openchamber.action.workflowStatus',
  'workflow.result': 'chat.toolPart.openchamber.action.workflowResult',
  'workflow.stop': 'chat.toolPart.openchamber.action.workflowStop',
  'workflow.resume': 'chat.toolPart.openchamber.action.workflowResume',
  'workflow.save': 'chat.toolPart.openchamber.action.workflowSave',
  'workflow.list': 'chat.toolPart.openchamber.action.workflowList',
  'squad.create': 'chat.toolPart.openchamber.action.squadCreate',
  'squad.list': 'chat.toolPart.openchamber.action.squadList',
  'squad.status': 'chat.toolPart.openchamber.action.squadStatus',
  'squad.configure': 'chat.toolPart.openchamber.action.squadConfigure',
  'squad.enqueue': 'chat.toolPart.openchamber.action.squadEnqueue',
  'squad.resolve': 'chat.toolPart.openchamber.action.squadResolve',
  'squad.close': 'chat.toolPart.openchamber.action.squadClose',
  'squad.accept': 'chat.toolPart.openchamber.action.squadAccept',
  'squad.rework': 'chat.toolPart.openchamber.action.squadRework',
  'squad.knowledge': 'chat.toolPart.openchamber.action.squadKnowledge',
  'squad.message': 'chat.toolPart.openchamber.action.squadMessage',
  'squad.messages': 'chat.toolPart.openchamber.action.squadMessages',
  'squad.answer': 'chat.toolPart.openchamber.action.squadAnswer',
  'squad.pause': 'chat.toolPart.openchamber.action.squadPause',
  'squad.resume': 'chat.toolPart.openchamber.action.squadResume',
  'squad.stop': 'chat.toolPart.openchamber.action.squadStop',
  'squad.result': 'chat.toolPart.openchamber.action.squadResult',
  'map.write': 'chat.toolPart.openchamber.action.mapWrite',
  'map.read': 'chat.toolPart.openchamber.action.mapRead',
  'map.list': 'chat.toolPart.openchamber.action.mapList',
  'machines.list': 'chat.toolPart.openchamber.action.machinesList',
  'session.archive': 'chat.toolPart.openchamber.action.sessionArchive',
  'watch.start': 'chat.toolPart.openchamber.action.watchStart',
  'watch.list': 'chat.toolPart.openchamber.action.watchList',
  'watch.read': 'chat.toolPart.openchamber.action.watchRead',
  'watch.stop': 'chat.toolPart.openchamber.action.watchStop',
  'workflow.advance': 'chat.toolPart.openchamber.action.workflowAdvance',
  'workflow.answer': 'chat.toolPart.openchamber.action.workflowAnswer',
  'lead.publish': 'chat.toolPart.openchamber.action.leadPublish',
  'lead.board': 'chat.toolPart.openchamber.action.leadBoard',
  'lead.landing': 'chat.toolPart.openchamber.action.leadLanding',
  'lead.budget': 'chat.toolPart.openchamber.action.leadBudget',
  'lead.team': 'chat.toolPart.openchamber.action.leadTeam',
  'lead.decisions': 'chat.toolPart.openchamber.action.leadDecisions',
  'browser.hover': 'chat.toolPart.openchamber.action.browserHover',
  'browser.press': 'chat.toolPart.openchamber.action.browserPress',
  'browser.drag': 'chat.toolPart.openchamber.action.browserDrag',
  'browser.upload': 'chat.toolPart.openchamber.action.browserUpload',
  'browser.dialog': 'chat.toolPart.openchamber.action.browserDialog',
  'browser.wait': 'chat.toolPart.openchamber.action.browserWait',
  'actions.list': 'chat.toolPart.openchamber.action.actionsList',
  'actions.logs': 'chat.toolPart.openchamber.action.actionsLogs',
  'actions.run': 'chat.toolPart.openchamber.action.actionsRun',
  'actions.stop': 'chat.toolPart.openchamber.action.actionsStop',
  'folder.create': 'chat.toolPart.openchamber.action.folderCreate',
  'folder.list': 'chat.toolPart.openchamber.action.folderList',
  'folder.move': 'chat.toolPart.openchamber.action.folderMove',
  'report.send': 'chat.toolPart.openchamber.action.reportSend',
  'schedule.status': 'chat.toolPart.openchamber.action.scheduleStatus',
  'terminal.list': 'chat.toolPart.openchamber.action.terminalList',
  'terminal.read': 'chat.toolPart.openchamber.action.terminalRead',
  'lead.digest': 'chat.toolPart.openchamber.action.leadDigest',
} as const;

const VERB_KEYS = new Map(Object.entries(OPENCHAMBER_ACTION_VERB_KEYS));

const landingAskedSchema = z.object({ runId: z.string() });

export const openChamberVerbKey = (envelope: { action: string; data?: unknown } | null | undefined, input: ToolInput | undefined) => {
  if (envelope?.action === 'lead.brief') return leadBriefVerbKey(envelope.data, input);
  if (envelope?.action === 'lead.landing' && landingAskedSchema.safeParse(envelope.data).success) return 'chat.toolPart.openchamber.action.leadLandingAsk';
  return envelope ? VERB_KEYS.get(envelope.action) : undefined;
};

export const isLeadToolAction = (action: string) => action === 'lead.brief' || action === 'lead.digest';

const briefEditSchema = z.object({ find: z.string(), replace: z.string() });
const briefEditsSchema = z.union([z.array(briefEditSchema), jsonText.pipe(z.array(briefEditSchema))]).optional().catch(undefined);
const briefStrandSchema = z.object({ id: z.string(), text, close: z.boolean().optional().catch(undefined) });
const briefStrandsSchema = z.union([z.array(briefStrandSchema), jsonText.pipe(z.array(briefStrandSchema))]).optional().catch(undefined);
const leadBriefFields = z.object({ brief: text, edits: briefEditsSchema, strands: briefStrandsSchema });
const leadBriefCallSchema = leadBriefFields.extend({ parameters: leadBriefFields.optional().catch(undefined) }).catch({});

export const readLeadBriefCall = (input: ToolInput | undefined) => {
  const parsed = leadBriefCallSchema.parse(input ?? {});
  return { brief: parsed.parameters?.brief ?? parsed.brief, edits: parsed.parameters?.edits ?? parsed.edits ?? [], strands: parsed.parameters?.strands ?? parsed.strands ?? [] };
};

const leadBriefVerbKey = (data: unknown, input: ToolInput | undefined) => {
  if (leadBriefSavedSchema.safeParse(data).success) return 'chat.toolPart.openchamber.action.leadBriefSave';
  if (leadBriefReadSchema.safeParse(data).success) return 'chat.toolPart.openchamber.action.leadBriefRead';
  const call = readLeadBriefCall(input);
  return call.brief || call.edits.length > 0 || call.strands.length > 0 ? 'chat.toolPart.openchamber.action.leadBriefSave' : 'chat.toolPart.openchamber.action.leadBrief';
};

const callFields = z.object({
  projectId: text,
  directory: text,
  title: text,
  body: text,
  carry: z.array(z.string()).optional().catch(undefined),
  kind: z.enum(['note', 'todo', 'plan']).optional().catch(undefined),
});
const callInputSchema = callFields.extend({ parameters: callFields.optional().catch(undefined) }).catch({});

export type OpenChamberCallInput = z.infer<typeof callFields>;

export const readOpenChamberCallInput = (input: ToolInput | undefined): OpenChamberCallInput => {
  const parsed = callInputSchema.parse(input ?? {});
  return {
    projectId: parsed.parameters?.projectId ?? parsed.projectId,
    directory: parsed.parameters?.directory ?? parsed.directory,
    title: parsed.parameters?.title ?? parsed.title,
    body: parsed.parameters?.body ?? parsed.body,
    carry: parsed.parameters?.carry ?? parsed.carry,
    kind: parsed.parameters?.kind ?? parsed.kind,
  };
};
