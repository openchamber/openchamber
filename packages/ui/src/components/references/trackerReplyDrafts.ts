import { getRuntimeKey } from '@/lib/runtime-switch';

const DRAFT_LIMIT = 20;
const drafts = new Map<string, string>();

export const trackerReplyDraftKey = (provider: string, account: string, itemId: string) =>
    JSON.stringify([getRuntimeKey(), provider, account, itemId]);

export const trackerReplyDraft = (key: string) => drafts.get(key);

export const rememberTrackerReplyDraft = (key: string, text: string) => {
    drafts.delete(key);
    if (text.length === 0) return;
    drafts.set(key, text);
    const oldest = drafts.keys().next();
    if (drafts.size > DRAFT_LIMIT && !oldest.done) drafts.delete(oldest.value);
};

export const forgetTrackerReplyDraft = (key: string) => { drafts.delete(key); };
