
import type { JsonValue } from '@openchamber/sdk';
import type { AgentMention } from '@/lib/opencode/model';
import { alignAgentMentions } from '@/lib/messages/agentMentions';
import { queuedAgentMentions } from '@/stores/messageQueueMentions';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import type { SourceControlProvider } from '@/lib/api/types';
import type { InlineCommentDraft } from '@/stores/useInlineCommentDraftStore';
import type { QueuedContextPart, QueuedMessage } from '@/stores/messageQueueStore';
import { withoutShareLinkKeys } from '@/lib/received-pages/link';
import { contextPayloadFromDraft, createContextPart, type ContextPartMetadata, type ContextPartPayload } from '@/lib/messages/contextParts';

export interface OutgoingPart {
    id?: string;
    text: string;
    attachments?: AttachedFile[];
    synthetic?: boolean;
    metadata?: ContextPartMetadata;
}

export interface OutgoingMessage {
    primaryText: string;
    primaryAttachments: AttachedFile[];
    additionalParts: OutgoingPart[];
    agentMentions?: AgentMention[];
    skillNames: string[];
    isEmpty: boolean;
}

export interface QueuedInput {
    text: string;
    agentMention?: string;
    agentMentions?: AgentMention[];
    skills?: readonly string[];
    attachments?: AttachedFile[];
    context?: readonly QueuedContextPart[];
}

export const selectComposerQueue = (messages: readonly QueuedMessage[]): readonly QueuedMessage[] =>
    messages.some((message) => message.scheduledTask || message.action)
        ? messages.filter((message) => !message.scheduledTask && !message.action)
        : messages;

export type ComposerContextReference =
    | { kind: 'repository-issue'; provider?: SourceControlProvider; number: number; title: string; url: string; contextText: string }
    | { kind: 'repository-discussion'; provider: SourceControlProvider; number: number; title: string; url: string; contextText: string }
    | { kind: 'change-request'; provider: SourceControlProvider; number: number; title: string; url: string; sourceLinks?: string[]; context: string }
    | { kind: 'tracker-item'; provider: string; identifier: string; title: string; url: string; instance?: string; contextText: string }
    | {
        kind: 'guest';
        providerId: string;
        id: string;
        title: string;
        url: string;
        contextText: string;
        thread?: 'issue' | 'pull';
        data?: JsonValue;
    }
    | { kind: 'session'; sessionId: string; title: string; contextText: string; messageId?: string }
    | { kind: 'session-message'; sessionId: string; messageId: string; sessionTitle: string; excerpt: string; contextText: string }
    | { kind: 'shared-page'; marker?: string; receivedId: string | null; host: string; title: string; opened: boolean; contextText: string };

export interface ComposerContextInput {
    inlineComments: readonly InlineCommentDraft[];
    synthetic: readonly { text: string; id?: string }[];
    references: readonly ComposerContextReference[];
}

export interface OutgoingMessageInput extends ComposerContextInput {
    queued: readonly QueuedInput[];
    composerText: string | null;
    composerAttachments: readonly AttachedFile[];
}

export interface OutgoingMessageDeps {
    parseAgentMentions: (text: string) => AgentMention[];
    extractFileMentions: (text: string) => { text: string; attachments: AttachedFile[] };
    sanitizeAttachments: (files: readonly AttachedFile[] | undefined) => AttachedFile[];
    collectSkillNames: (text: string) => string[];
}

export function buildOutgoingMessage(
    input: OutgoingMessageInput,
    deps: OutgoingMessageDeps,
): OutgoingMessage {
    // external: #4746 OpenCode delivers additional text parts as synthetic messages hidden by the timeline.
    const texts: string[] = [];
    const primaryAttachments: AttachedFile[] = [];
    const agentMentions: AgentMention[] = [];
    let length = 0;
    const additionalParts: OutgoingPart[] = [];
    const addText = (raw: string, agents: AgentMention[]) => {
        const text = withoutShareLinkKeys(raw);
        if (!text.trim()) return;
        if (texts.length) length += 2;
        for (const { name, source } of alignAgentMentions(raw, text, agents)) {
            agentMentions.push(source ? { name, source: { ...source, start: source.start + length, end: source.end + length } } : { name });
        }
        texts.push(text);
        length += text.length;
    };

    const skillNames: string[] = [];
    const noteSkillNames = (names: readonly string[]) => {
        for (const name of names) {
            if (!skillNames.includes(name)) skillNames.push(name);
        }
    };
    const noteSkills = (text: string) => noteSkillNames(deps.collectSkillNames(text));

    for (const queued of input.queued) {
        noteSkillNames(queued.skills ?? []);
        addText(queued.text, queuedAgentMentions(queued) ?? []);
        primaryAttachments.push(...deps.sanitizeAttachments(queued.attachments));
        additionalParts.push(...queuedContextToParts(queued.context ?? []));
    }

    if (input.composerText !== null) {
        const resolved = deps.extractFileMentions(input.composerText.replace(/^\n+|\n+$/g, ''));
        noteSkills(resolved.text);
        addText(resolved.text, deps.parseAgentMentions(resolved.text));
        primaryAttachments.push(
            ...deps.sanitizeAttachments(input.composerAttachments),
            ...resolved.attachments,
        );
    }
    const primaryText = texts.join('\n\n');

    additionalParts.push(...queuedContextToParts(
        buildComposerContext(input),
    ));

    return {
        primaryText,
        primaryAttachments,
        additionalParts,
        agentMentions: agentMentions.length ? agentMentions : undefined,
        skillNames,
        isEmpty: !primaryText && primaryAttachments.length === 0 && additionalParts.length === 0,
    };
}

export function buildComposerContext(input: ComposerContextInput): QueuedContextPart[] {
    const context: QueuedContextPart[] = [];
    const attach = (part: { text: string; metadata: ContextPartMetadata }) => {
        context.push({ kind: 'context', text: part.text, metadata: part.metadata });
    };

    for (const draft of input.inlineComments) {
        attach(createContextPart(contextPayloadFromDraft(draft)));
    }

    for (const { text, id } of input.synthetic) {
        context.push({ kind: 'synthetic', text, ...(id && { id }) });
    }

    for (const reference of input.references) {
        switch (reference.kind) {
            case 'repository-issue': {
                const { provider, number, title, url, contextText } = reference;
                attach(createContextPart({ kind: 'repository-issue', ...(provider ? { provider } : {}), number, title, url }, contextText));
                break;
            }
            case 'repository-discussion': {
                const { provider, number, title, url, contextText } = reference;
                attach(createContextPart({ kind: 'repository-discussion', provider, number, title, url }, contextText));
                break;
            }
            case 'change-request': {
                const { provider, number, title, url, sourceLinks, context: prContext } = reference;
                const payload: Extract<ContextPartPayload, { kind: 'change-request' }> = { kind: 'change-request', provider, number, title, url };
                if (sourceLinks?.length) payload.sourceLinks = sourceLinks;
                attach(createContextPart(payload, prContext));
                break;
            }
            case 'tracker-item': {
                const { provider, identifier, title, url, instance, contextText } = reference;
                const payload: Extract<ContextPartPayload, { kind: 'tracker-item' }> = { kind: 'tracker-item', provider, identifier, title, url };
                if (instance) payload.instance = instance;
                attach(createContextPart(payload, contextText));
                break;
            }
            case 'guest': {
                const { providerId, id, title, url, contextText, thread, data } = reference;
                const payload: Extract<ContextPartPayload, { kind: 'guest-issue' | 'guest-pr' }> = {
                    kind: thread === 'pull' ? 'guest-pr' : 'guest-issue',
                    providerId,
                    id,
                    title,
                    url,
                };
                if (data !== undefined) {
                    payload.data = data;
                }
                attach(createContextPart(payload, contextText));
                break;
            }
            case 'session': {
                const { sessionId, title, contextText, messageId } = reference;
                const payload: Extract<ContextPartPayload, { kind: 'session' }> = { kind: 'session', sessionId, title };
                if (messageId) payload.messageId = messageId;
                attach(createContextPart(payload, contextText));
                break;
            }
            case 'session-message': {
                const { sessionId, messageId, sessionTitle, excerpt, contextText } = reference;
                attach(createContextPart({ kind: 'session-message', sessionId, messageId, sessionTitle, excerpt }, contextText));
                break;
            }
            case 'shared-page': {
                const { receivedId, host, title, opened, contextText, marker } = reference;
                attach(createContextPart({ kind: 'shared-page', receivedId, host, title, opened, marker },
                    marker ? `${marker}\n${contextText}` : contextText));
                break;
            }
        }
    }

    return context;
}

export function queuedContextToParts(context: readonly QueuedContextPart[]): OutgoingPart[] {
    const parts: OutgoingPart[] = [];
    for (const part of context) {
        if (part.kind !== 'context') {
            parts.push({ text: part.text, synthetic: true, ...(part.kind === 'synthetic' && part.id && { id: part.id }) });
            continue;
        }
        if (part.instructions) parts.push({ text: part.instructions, synthetic: true });
        parts.push({ text: part.text, synthetic: true, metadata: part.metadata });
    }
    return parts;
}

export async function expandCommentSnippets(
    drafts: readonly InlineCommentDraft[],
    expandText: (text: string) => Promise<string>,
): Promise<InlineCommentDraft[]> {
    return Promise.all(drafts.map(async (draft) => {
        if (!draft.text) return draft;
        const text = await expandText(draft.text).catch(() => draft.text);
        return text === draft.text ? draft : { ...draft, text };
    }));
}

export async function expandOutgoingPartSnippets(
    primaryText: string,
    additionalParts: OutgoingPart[],
    expandText: (text: string) => Promise<string>,
    isCurrentRuntime: () => boolean,
): Promise<string> {
    if (!isCurrentRuntime()) return primaryText;
    const expandedPrimary = await expandText(primaryText);
    for (const part of additionalParts) {
        if (!isCurrentRuntime()) return expandedPrimary;
        if (!part.synthetic) part.text = await expandText(part.text);
    }
    return expandedPrimary;
}
