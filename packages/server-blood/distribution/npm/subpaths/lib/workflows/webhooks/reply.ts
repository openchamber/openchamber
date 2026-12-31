import { binding } from '../../../native.js';
import { z } from 'zod';

import { isPlainObject, isString } from '../../shared/guards.js';
import { contentHash } from '../agent-call.js';
import type { WorkflowReplyCall, WorkflowReplyResult } from '../../../../contracts/lib/workflows/sandbox.js';
import type { WorkflowRun, WorkflowStep } from '../store.js';

export type WebhookReplyTarget =
  | { provider: 'github'; host: string; owner: string; repo: string; number: number }
  | { provider: 'linear'; workspaceId: string; issueId: string };

export type PostWebhookReply = (target: WebhookReplyTarget, text: string) => Promise<{ url: string }>;

class WebhookReplyRefused extends Error {}

const NOT_A_WEBHOOK_RUN = 'reply() works only in a run started by a GitHub or Linear webhook';

const issueNumber = z.object({ number: z.number().int().positive() }).nullish().catch(null);

const githubBodySchema = z.object({
  repository: z.object({ full_name: z.string(), html_url: z.string() }),
  issue: issueNumber,
  pull_request: issueNumber,
}).nullable().catch(null);

const linearBodySchema = z.object({
  type: z.string(),
  organizationId: z.string().min(1),
  data: z.object({ id: z.string().optional(), issueId: z.string().optional() }),
}).nullable().catch(null);

const webhookArgsSchema = z.object({
  trigger: z.discriminatedUnion('provider', [
    z.object({ kind: z.literal('webhook'), provider: z.literal('github'), body: githubBodySchema }),
    z.object({ kind: z.literal('webhook'), provider: z.literal('linear'), body: linearBodySchema }),
  ]),
});

const target = binding<(input: z.infer<typeof webhookArgsSchema>['trigger']) => WebhookReplyTarget | string>('workflowHook.target');
export const webhookReplyTarget = (run: Pick<WorkflowRun, 'args' | 'fromTrigger'>): WebhookReplyTarget => {
  const args = run.fromTrigger ? webhookArgsSchema.safeParse(run.args) : null;
  if (!args?.success) throw new WebhookReplyRefused(NOT_A_WEBHOOK_RUN);
  const { trigger } = args.data;
  const result = target(trigger);
  if (typeof result === 'string') throw new WebhookReplyRefused(result);
  return result;
};

const replyKey = ({ text, occurrence }: WorkflowReplyCall) => `reply-${contentHash([text])}-${occurrence}`;

const savedUrl = (step: WorkflowStep | undefined) => (step && isPlainObject(step.result) && isString(step.result.url) ? step.result.url : null);

interface WorkflowRepliesOptions {
  post: PostWebhookReply;
  forcedReadOnly: () => boolean;
  persist: (run: WorkflowRun, options?: { immediate?: boolean }) => Promise<void>;
  log: (run: WorkflowRun, message: string, notify?: boolean) => void;
  now: () => number;
}

export const createWorkflowReplies = ({ post, forcedReadOnly, persist, log, now }: WorkflowRepliesOptions) => {
  const replay = binding<(run: WorkflowRun, key: string, url: typeof savedUrl) => string | null>('workflowHook.replay');
  return async (run: WorkflowRun, call: WorkflowReplyCall): Promise<WorkflowReplyResult> => {
    const key = replyKey(call);
    const saved = replay(run, key, savedUrl);
    if (saved) return { url: saved };
    if (forcedReadOnly()) return { error: 'reply() is off: the enterprise policy makes webhook runs read-only' };
    const startedAt = now();
    let url: string;
    try {
      ({ url } = await post(webhookReplyTarget(run), call.text));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!(error instanceof WebhookReplyRefused)) log(run, `A reply failed: ${message}`);
      return { error: message };
    }
    run.steps.push({ key, name: 'reply', phase: call.phase, state: 'completed', startedAt, endedAt: now(), result: { url } });
    log(run, `Replied at ${url}`, false);
    await persist(run, { immediate: true }).catch((error) => {
      console.warn(`[workflows] reply ${key} of ${run.id} was posted but not saved:`, error instanceof Error ? error.message : error);
    });
    return { url };
  };
};
