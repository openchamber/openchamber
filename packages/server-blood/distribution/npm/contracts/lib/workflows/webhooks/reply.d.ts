import type { WorkflowReplyCall, WorkflowReplyResult } from '../sandbox.js';
import type { WorkflowRun } from '../store.js';
export type WebhookReplyTarget = {
    provider: 'github';
    host: string;
    owner: string;
    repo: string;
    number: number;
} | {
    provider: 'linear';
    workspaceId: string;
    issueId: string;
};
export type PostWebhookReply = (target: WebhookReplyTarget, text: string) => Promise<{
    url: string;
}>;
export declare const webhookReplyTarget: (run: Pick<WorkflowRun, 'args' | 'fromTrigger'>) => WebhookReplyTarget;
interface WorkflowRepliesOptions {
    post: PostWebhookReply;
    forcedReadOnly: () => boolean;
    persist: (run: WorkflowRun, options?: {
        immediate?: boolean;
    }) => Promise<void>;
    log: (run: WorkflowRun, message: string, notify?: boolean) => void;
    now: () => number;
}
export declare const createWorkflowReplies: ({ post, forcedReadOnly, persist, log, now }: WorkflowRepliesOptions) => (run: WorkflowRun, call: WorkflowReplyCall) => Promise<WorkflowReplyResult>;
export {};
