import { z } from 'zod';

import type { PostWebhookReply } from './reply.js';
import type { JsonRecord, WebhookProvider } from './providers.js';

export const GITHUB_REPLY_MARKER = '<!-- openchamber-workflow-reply -->';
const REMEMBER_MS = 60 * 60_000;

const githubCommentSchema = z.object({ comment: z.object({ body: z.string().optional(), html_url: z.string().optional() }) });
const linearCommentSchema = z.object({ type: z.literal('Comment'), url: z.string().optional(), data: z.object({ url: z.string().optional() }).optional() });

export const createOwnReplies = ({ now = Date.now }: { now?: () => number } = {}) => {
  const posted = new Map<string, number>();

  const remember = (url: string) => {
    const at = now();
    for (const [known, postedAt] of posted) if (at - postedAt > REMEMBER_MS) posted.delete(known);
    posted.set(url, at);
  };

  const recent = (url: string | undefined) => {
    const at = url ? posted.get(url) : undefined;
    return at !== undefined && now() - at <= REMEMBER_MS;
  };

  const wrap = (post: PostWebhookReply): PostWebhookReply => async (target, text) => {
    const answer = await post(target, target.provider === 'github' ? `${text}\n\n${GITHUB_REPLY_MARKER}` : text);
    remember(answer.url);
    return answer;
  };

  const isOwnReply = (provider: WebhookProvider, json: JsonRecord | null) => {
    if (provider === 'github') {
      const comment = githubCommentSchema.safeParse(json).data?.comment;
      return Boolean(comment && (comment.body?.includes(GITHUB_REPLY_MARKER) || recent(comment.html_url)));
    }
    if (provider === 'linear') {
      const event = linearCommentSchema.safeParse(json).data;
      return Boolean(event && (recent(event.url) || recent(event.data?.url)));
    }
    return false;
  };

  return { wrap, isOwnReply };
};
