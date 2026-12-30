import { describe, expect, test } from 'bun:test';
import { alignAgentMentions, parseAgentMentions } from '@/lib/messages/agentMentions';

import type { AttachedFile } from '@/stores/types/sessionTypes';
import type { InlineCommentDraft } from '@/stores/useInlineCommentDraftStore';
import { CONTEXT_METADATA_KEY, contextPayloadFromDraft, readContextPart } from '@/lib/messages/contextParts';
import type { QueuedContextPart, QueuedMessage } from '@/stores/messageQueueStore';
import {
    buildComposerContext,
    buildOutgoingMessage,
    expandCommentSnippets,
    queuedContextToParts,
    selectComposerQueue,
    type ComposerContextInput,
    type OutgoingMessageDeps,
    type OutgoingMessageInput,
} from '../buildOutgoingMessage';

const attachment = (id: string) => ({ id, filename: `${id}.txt` } as unknown as AttachedFile);

const deps = (overrides: Partial<OutgoingMessageDeps> = {}): OutgoingMessageDeps => ({
    parseAgentMentions: (text) => parseAgentMentions(text, [
        { name: 'reviewer', mode: 'subagent' },
        { name: 'security', mode: 'subagent' },
        { name: 'security-reviewer', mode: 'subagent' },
        { name: 'build', mode: 'primary' },
    ]),
    extractFileMentions: (text) => {
        const attachments = [...text.matchAll(/@file:(\w+)/g)].map((m) => attachment(m[1]));
        return { text, attachments };
    },
    sanitizeAttachments: (files) => [...(files ?? [])],
    collectSkillNames: (text) => [...text.matchAll(/\/(\w+)/g)].map((m) => m[1]),
    ...overrides,
});

const input = (overrides: Partial<OutgoingMessageInput> = {}): OutgoingMessageInput => ({
    queued: [],
    composerText: null,
    composerAttachments: [],
    inlineComments: [],
    synthetic: [],
    references: [],
    ...overrides,
});

describe('a share link in the text', () => {
    test('leaves without its key, in the composer text and in queued text', () => {
        const link = 'https://share.openchamber.dev/p/AbCdEfGhIjKlMnOpQrStUv';
        const out = buildOutgoingMessage(input({ composerText: `[pick](${link}#Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmE)`, queued: [{ text: `${link}#Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmE` }] }), deps());
        expect(out.primaryText).not.toContain('Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmE');
        expect(out.primaryText).toContain(`[pick](${link})`);
    });
});

describe('the composer text alone', () => {
    test('becomes the primary message', () => {
        const result = buildOutgoingMessage(input({ composerText: 'hello' }), deps());
        expect(result.primaryText).toBe('hello');
        expect(result.additionalParts).toEqual([]);
        expect(result.isEmpty).toBe(false);
    });

    test('surrounding blank lines are trimmed', () => {
        expect(buildOutgoingMessage(input({ composerText: '\n\nhello\n\n' }), deps()).primaryText)
            .toBe('hello');
    });

    test('interior blank lines are preserved', () => {
        expect(buildOutgoingMessage(input({ composerText: 'a\n\nb' }), deps()).primaryText)
            .toBe('a\n\nb');
    });

    test('its attachments and resolved file mentions travel with it', () => {
        const result = buildOutgoingMessage(
            input({ composerText: 'see @file:doc', composerAttachments: [attachment('pic')] }),
            deps(),
        );
        expect(result.primaryAttachments.map((a) => a.id)).toEqual(['pic', 'doc']);
    });

    test('nothing at all is empty', () => {
        expect(buildOutgoingMessage(input(), deps()).isEmpty).toBe(true);
    });
});

describe('manual queue projection', () => {
    const ordinary: QueuedMessage = {
        id: 'ordinary', content: 'User follow up', text: 'User follow up', createdAt: 1,
        sendConfig: { providerID: 'openai', modelID: 'chosen', agent: 'plan' },
    };
    const scheduled: QueuedMessage = {
        id: 'scheduled', content: 'Scheduled follow up', text: 'Scheduled follow up', createdAt: 1,
        scheduledTask: { projectId: 'project-1', taskId: 'task-1' },
    };

    for (const sendConfig of [undefined, { providerID: 'other', modelID: 'other' }]) {
        test(`a scheduled head with ${sendConfig ? 'explicit' : 'inherited'} selection does not supply config or text to mixed send-all`, () => {
            const projection = selectComposerQueue([{ ...scheduled, sendConfig }, ordinary]);
            expect(projection).toEqual([ordinary]);
            expect(projection[0]?.sendConfig).toBe(ordinary.sendConfig);
            const outgoing = buildOutgoingMessage(input({ queued: projection, composerText: 'Typed now' }), deps());
            expect(outgoing.primaryText).toBe('User follow up\n\nTyped now');
            expect(outgoing.additionalParts).toEqual([]);
        });
    }

    test('a scheduled-only queue has no manual sendable content', () => {
        const projection = selectComposerQueue([scheduled]);
        expect(projection.length).toBe(0);
        expect(projection[0]?.sendConfig).toBeUndefined();
        expect(buildOutgoingMessage(input({ queued: projection }), deps()).isEmpty).toBe(true);
    });

    test('ordinary queues keep their original items, order and identity', () => {
        const queue = [ordinary, { ...ordinary, id: 'second' }];
        expect(selectComposerQueue(queue)).toBe(queue);
    });
});

describe('queued messages', () => {
    test('all of them share the visible message, oldest first', () => {
        const result = buildOutgoingMessage(input({
            queued: [{ text: 'first' }, { text: 'second' }, { text: 'third' }],
        }), deps());
        expect(result.primaryText).toBe('first\n\nsecond\n\nthird');
        expect(result.additionalParts).toEqual([]);
    });

    test('the composer text lands after everything queued', () => {
        const result = buildOutgoingMessage(input({
            queued: [{ text: 'queued' }],
            composerText: 'typed now',
        }), deps());
        expect(result.primaryText).toBe('queued\n\ntyped now');
        expect(result.additionalParts).toEqual([]);
    });

    test('an attachment-only queued message adds no blank paragraph', () => {
        const result = buildOutgoingMessage(input({
            queued: [{ text: '', attachments: [attachment('pic')] }],
            composerText: 'typed now',
        }), deps());
        expect(result.primaryText).toBe('typed now');
        expect(result.primaryAttachments.map((a) => a.id)).toEqual(['pic']);
    });

    test('the context each message was queued with is sent in queue order', () => {
        const metadata = { [CONTEXT_METADATA_KEY]: { kind: 'repository-issue' as const, number: 3, title: 'Bug', url: 'https://x/issues/3' } };
        const result = buildOutgoingMessage(input({
            queued: [
                { text: 'first', context: [{ kind: 'context', text: 'issue body', metadata }, { kind: 'instruction', text: 'use: deploy' }] },
                { text: 'second' },
            ],
            composerText: 'typed now',
        }), deps());
        expect(result.primaryText).toBe('first\n\nsecond\n\ntyped now');
        expect(result.additionalParts.map((p) => p.text)).toEqual(['issue body', 'use: deploy']);
        expect(result.additionalParts[0]).toEqual({ text: 'issue body', synthetic: true, metadata });
        expect(result.additionalParts[1]).toEqual({ text: 'use: deploy', synthetic: true });
    });

    test('a queued message is placed as captured, never re-resolved', () => {
        const result = buildOutgoingMessage(input({
            queued: [{ text: '@reviewer see @file:doc and /deploy' }],
        }), deps());
        expect(result.primaryText).toBe('@reviewer see @file:doc and /deploy');
        expect(result.primaryAttachments).toEqual([]);
        expect(result.agentMentions).toBe(undefined);
        expect(result.additionalParts).toEqual([]);
    });

    test('every attachment rides the visible message, in order', () => {
        const result = buildOutgoingMessage(input({
            queued: [
                { text: 'a', attachments: [attachment('one')] },
                { text: 'b', attachments: [attachment('two')] },
            ],
            composerText: 'c',
            composerAttachments: [attachment('three')],
        }), deps());
        expect(result.primaryAttachments.map((a) => a.id)).toEqual(['one', 'two', 'three']);
        expect(result.additionalParts).toEqual([]);
    });
});

describe('agent mentions', () => {
    test('keeps complete tokens, casing and repeated mentions in text order', () => {
        const composerText = '@security-reviewer @Reviewer, @reviewer';
        const result = buildOutgoingMessage(input({ composerText }), deps());
        expect(result.primaryText).toBe(composerText);
        expect(result.agentMentions).toEqual([
            { name: 'security-reviewer', source: { start: 0, end: 18, value: '@security-reviewer' } },
            { name: 'reviewer', source: { start: 19, end: 28, value: '@Reviewer' } },
            { name: 'reviewer', source: { start: 30, end: 39, value: '@reviewer' } },
        ]);
    });

    test('keeps mentions from legacy queued messages in order', () => {
        const result = buildOutgoingMessage(input({
            queued: [{ text: 'a', agentMention: 'plan' }, { text: 'b', agentMention: 'build' }],
        }), deps());
        expect(result.agentMentions).toEqual([{ name: 'plan' }, { name: 'build' }]);
    });

    test('positions follow each queued row and the draft through joining and expansion', () => {
        const queued = buildOutgoingMessage(input({ composerText: '@security-reviewer' }), deps());
        const result = buildOutgoingMessage(input({
            queued: [{ text: '#note' }, { text: queued.primaryText, agentMentions: queued.agentMentions }],
            composerText: '@reviewer',
        }), deps());
        expect(result.agentMentions?.map((item) => item.source?.start)).toEqual([7, 27]);
        const expanded = result.primaryText.replace('#note', 'a longer note');
        expect(alignAgentMentions(result.primaryText, expanded, result.agentMentions ?? []).map((item) => item.source?.start)).toEqual([15, 35]);
    });

    test('only the typed occurrence stays linked when a snippet inserts the same name', () => {
        const original = '#note @reviewer @security-reviewer';
        const expanded = '@reviewer added a note @reviewer @security-reviewer';
        const agents = deps().parseAgentMentions(original);
        expect(alignAgentMentions(original, expanded, agents).map((item) => item.source?.start)).toEqual([23, 33]);
        expect(alignAgentMentions(original, 'Next @security-reviewer', agents)).toEqual([
            { name: 'security-reviewer', source: { value: '@security-reviewer', start: 5, end: 23 } },
        ]);
    });

    test('ignores primary agents, emails, unknown names and file paths', () => {
        expect(buildOutgoingMessage(input({ composerText: '@build x@reviewer @security-other @reviewer.ts' }), deps()).agentMentions)
            .toBe(undefined);
    });
});

const commentDraft = (overrides: Partial<InlineCommentDraft> = {}): InlineCommentDraft => ({
    id: 'icd-1',
    sessionKey: 's1',
    source: 'diff',
    fileLabel: 'src/app.ts',
    startLine: 3,
    endLine: 5,
    side: 'modified',
    code: 'const x = 1;',
    language: 'ts',
    text: 'fix this',
    createdAt: 1,
    ...overrides,
});

describe('context drafts', () => {
    test('each becomes a synthetic part carrying structured metadata', () => {
        const result = buildOutgoingMessage(input({
            composerText: 'body',
            inlineComments: [commentDraft(), commentDraft({ id: 'icd-2', source: 'file', side: undefined })],
        }), deps());
        expect(result.primaryText).toBe('body');
        expect(result.additionalParts).toHaveLength(2);
        expect(result.additionalParts.every((p) => p.synthetic)).toBe(true);
        expect(result.additionalParts[0].metadata?.[CONTEXT_METADATA_KEY])
            .toEqual(contextPayloadFromDraft(commentDraft()));
        expect(result.additionalParts[1].metadata?.[CONTEXT_METADATA_KEY])
            .toEqual(contextPayloadFromDraft(commentDraft({ id: 'icd-2', source: 'file', side: undefined })));
        expect(result.additionalParts[0].text).toContain('The user selected `src/app.ts` lines 3-5 (modified):');
        expect(result.additionalParts[0].text).toContain('fix this');
    });

    test('context parts precede other synthetic context', () => {
        const result = buildOutgoingMessage(input({
            composerText: 'body',
            inlineComments: [commentDraft()],
            synthetic: [{ text: 'conflict note' }],
        }), deps());
        expect(result.additionalParts.map((p) => p.text.startsWith('The user selected') ? 'comment' : p.text))
            .toEqual(['comment', 'conflict note']);
    });

    test('no drafts changes nothing', () => {
        expect(buildOutgoingMessage(input({ composerText: 'body' }), deps()).additionalParts)
            .toEqual([]);
    });
});

describe('synthetic context', () => {
    test('a linked PR is sent as its context only, with no instructions guessing the intent', () => {
        const result = buildOutgoingMessage(input({
            composerText: 'review this',
            references: [{ kind: 'change-request', provider: 'gitlab', number: 7, title: 'MR', url: 'https://x/mr/7', context: 'the diff' }],
        }), deps());
        expect(result.additionalParts.map((p) => p.text)).toEqual(['the diff']);
        expect(result.additionalParts.every((p) => p.synthetic)).toBe(true);
        // The provider rides the metadata, so the message shows `MR !7`.
        expect(result.additionalParts[0].metadata?.[CONTEXT_METADATA_KEY])
            .toEqual({ kind: 'change-request', provider: 'gitlab', number: 7, title: 'MR', url: 'https://x/mr/7' });
    });

    test('a linked issue is sent as context', () => {
        const result = buildOutgoingMessage(input({
            composerText: 'fix it',
            references: [{ kind: 'repository-issue', number: 3, title: 'Bug', url: 'https://x/issues/3', contextText: 'issue body' }],
        }), deps());
        expect(result.additionalParts).toHaveLength(1);
        expect(result.additionalParts[0].text).toBe('issue body');
        expect(result.additionalParts[0].metadata?.[CONTEXT_METADATA_KEY])
            .toEqual({ kind: 'repository-issue', number: 3, title: 'Bug', url: 'https://x/issues/3' });
    });

    test('a linked tracker item is sent as context', () => {
        const result = buildOutgoingMessage(input({
            composerText: 'fix it',
            references: [{ kind: 'tracker-item', provider: 'linear', identifier: 'ENG-12', title: 'Login', url: 'https://linear.app/x/issue/ENG-12', contextText: 'linear body' }],
        }), deps());
        expect(result.additionalParts).toHaveLength(1);
        expect(result.additionalParts[0].text).toBe('linear body');
        expect(result.additionalParts[0].metadata?.[CONTEXT_METADATA_KEY])
            .toEqual({ kind: 'tracker-item', provider: 'linear', identifier: 'ENG-12', title: 'Login', url: 'https://linear.app/x/issue/ENG-12' });
    });

    test('a linked guest issue is sent as context', () => {
        const result = buildOutgoingMessage(input({
            composerText: 'fix it',
            references: [{
                kind: 'guest',
                providerId: 'hello',
                id: 'HELLO-1',
                title: 'Sample ticket',
                url: 'https://example.com/HELLO-1',
                contextText: 'guest body',
            }],
        }), deps());
        expect(result.additionalParts).toHaveLength(1);
        expect(result.additionalParts[0].text).toBe('guest body');
        expect(result.additionalParts[0].metadata?.[CONTEXT_METADATA_KEY])
            .toEqual({
                kind: 'guest-issue',
                providerId: 'hello',
                id: 'HELLO-1',
                title: 'Sample ticket',
                url: 'https://example.com/HELLO-1',
            });
    });

    test('a linked guest issue keeps its opaque data in metadata only', () => {
        const data = { status: 'open', comments: ['hi'] };
        const result = buildOutgoingMessage(input({
            composerText: 'fix it',
            references: [{
                kind: 'guest',
                providerId: 'hello',
                id: 'HELLO-1',
                title: 'Sample ticket',
                url: 'https://example.com/HELLO-1',
                contextText: 'guest body',
                data,
            }],
        }), deps());
        expect(result.additionalParts[0].text).toBe('guest body');
        expect(result.additionalParts[0].metadata?.[CONTEXT_METADATA_KEY]).toMatchObject({ kind: 'guest-issue', data });
    });

    test('a linked guest pull is sent as guest-pr context', () => {
        const result = buildOutgoingMessage(input({
            composerText: 'fix it',
            references: [{
                kind: 'guest',
                providerId: 'gitlab',
                id: '!12',
                title: 'Fix login',
                url: 'https://gitlab.com/acme/app/-/merge_requests/12',
                contextText: 'guest pr body',
                thread: 'pull',
            }],
        }), deps());
        expect(result.additionalParts).toHaveLength(1);
        expect(result.additionalParts[0].text).toBe('guest pr body');
        expect(result.additionalParts[0].metadata?.[CONTEXT_METADATA_KEY])
            .toEqual({
                kind: 'guest-pr',
                providerId: 'gitlab',
                id: '!12',
                title: 'Fix login',
                url: 'https://gitlab.com/acme/app/-/merge_requests/12',
            });
    });

    test('synthetic texts precede the linked references', () => {
        const result = buildOutgoingMessage(input({
            composerText: 'x',
            synthetic: [{ text: 'conflict note' }],
            references: [{ kind: 'repository-issue', number: 3, title: 'Bug', url: 'https://x/issues/3', contextText: 'issue body' }],
        }), deps());
        expect(result.additionalParts.map((p) => p.text))
            .toEqual(['conflict note', 'issue body']);
    });

    // Skills are attached to the prompt by the send, not written into it.
    test('skills named inline are reported, not turned into a part', () => {
        const result = buildOutgoingMessage(input({ composerText: 'use /deploy now' }), deps());
        expect(result.skillNames).toEqual(['deploy']);
        expect(result.additionalParts).toEqual([]);
    });

    test('skills named in the composer are collected in order without duplicates', () => {
        const result = buildOutgoingMessage(input({
            composerText: '/deploy and /audit and /deploy',
        }), deps());
        expect(result.skillNames).toEqual(['deploy', 'audit']);
    });

    test('queued text is not scanned again: its instruction was captured when it was queued', () => {
        const result = buildOutgoingMessage(input({
            queued: [{ text: '/deploy', context: [{ kind: 'instruction', text: 'use: deploy' }] }],
            composerText: null,
        }), deps());
        expect(result.skillNames).toEqual([]);
        expect(result.additionalParts).toEqual([{ text: 'use: deploy', synthetic: true }]);
    });

    test('context alone is still worth sending', () => {
        const result = buildOutgoingMessage(input({
            references: [{ kind: 'repository-issue', number: 3, title: 'Bug', url: 'https://x/issues/3', contextText: 'issue body' }],
        }), deps());
        expect(result.isEmpty).toBe(false);
    });

    test('attachments alone are worth sending', () => {
        const result = buildOutgoingMessage(
            input({ composerText: '', composerAttachments: [attachment('pic')] }),
            deps(),
        );
        expect(result.isEmpty).toBe(false);
    });
});

describe('several references', () => {
    test('each becomes its own context part, in the order they were attached', () => {
        const result = buildOutgoingMessage(input({
            composerText: 'compare',
            references: [
                { kind: 'tracker-item', provider: 'linear', identifier: 'ENG-1', title: 'A', url: 'https://linear.app/x/issue/ENG-1', contextText: 'linear' },
                { kind: 'repository-issue', number: 3, title: 'Bug', url: 'https://x/issues/3', contextText: 'issue 3' },
                { kind: 'repository-issue', number: 4, title: 'Bug', url: 'https://x/issues/4', contextText: 'issue 4' },
                { kind: 'guest', providerId: 'jira', id: 'OPS-2', title: 'Ops', url: 'https://jira/OPS-2', contextText: 'jira' },
            ],
        }), deps());
        expect(result.additionalParts.map((p) => p.text)).toEqual(['linear', 'issue 3', 'issue 4', 'jira']);
    });
});

describe('full assembly order', () => {
    test('queued, then typed, then synthetic, then references', () => {
        const result = buildOutgoingMessage(input({
            queued: [{ text: 'q1' }, { text: 'q2' }],
            composerText: 'typed /deploy',
            synthetic: [{ text: 'synthetic' }],
            references: [
                { kind: 'repository-issue', number: 3, title: 'Bug', url: 'https://x/issues/3', contextText: 'issue' },
                { kind: 'change-request', provider: 'github', number: 7, title: 'PR', url: 'https://x/pr/7', context: 'pr-diff' },
                { kind: 'tracker-item', provider: 'linear', identifier: 'ENG-12', title: 'Login', url: 'https://linear.app/x/issue/ENG-12', contextText: 'linear' },
            ],
        }), deps());

        expect(result.primaryText).toBe('q1\n\nq2\n\ntyped /deploy');
        expect(result.additionalParts.map((p) => p.text)).toEqual([
            'synthetic',
            'issue',
            'pr-diff',
            'linear',
        ]);
        expect(result.skillNames).toEqual(['deploy']);
    });
});

describe('capturing composer context for the queue', () => {
    const contextInput = (overrides: Partial<ComposerContextInput> = {}): ComposerContextInput => ({
        inlineComments: [],
        synthetic: [],
        references: [],
        ...overrides,
    });

    test('captures everything attached, in send order', () => {
        const context = buildComposerContext(contextInput({
            inlineComments: [commentDraft()],
            synthetic: [{ text: 'conflict note' }],
            references: [
                { kind: 'repository-issue', number: 3, title: 'Bug', url: 'https://x/issues/3', contextText: 'issue' },
                { kind: 'change-request', provider: 'github', number: 7, title: 'PR', url: 'https://x/pr/7', context: 'pr-diff' },
                { kind: 'tracker-item', provider: 'linear', identifier: 'ENG-12', title: 'Login', url: 'https://linear.app/x/issue/ENG-12', contextText: 'linear' },
            ],
        }));

        expect(context.map((part) => part.kind)).toEqual(['context', 'synthetic', 'context', 'context', 'context']);
        expect(context[0]?.kind).toBe('context');
        expect(context[0]?.text).toContain('The user selected `src/app.ts` lines 3-5 (modified):');
        expect(context[0]?.kind === 'context' ? context[0].metadata[CONTEXT_METADATA_KEY] : null)
            .toEqual(contextPayloadFromDraft(commentDraft()));
        expect(context[3]).toEqual({
            kind: 'context',
            text: 'pr-diff',
            metadata: { [CONTEXT_METADATA_KEY]: { kind: 'change-request', provider: 'github', number: 7, title: 'PR', url: 'https://x/pr/7' } },
        });
    });

    test('change request source links survive queue capture and read-back without changing model text', () => {
        const sourceLinks = ['https://portal.example/review/42', 'https://portal.example/changes/42'];
        const reference = { kind: 'change-request' as const, provider: 'gitlab' as const, number: 42, title: 'MR', url: 'https://gitlab.com/group/app/-/merge_requests/42', context: 'body and diff', sourceLinks };
        const captured = buildComposerContext(contextInput({ references: [reference] }));
        const [part] = queuedContextToParts(captured);
        expect(part.text).toBe('body and diff');
        expect(readContextPart(part)).toEqual({ kind: 'change-request', provider: 'gitlab', number: 42, title: 'MR', url: reference.url, sourceLinks });
        const direct = buildOutgoingMessage(input({ composerText: sourceLinks.join(' '), references: [reference] }), deps());
        expect(direct.additionalParts).toEqual([part]);
    });

    test('a message queued with instructions before they were dropped still delivers them first', () => {
        const metadata = { [CONTEXT_METADATA_KEY]: { kind: 'change-request' as const, provider: 'github' as const, number: 7, title: 'PR', url: 'https://x/pr/7' } };
        expect(queuedContextToParts([{ kind: 'context', text: 'pr-diff', instructions: 'pr-how', metadata }])).toEqual([
            { text: 'pr-how', synthetic: true },
            { text: 'pr-diff', synthetic: true, metadata },
        ]);
    });

    test('nothing attached captures nothing', () => {
        expect(buildComposerContext(contextInput())).toEqual([]);
    });

    test('delivering captured context reproduces the composer parts exactly', () => {
        const input = contextInput({
            inlineComments: [commentDraft()],
            synthetic: [{ text: 'conflict note' }],
            references: [{ kind: 'change-request', provider: 'github', number: 7, title: 'PR', url: 'https://x/pr/7', context: 'pr-diff' }],
        });
        const captured: QueuedContextPart[] = buildComposerContext(input);
        const direct = buildOutgoingMessage({ ...input, queued: [], composerText: 'use /deploy', composerAttachments: [] }, deps());
        expect(queuedContextToParts(captured)).toEqual(direct.additionalParts);
        expect(direct.skillNames).toEqual(['deploy']);
    });

    test('a queued message sends its skills as a direct send does, so they reach the prompt as attachments', () => {
        // The queued text is not rescanned: its skills were captured when it was queued.
        const sent = buildOutgoingMessage(input({
            queued: [{ text: 'use deploy', skills: ['deploy'] }, { text: 'and again', skills: ['deploy', 'review'] }],
            composerText: 'then /lint',
        }), deps());
        expect(sent.skillNames).toEqual(['deploy', 'review', 'lint']);
    });
});

describe('the composer send gate counts what the submission builder counts', () => {
    test('a linked reference on its own is a message, and nothing at all is still empty', () => {
        expect(buildOutgoingMessage(input(), deps()).isEmpty).toBe(true);

        const onlyLinked: Partial<OutgoingMessageInput>[] = [
            { references: [{ kind: 'repository-issue', number: 12, title: 'Attached', url: 'https://github.com/acme/app/issues/12', contextText: 'body' }] },
            { references: [{ kind: 'change-request', provider: 'github', number: 34, title: 'Attached', url: 'https://github.com/acme/app/pull/34', context: 'body' }] },
            { references: [{ kind: 'tracker-item', provider: 'linear', identifier: 'ENG-1', title: 'Attached', url: 'https://linear.app/acme/issue/ENG-1', contextText: 'body' }] },
            { references: [{ kind: 'guest', providerId: 'guest.example', id: 'guest-1', title: 'Attached', url: 'https://example.com/issues/1', contextText: 'body' }] },
        ];

        for (const linked of onlyLinked) {
            const built = buildOutgoingMessage(input(linked), deps());
            expect(built.isEmpty).toBe(false);
            expect(built.additionalParts.map((part) => part.text)).toContain('body');
        }
    });
});


describe('expandCommentSnippets', () => {
    const draft = (text: string, code = 'see #review here'): InlineCommentDraft => ({
        id: text,
        sessionKey: 's',
        source: 'chat-quote',
        fileLabel: 'm1',
        startLine: 1,
        endLine: 1,
        code,
        language: '',
        text,
        createdAt: 0,
    });
    const expandText = async (text: string) => text.replace('#review', 'Review this carefully.');

    test('expands the comment words and leaves the quote verbatim', async () => {
        const [expanded] = await expandCommentSnippets([draft('#review please')], expandText);
        expect(expanded.text).toBe('Review this carefully. please');
        expect(expanded.code).toBe('see #review here');
    });

    test('keeps a comment as written when expansion fails', async () => {
        const original = draft('#review please');
        const [kept] = await expandCommentSnippets([original], async () => {
            throw new Error('offline');
        });
        expect(kept).toBe(original);
    });
});
