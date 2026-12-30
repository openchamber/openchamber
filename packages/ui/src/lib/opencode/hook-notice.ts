import { z } from 'zod';
import { HOOK_EVENT_NAMES, type HookEventName } from '../hook-events';
import type { Metadata } from './model';

const sensitiveLabel = /(?:bearer\s|:\/\/[^/\s"]+@|(?:password|token|secret(?:[_-]?key)?|authorization|--auth|access[_-]?key(?:[_-]?id)?|api[_-]?key|private[_-]?key|cookie)["'\s:=]|auth["']?\s*[:=]|gh[pousr]_|github_pat_|sk-[a-z0-9]{16})/i;
const publicLabel = z.string().max(120).refine((value) => !sensitiveLabel.test(value)
  && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value));

const usageSchema = z.object({
  version: z.literal(1),
  component: z.literal('hindsight'),
  code: z.literal('usage'),
  recall: z.enum(['start', 'late', 'failed', 'missing']),
  docs: z.enum(['updated', 'current', 'not_applicable', 'missing']),
  memory: z.enum(['retained', 'no_change', 'already_recorded', 'privacy', 'failed', 'missing']),
  topic: publicLabel.max(64).regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/)
    .refine((value) => !/(?:^|-)(?:sk|gh[pousr]|github-pat|token|secret(?:-?key)?|password|passwd|credential|authorization|bearer|cookie|(?:api|private|access)-?key(?:-?id)?)(?:-|$)|[a-z0-9]{25}|\d{7}/.test(value))
    .optional().catch(undefined),
});

const resultSchema = z.union([usageSchema, z.object({
  version: z.literal(1),
  component: z.enum(['guard', 'memory', 'question', 'graph', 'child', 'hindsight']),
  code: z.enum(['prepared', 'published', 'checked', 'approval_required', 'skipped', 'no_auto_save',
    'question_clear', 'question_pending', 'checking', 'unverified']),
})]);

function matchesEvent(event: HookEventName, { component, code }: z.infer<typeof resultSchema>) {
  switch (event) {
    case 'SessionStart':
      return component !== 'question' && (code === 'prepared' || code === 'skipped' || (component === 'memory' && code === 'checked'));
    case 'UserPromptSubmit':
      return (component === 'question' && code === 'checked')
        || ((component === 'memory' || component === 'hindsight') && (code === 'published' || code === 'skipped'));
    case 'PreToolUse':
      return (component === 'guard' && (code === 'checked' || code === 'approval_required'))
        || (component === 'graph' && (code === 'prepared' || code === 'skipped'));
    case 'PreCompact':
    case 'Interrupt':
    case 'SessionEnd':
      return component === 'memory' && (code === 'checked' || code === 'skipped');
    case 'Stop':
      return (component === 'memory' && code === 'no_auto_save')
        || (component === 'question' && (code === 'question_clear' || code === 'question_pending'))
        || (component === 'hindsight' && ['usage', 'checking', 'unverified', 'skipped'].includes(code));
    default:
      return false;
  }
}

const statusSchema = z.enum(['ok', 'blocked', 'error']);
const outcomeSchema = z.object({
  hookId: publicLabel.regex(/^[a-zA-Z0-9._-]{1,80}$/).catch(''),
  hookName: publicLabel.catch(''),
  scope: z.enum(['global', 'user', 'project', '']).catch(''),
  status: statusSchema,
  warning: z.literal(true).optional(),
  exitCode: z.number().int().optional(),
  timedOut: z.boolean().optional(),
  failure: z.enum(['launch', 'invalid', 'overflow']).optional().catch(undefined),
  notice: resultSchema.optional().catch(undefined),
});

export const hookNoticeSchema = z.object({
  kind: z.literal('hook').default('hook'),
  unsupported: z.boolean().optional(),
  count: z.number().int().positive().optional().catch(undefined),
  event: z.enum([...HOOK_EVENT_NAMES, 'unknown']).catch('unknown'),
  status: statusSchema,
  warning: z.literal(true).optional(),
  failure: z.enum(['timeout', 'unavailable', 'invalid']).optional().catch(undefined),
  effect: z.enum(['allow', 'ask', 'deny']).optional().catch(undefined),
  outcomes: z.array(outcomeSchema).default([]),
}).transform((card) => {
  if (card.event !== 'PermissionRequest') delete card.effect;
  if (card.event !== 'Stop') {
    delete card.unsupported;
    delete card.count;
  }
  for (const row of card.outcomes) {
    if (row.timedOut || row.failure || (row.exitCode !== undefined && row.exitCode !== 0 && !(card.event === 'Stop' && row.exitCode === 2 && row.warning))) {
      if (row.status !== 'blocked') row.status = 'error';
      delete row.warning;
    }
    if (row.status !== 'ok' || row.warning || row.exitCode !== 0 || !row.notice
      || card.event === 'unknown' || !matchesEvent(card.event, row.notice)) {
      delete row.notice;
    } else if (row.notice.code === 'usage' && row.notice.memory !== 'retained') {
      delete row.notice.topic;
    }
  }
  if (card.failure || card.outcomes.some((row) => row.status === 'error' && !row.warning)) {
    card.status = 'error';
    delete card.warning;
  } else if (card.effect === 'deny' || card.outcomes.some((row) => row.status === 'blocked')) {
    card.status = 'blocked';
    delete card.warning;
  } else if (card.status === 'ok' && (card.warning || card.outcomes.some((row) => row.warning))) {
    card.status = 'error';
    card.warning = true;
  }
  return { ...card, text: '' };
});

export type HookNotice = z.infer<typeof hookNoticeSchema>;

export function readHookNotice(metadata: Metadata): HookNotice | undefined {
  if (metadata.source !== 'openchamber-hooks') return;
  if (metadata.hook_event === 'SessionStart' && !('hookNotice' in metadata)) return;
  const parsed = hookNoticeSchema.safeParse(metadata.hookNotice);
  if (parsed.success) return parsed.data;
  return { kind: 'hook', event: 'unknown', status: 'error', failure: 'invalid', outcomes: [], text: '' };
}
