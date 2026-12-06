import { z } from 'zod';

import { isPlainObject, isString } from '../../shared/guards.js';
import { contentHash } from '../agent-call.js';
import type { WorkflowReplyCall, WorkflowReplyResult } from '../sandbox.js';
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

type GitHubBody = z.infer<typeof githubBodySchema>;
type LinearBody = z.infer<typeof linearBodySchema>;

const githubTarget = (body: GitHubBody): WebhookReplyTarget => {
  const number = (body?.issue ?? body?.pull_request)?.number;
  if (!body || !number) throw new WebhookReplyRefused('This event is not about an issue or pull request');
  const [owner, repo, ...rest] = body.repository.full_name.split('/');
  const host = URL.canParse(body.repository.html_url) ? new URL(body.repository.html_url).hostname.toLowerCase() : '';
  if (!owner || !repo || rest.length > 0 || !host) throw new WebhookReplyRefused('The event does not name its repository');
  return { provider: 'github', host, owner, repo, number };
};

const linearTarget = (body: LinearBody): WebhookReplyTarget => {
  const issueId = body?.type === 'Comment' ? body.data.issueId : body?.type === 'Issue' ? body.data.id : undefined;
  if (!body || !issueId) throw new WebhookReplyRefused('This event is not about a Linear issue');
  return { provider: 'linear', workspaceId: body.organizationId, issueId };
};

export const webhookReplyTarget = (run: Pick<WorkflowRun, 'args' | 'fromTrigger'>): WebhookReplyTarget => {
  const args = run.fromTrigger ? webhookArgsSchema.safeParse(run.args) : null;
  if (!args?.success) throw new WebhookReplyRefused(NOT_A_WEBHOOK_RUN);
  const { trigger } = args.data;
  return trigger.provider === 'github' ? githubTarget(trigger.body) : linearTarget(trigger.body);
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
  const findSaved = (run: WorkflowRun, key: string) => {
    const own = savedUrl(run.steps.find((step) => step.key === key));
    if (own) return own;
    const carried = run.carried?.steps ?? [];
    const index = carried.findIndex((step) => step.key === key && savedUrl(step));
    if (index === -1) return null;
    const [step] = carried.splice(index, 1);
    if (!step) return null;
    run.steps.push({ ...step, replayed: true });
    return savedUrl(step);
  };

  return async (run: WorkflowRun, call: WorkflowReplyCall): Promise<WorkflowReplyResult> => {
    const key = replyKey(call);
    const saved = findSaved(run, key);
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
