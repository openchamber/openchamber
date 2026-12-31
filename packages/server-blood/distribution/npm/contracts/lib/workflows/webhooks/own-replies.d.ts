import type { PostWebhookReply } from './reply.js';
import type { JsonRecord, WebhookProvider } from './providers.js';
export declare const GITHUB_REPLY_MARKER = "<!-- openchamber-workflow-reply -->";
export declare const createOwnReplies: ({ now }?: {
    now?: () => number;
}) => {
    wrap: (post: PostWebhookReply) => PostWebhookReply;
    isOwnReply: (provider: WebhookProvider, json: JsonRecord | null) => boolean;
};
