import { z } from 'zod';
import { binding } from '../../../native.js';
import type { createOwnReplies as create } from '../../../../contracts/lib/workflows/webhooks/own-replies.js';

export const GITHUB_REPLY_MARKER = '<!-- openchamber-workflow-reply -->';
const url = z.string().optional();
const github = z.object({ comment: z.object({ body: z.string().optional(), html_url: url }) });
const linear = z.object({ type: z.literal('Comment'), url, data: z.object({ url }).optional() });
const replies = binding<(options: {
  clock(): number; marker: string; github: typeof github; linear: typeof linear;
}) => { remember(url: string): void; isOwnReply: ReturnType<typeof create>['isOwnReply'] }>('spaces.replies');

export const createOwnReplies: typeof create = ({ now = Date.now } = {}) => {
  const { remember, isOwnReply } = replies({ clock: now, marker: GITHUB_REPLY_MARKER, github, linear });
  const wrap: ReturnType<typeof create>['wrap'] = post => async (target, text) => {
    const body = target.provider === 'github' ? `${text}\n\n${GITHUB_REPLY_MARKER}` : text;
    const result = await post(target, body);
    remember(result.url);
    return result;
  };
  return { wrap, isOwnReply };
};
