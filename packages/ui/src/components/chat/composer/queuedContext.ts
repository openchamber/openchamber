import type { QueuedContextPart } from '@/stores/messageQueueStore';
import type { SyntheticContextPart } from '@/sync/input-store';
import { CONTEXT_METADATA_KEY, draftFromContextPayload } from '@/lib/messages/contextParts';
import type { ComposerReference } from './composerReferences';
import type { SessionReference } from './sessionReferences';

type QueuedComment = NonNullable<ReturnType<typeof draftFromContextPayload>>;

type ReadQueuedContext = {
    synthetic: SyntheticContextPart[];
    references: ComposerReference[];
    mentions: SessionReference[];
    comments: QueuedComment[];
};

export function readQueuedContext(context: readonly QueuedContextPart[]): ReadQueuedContext {
    const synthetic: SyntheticContextPart[] = [];
    const comments: QueuedComment[] = [];
    const restored: Exclude<ComposerReference, { kind: 'shared-page' }>[] = [];
    const sharedPages: ComposerReference[] = [];
    const mentions: SessionReference[] = [];
    for (const part of context) {
        if (part.kind === 'synthetic') {
            synthetic.push({ text: part.text, synthetic: true, ...(part.id && { id: part.id }) });
            continue;
        }
        if (part.kind !== 'context') continue;
        const payload = part.metadata[CONTEXT_METADATA_KEY];
        if (payload.kind === 'shared-page') {
            sharedPages.push({
                kind: 'shared-page',
                shareKey: payload.receivedId ?? payload.host,
                receivedId: payload.receivedId,
                host: payload.host,
                title: payload.title || null,
                opened: payload.opened,
                contextText: part.text,
            });
        } else if (payload.kind === 'repository-issue') {
            restored.push({
                kind: 'repository-issue',
                ...(payload.provider ? { provider: payload.provider } : {}),
                number: payload.number,
                title: payload.title,
                url: payload.url,
                contextText: part.text,
            });
        } else if (payload.kind === 'repository-discussion') {
            restored.push({
                kind: 'repository-discussion',
                provider: payload.provider,
                number: payload.number,
                title: payload.title,
                url: payload.url,
                contextText: part.text,
            });
        } else if (payload.kind === 'change-request') {
            const reference: Extract<ComposerReference, { kind: 'change-request' }> = {
                kind: 'change-request',
                provider: payload.provider ?? 'github',
                number: payload.number,
                title: payload.title,
                url: payload.url,
                head: '',
                base: '',
                includeDiff: false,
                contextText: part.text,
            };
            if (payload.sourceLinks) reference.sourceLinks = payload.sourceLinks;
            restored.push(reference);
        } else if (payload.kind === 'tracker-item') {
            const reference: Extract<ComposerReference, { kind: 'tracker-item' }> = {
                kind: 'tracker-item',
                provider: payload.provider,
                identifier: payload.identifier,
                title: payload.title,
                url: payload.url,
                contextText: part.text,
            };
            if (payload.instance) reference.instance = payload.instance;
            restored.push(reference);
        } else if (payload.kind === 'session') {
            mentions.push({ kind: 'session', sessionId: payload.sessionId, title: payload.title, contextText: part.text });
        } else if (payload.kind === 'session-message') {
            mentions.push({
                kind: 'session-message',
                sessionId: payload.sessionId,
                messageId: payload.messageId,
                sessionTitle: payload.sessionTitle,
                excerpt: payload.excerpt,
                contextText: part.text,
            });
        } else if (payload.kind === 'guest-issue' || payload.kind === 'guest-pr') {
            restored.push({
                kind: 'guest',
                providerId: payload.providerId,
                id: payload.id,
                title: payload.title,
                url: payload.url,
                contextText: part.text,
                thread: payload.kind === 'guest-pr' ? 'pull' : 'issue',
                data: payload.data,
            });
        } else {
            const draft = draftFromContextPayload(payload);
            if (draft) comments.push(draft);
        }
    }
    return { synthetic, references: [...restored, ...sharedPages], mentions, comments };
}
