import { describe, expect, test } from 'bun:test';
import type { AssistantMessage, Part, ToolPart, ToolStateCompleted } from '@/lib/opencode/model';
import { attachSyntheticContext } from '../attachSyntheticContext';
import { toolEditorPatch } from '../toolChanges';
import { leadConversation, withLeadStream } from '@/lib/leadConversation';
import { replacesScriptRow, scriptCards } from '@/lib/opencode/script-cards';
import { scriptCalls } from '@/lib/opencode/script-calls';
import { markPartAppend } from '@/sync/part-appends';
import { compareLeadStream } from '../../column/leadStream';
import { loadProgramCheck, replyBlockFences } from '../../uiBlocks/taggedBlocks';
import { buildLiveStreamingEntry } from './streamingTailEntry';
import { getLiveFinalMessage, getShownPages, getTurnsWithLaterAssistant, hasLiveActivity } from './liveActivity';
import { projectTurnRecords } from './projectTurnRecords';
import { summarizeLiveActivity } from './liveActivitySummary';
import type { ChatMessageEntry } from './types';

function assistant(id: string, parts: Part[], options: Partial<AssistantMessage> = {}): ChatMessageEntry {
    return {
        info: {
            id, sessionID: 'session', role: 'assistant',
            time: { created: 2 }, modelID: 'model', providerID: 'provider', agent: 'build',
            cost: 0,
            tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
            ...options,
        },
        parts,
    };
}

function user(id = 'user', hidden = false): ChatMessageEntry {
    return {
        info: { id, sessionID: 'session', role: 'user', time: { created: 1 } },
        parts: hidden ? [] : [text(`Request ${id}`)],
    };
}

function notice(id: string, role: 'system' | 'idle'): ChatMessageEntry {
    const base = { id, sessionID: 'session', time: { created: 3 } };
    return {
        info: role === 'system' ? { ...base, role, text: 'Instructions updated' } : { ...base, role, outcome: 'succeeded' },
        parts: [],
    };
}

function text(content: string): Part {
    return { type: 'text', id: content, messageID: 'message', sessionID: 'session', text: content };
}

test('an interrupted lead keeps pages and only drawn blocks between the original prompts', async () => {
    const check = await loadProgramCheck();
    const blocks = (value: string) => replyBlockFences(value, check);
    const page = (id: string) => tool(id, 'openchamber_render', {
        input: { parameters: { html: '<h1>Work in progress</h1>' } }, metadata: { openchamber: { ok: true } },
    });
    const first = '```openui-lang\nroot = Stack([Text("one")])\n```';
    const second = '~~~openui-lang\nroot = Stack([Text("two")])\n~~~';
    const mixed = text(`private\n${first}\ninternal\n${second}\n\`\`\`\`md\n${first}\n\`\`\`\`\n> ${first.replaceAll('\n', '\n> ')}\n${first.slice(0, -3)}`);
    const step = assistant('shown', [page('a'), tool('other', 'shell'), mixed, page('b')], { finish: 'error', closedLocally: true });
    const wake: ChatMessageEntry = {
        info: { role: 'synthetic', id: 'wake', sessionID: 'session', time: { created: 1 }, text: 'done', metadata: { source: 'openchamber-session' } },
        parts: [],
    };
    const answer: ChatMessageEntry = {
        info: { role: 'synthetic', id: 'choice', sessionID: 'session', time: { created: 4 }, text: 'selected',
            metadata: { openchamberUiBlockAnswer: { messageId: 'shown', block: 'key', answer: { picks: [], values: { tone: 'Green' }, skipped: [] } } } },
        parts: [],
    };
    const records = [user(), assistant('reply', [text('OK')], { finish: 'stop' }), wake, step, answer,
        assistant('confirmation', [text('Green')], { finish: 'stop' }), user('interrupt')];
    const { messages } = leadConversation(records, undefined, blocks);
    const { turns } = projectTurnRecords(attachSyntheticContext(messages));
    expect(turns.map((turn) => turn.assistantMessageIds)).toEqual([['reply'], ['shown'], ['confirmation'], []]);
    const turn = turns[1];
    const entry = buildLiveStreamingEntry({ kind: 'turn', key: 'shown', turn, isLastTurn: true }, {
        livePartsByMessageId: { shown: step.parts }, showTurnChangedFiles: false,
    });
    expect(entry.turn.assistantMessages[0].parts).toEqual([page('a'), { ...mixed, text: `${first}\n\n${second}` }, page('b')]);
    expect(step.parts).toHaveLength(4);
    const suspended = records.map((entry) => entry === step ? { ...entry, parts: [] } : entry);
    const base = leadConversation(suspended, undefined, blocks, 'shown');
    expect(withLeadStream(base, step.parts, blocks).messages).toEqual(messages);
    expect(withLeadStream(base, [], blocks).messages.some(({ info }) => info.id === 'shown')).toBe(false);
});

test('the background tail updates at a split closing fence, not on prose or private suffixes', async () => {
    const check = await loadProgramCheck();
    const same = compareLeadStream('step', true);
    const direct = compareLeadStream('step', false);
    let value = '```openui-lang\nroot = Stack([Text("one")])\n';
    const snapshot = () => ({ step: [{ ...text(value), id: 'body' }] });
    let last = snapshot();
    let shown = last;
    const append = (chunk: string) => {
        value += chunk;
        const next = snapshot();
        markPartAppend(last.step, next.step, 0);
        expect(direct(shown, next, last)).toBe(true);
        if (!same(shown, next, last)) shown = next;
        last = next;
    };
    const initial = shown;
    for (let index = 0; index < 100; index++) append(' ');
    append('\n``');
    expect(shown).toBe(initial);
    append('`');
    const complete = shown;
    expect(complete).not.toBe(initial);
    expect(replyBlockFences(value, check)).toContain('one');
    append('not a closer');
    expect(shown).not.toBe(complete);
    append('\n```');
    const restored = shown;
    append('\n');
    for (let index = 0; index < 100; index++) append(' private');
    expect(shown).toBe(restored);
    value = 'replacement';
    expect(same(shown, snapshot(), last)).toBe(false);
});

function tool(id: string, name: string, options: {
    status?: 'completed' | 'error' | 'running';
    input?: ToolStateCompleted['input'];
    metadata?: ToolStateCompleted['metadata'];
    output?: string;
    error?: string;
} = {}): ToolPart {
    const common = { input: options.input ?? {}, metadata: options.metadata ?? {}, time: { start: 1, end: 2 } };
    const state: ToolPart['state'] = options.status === 'error'
        ? { ...common, status: 'error', error: options.error ?? 'failed' }
        : options.status === 'running'
            ? { ...common, status: 'running' }
            : { ...common, status: 'completed', output: options.output ?? '' };
    return {
        id, callID: id, type: 'tool', tool: name, messageID: 'message', sessionID: 'session',
        state,
    };
}

const diff = '@@ -1,1 +1,2 @@\n-before\n+after\n+added';

describe('live turn boundaries', () => {
    test('single-action tools report failures even when the script omits action', () => {
        const calls = scriptCalls({ toolCalls: [
            { tool: 'openchamber_image', status: 'completed', input: { parameters: { prompt: '' } },
                metadata: { openchamber: { schemaVersion: 1, action: 'image.generate', ok: false } } },
            { tool: 'openchamber_render', status: 'completed', input: { parameters: { html: '<p>OK</p>' } },
                metadata: { openchamber: { schemaVersion: 1, action: 'render.page', ok: true } } },
        ] });
        expect(calls.map((call) => call.outcome)).toEqual([false, true]);
    });

    test('parallel cards keep their child IDs and only completed results survive interruption', () => {
        const form = { tool: 'openchamber_render', status: 'running', input: { parameters: { html: '<p>Choose</p>', awaitAnswer: true } } };
        const metadata: ToolStateCompleted['metadata'] = { toolCalls: [
            { ...form, metadata: { openchamberCallID: 'first' } },
            { ...form, metadata: { openchamberCallID: 'second' } },
            { ...form, metadata: {} },
            { tool: 'openchamber_workflow', status: 'completed', metadata: { openchamberCallID: 'third', openchamber: { ok: true, action: 'workflow.run', runId: 'wf_1' } } },
            { tool: 'openchamber_secret', status: 'running', input: { action: 'secret.request', parameters: { label: 'Key', reason: 'Demo' } }, metadata: { openchamberCallID: 'fourth' } },
        ] };
        const running = tool('script', 'execute', { status: 'running', metadata });
        const cards = scriptCards(running);
        expect(cards.map((card) => card.callID)).toEqual(['first', 'second', 'third', 'fourth']);
        expect(replacesScriptRow(running, cards)).toBe(false);
        expect(getShownPages([assistant('step', [running])])).toEqual([running]);
        const stopped = tool('script', 'execute', { status: 'error', metadata });
        expect(scriptCards(stopped).map((card) => card.state.status)).toEqual(['error', 'error', 'completed']);
    });

    test('a queued user message does not collapse the previous turn', () => {
        const turns = projectTurnRecords([user(), assistant('a', [tool('read', 'read')]), user('next')]).turns;
        expect(getTurnsWithLaterAssistant(turns).size).toBe(0);
    });

    test('an assistant with the next visible parent retires the previous turn', () => {
        const turns = projectTurnRecords([
            user(), assistant('a', [text('Checking'), tool('read', 'read')]), user('next'),
            assistant('b', [tool('shell', 'shell')]),
        ]).turns;
        expect([...getTurnsWithLaterAssistant(turns)]).toEqual(['user']);
        expect(getLiveFinalMessage(turns[0].assistantMessages)).toBeUndefined();
    });

    test('hidden user continuations keep their visible turn open', () => {
        const turns = projectTurnRecords([
            user(), assistant('a', [tool('read', 'read')]), user('hidden', true),
            assistant('b', [tool('shell', 'shell')]),
        ], { mergeHiddenUserTurns: true }).turns;
        expect(turns).toHaveLength(1);
        expect(getTurnsWithLaterAssistant(turns).size).toBe(0);
    });

    test('only stop text is a final answer, not a tool step or an earlier stop', () => {
        const final = assistant('final', [text('Done')], { finish: 'stop' });
        expect(getLiveFinalMessage([final])).toBe(final);
        expect(getLiveFinalMessage([assistant('progress', [text('Checking')], { finish: 'tool-calls' })])).toBeUndefined();
        expect(getLiveFinalMessage([final, assistant('continued', [tool('read', 'read')])])).toBeUndefined();
        expect(getLiveFinalMessage([assistant('form', [text('Which?'), tool('form', 'form', { status: 'running' })])])).toBeUndefined();
    });

    test('a stop step whose only text is a zero-width space is not a final answer', () => {
        expect(getLiveFinalMessage([assistant('blank', [text('\u200B')], { finish: 'stop' })])).toBeUndefined();
    });

    test('plumbing messages after the final answer stay transparent', () => {
        const final = assistant('final', [text('Done')], { finish: 'stop' });
        const synthetic: ChatMessageEntry = {
            info: { id: 'synthetic', sessionID: 'session', role: 'synthetic', time: { created: 3 }, text: 'plugin prompt' },
            parts: [],
        };
        expect(getLiveFinalMessage([final, synthetic])).toBe(final);
    });

    test('a notice between two answers splits the turn, so each answer stays outside Activity', () => {
        const first = assistant('first', [text('First answer')], { finish: 'stop' });
        const second = assistant('second', [tool('read', 'read'), text('Second answer')], { finish: 'stop' });
        const turns = projectTurnRecords(attachSyntheticContext([
            user(), first, notice('idle', 'idle'), notice('instructions', 'system'), second,
        ]), { mergeHiddenUserTurns: true }).turns;

        expect(turns.map((turn) => turn.turnId)).toEqual(['user', 'instructions']);
        expect(turns.map((turn) => getLiveFinalMessage(turn.assistantMessages))).toEqual([first, second]);
        expect([...getTurnsWithLaterAssistant(turns)]).toEqual(['user']);
    });

    test('a notice between the steps of one run leaves the turn whole', () => {
        const step = assistant('step', [text('Checking'), tool('read', 'read')], { finish: 'tool-calls' });
        const final = assistant('final', [text('Done')], { finish: 'stop' });
        const turns = projectTurnRecords(attachSyntheticContext([
            user(), step, notice('instructions', 'system'), final,
        ])).turns;

        expect(turns).toHaveLength(1);
        expect(turns[0].assistantMessageIds).toEqual(['step', 'final']);
        expect(getLiveFinalMessage(turns[0].assistantMessages)).toBe(final);
    });

    test('a notice after an answer that the next prompt follows opens no turn', () => {
        const messages = attachSyntheticContext([
            user(), assistant('a', [text('Done')], { finish: 'stop' }), notice('idle', 'idle'), user('next'),
        ]);

        expect(messages.map((message) => message.info.id)).toEqual(['user', 'a', 'next']);
        expect(projectTurnRecords(messages).turns.map((turn) => turn.turnId)).toEqual(['user', 'next']);
    });

    test('a notice row alone makes no fold, so it shows above the answer', () => {
        const messages = attachSyntheticContext([
            user(),
            { info: { id: 'n1', sessionID: 'session', role: 'synthetic', time: { created: 1 }, text: 'wait', description: 'Waiting for quota reset' }, parts: [] },
            assistant('a', [text('Done')], { finish: 'stop' }),
        ]);
        const turn = projectTurnRecords(messages).turns[0];

        expect(turn.activityParts).toHaveLength(1);
        expect(hasLiveActivity(turn, true)).toBe(false);
    });

    test('activity eligibility follows tools and visible reasoning rather than any assistant prose', () => {
        const reasoning: Part = { type: 'reasoning', id: 'thinking', messageID: 'a', sessionID: 'session', text: 'Thinking', time: { start: 1, end: 2 } };
        const turn = projectTurnRecords([user(), assistant('a', [reasoning, text('Done')], { finish: 'stop' })]).turns[0];
        expect(hasLiveActivity(turn, false)).toBe(false);
        expect(hasLiveActivity(turn, true)).toBe(true);
        expect(hasLiveActivity(projectTurnRecords([user(), assistant('a', [text('Hello')], { finish: 'stop' })]).turns[0], true)).toBe(false);
    });

    test('a turn that only ran subagents gets no fold', () => {
        const onlySubagent = projectTurnRecords([user(), assistant('a', [tool('sub', 'subagent'), text('Done')], { finish: 'stop' })]).turns[0];
        expect(hasLiveActivity(onlySubagent, true)).toBe(false);
        const withRead = projectTurnRecords([user(), assistant('a', [tool('sub', 'subagent'), tool('read', 'read'), text('Done')], { finish: 'stop' })]).turns[0];
        expect(hasLiveActivity(withRead, true)).toBe(true);
    });
});

describe('live activity report', () => {
    test('only complete edit output fills missing diff metadata and never doubles reported counts', () => {
        const patch = '--- a/src/a.ts\n+++ b/src/a.ts\n@@ -5,2 +5,3 @@\n context\n-old\n+new\n+added\n';
        const summarize = (output: string, metadata?: ToolStateCompleted['metadata']) => summarizeLiveActivity([
            assistant('a', [tool('call', 'runtime.edit:2', { input: { path: 'src/a.ts', edits: [] }, output, metadata })]),
        ]);
        expect(summarize(patch)).toMatchObject({ additions: 2, deletions: 1, hasCompleteDiff: true, files: 1 });
        expect(summarize(`diff --git a/src/a.ts b/src/a.ts\nindex 987abcd..123abcd 100644\n${patch}@@ -18 +19 @@\n-before\n+after\n`.replaceAll('\n', '\r\n')))
            .toMatchObject({ additions: 3, deletions: 2, hasCompleteDiff: true, files: 1 });
        expect(summarize(patch, { files: [{ file: 'src/a.ts', additions: 4, deletions: 0 }] }))
            .toMatchObject({ additions: 4, deletions: 0, hasCompleteDiff: true });
        expect(summarize(patch, { diff: ' ', files: [{ file: 'src/a.ts' }] }))
            .toMatchObject({ additions: 2, deletions: 1, hasCompleteDiff: true });
        expect(summarize(patch, { truncated: true })).toMatchObject({ additions: 0, deletions: 0, hasCompleteDiff: false });
        expect(summarize('--- a/src/a.ts\n+++ b/src/a.ts\n@@ -2 +1,0 @@\n-old\n@@ -4,0 +4 @@\n+new\n'))
            .toMatchObject({ additions: 1, deletions: 1, hasCompleteDiff: true });
        const created = 'diff --git a/n b/n\nnew file mode 100644\nindex 0000000..123abcd\n--- /dev/null\n+++ b/n\n@@ -0,0 +1,2 @@\n+a\n+b\n';
        expect(summarize(created)).toMatchObject({ additions: 2, deletions: 0, hasCompleteDiff: true });
        const stripped = '--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n-a\n+b\n\n c\n';
        for (const text of [`${patch}\n`, `${patch}\n\n`, stripped, stripped.replaceAll('\n', '\r\n')]) {
            expect(summarize(text)).toMatchObject({ deletions: 1, hasCompleteDiff: true });
        }
        const part = tool('call', 'edit', { input: { path: 'x' }, output: `${stripped}\n` });
        expect(toolEditorPatch(part, 'preview')).toBe('--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n-a\n+b\n \n c\n\n');
        const lastBlank = tool('call', 'edit', { input: { path: 'x' }, output: '--- a/x\n+++ b/x\n@@ -1,2 +1 @@\n-a\n\n' });
        expect(toolEditorPatch(lastBlank, 'preview')).toBe('--- a/x\n+++ b/x\n@@ -1,2 +1 @@\n-a\n \n');
        for (const text of [
            stripped.replace(' c\n', ''), `${patch}\n@@ -18 +19 @@\n-before\n+after\n`, created.replace('new file mode 100644', 'unknown header'),
            patch.slice(0, -8), `example:\n${patch}`, `${patch}more`, `${patch}+extra`, `${patch}${patch}`,
            patch.replace('-5,2', '-0,2'), patch.replace(' context', '\\ No newline at end of file\n context'),
            `${patch}@@ -6 +7 @@\n-old\n+new`, patch.replace('+added', '\\ No newline at end of file\n+added'),
            patch.replace('+5,3', '+999,3'), `${patch}@@ -18 +18 @@\n-old\n+new`,
            '--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n-a\n+b\n--- a/y\n+++ b/y\n@@ -5 +5 @@\n-c\n+d',
            '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\r--- a/y\r+++ b/y\r@@ -1 +1 @@\r-other\r+newer',
            patch.replace(' context', ' ' + 'x'.repeat(300_000)),
            patch.replace('-5,2 +5,3', '-5,2001 +5,2002').replace(' context\n', ' context\n'.repeat(2000)),
        ]) {
            expect(summarize(text)).toMatchObject({ additions: 0, deletions: 0, hasCompleteDiff: false });
        }
    });

    test('sums actual call diffs while deduplicating paths and duplicate call records', () => {
        const first = tool('edit1', 'edit', { input: { path: '/project/src/a.ts' }, metadata: { diff } });
        const result = summarizeLiveActivity([assistant('a', [
            first, first,
            tool('edit2', 'edit', { input: { path: '/project/src/a.ts' }, metadata: { diff: '@@ -1,1 +1,0 @@\n-after' } }),
        ])]);
        expect(result).toMatchObject({ files: 1, additions: 2, deletions: 2, hasCompleteDiff: true });
    });

    test('takes all patch files and never double-counts their top-level diff', () => {
        const result = summarizeLiveActivity([assistant('a', [tool('patch', 'patch', { metadata: {
            diff,
            files: [
                { file: '/project/a', patch: diff, status: 'modified' },
                { file: '/project/b', patch: '@@ -1,1 +1,0 @@\n-deleted', status: 'deleted' },
                { file: '/project/c', additions: 3, deletions: 0, status: 'added' },
            ],
        } })])]);
        expect(result).toMatchObject({ files: 3, additions: 5, deletions: 2, hasCompleteDiff: true });
    });

    test('a rename preserves the identity of a file already edited in the turn', () => {
        const result = summarizeLiveActivity([assistant('a', [
            tool('edit', 'edit', { input: { path: '/project/old.ts' }, metadata: { diff } }),
            tool('move', 'patch', { metadata: { files: [{ file: '/project/old.ts', movePath: '/project/new.ts', additions: 0, deletions: 0 }] } }),
            tool('edit-again', 'edit', { input: { path: '/project/new.ts' }, metadata: { diff } }),
        ])]);
        expect(result).toMatchObject({ files: 1, additions: 4, deletions: 2 });
        expect(result.changedFiles).toEqual([{ path: '/project/new.ts', additions: 4, deletions: 2 }]);
    });

    test('uses the whole-call diff when per-file stats are missing, without adding partial numbers', () => {
        const result = summarizeLiveActivity([assistant('a', [tool('patch', 'patch', { metadata: {
            diff: `${diff}\n@@ -1,1 +1,0 @@\n-deleted`,
            files: [{ file: '/project/a', patch: diff }, { file: '/project/b' }],
        } })])]);
        expect(result).toMatchObject({ files: 2, additions: 2, deletions: 2, hasCompleteDiff: true });
        // The call's patch cannot be split between two files, so only the
        // file with its own patch keeps numbers.
        expect(result.changedFiles).toEqual([{ path: '/project/a', additions: 2, deletions: 1 }, { path: '/project/b' }]);
    });

    test('write content is not a diff and partial stats are not shown as a complete total', () => {
        const result = summarizeLiveActivity([assistant('a', [
            tool('edit', 'edit', { input: { path: 'a' }, metadata: { diff } }),
            tool('write', 'write', { input: { path: 'b', content: 'one\ntwo\nthree' } }),
        ])]);
        expect(result).toMatchObject({ files: 2, hasCompleteDiff: false });
        expect(result.changedFiles).toEqual([{ path: 'a', additions: 2, deletions: 1 }, { path: 'b' }]);
    });

    // v2 assistant messages carry no working directory, so a path is listed
    // exactly as the tool reported it, only normalized.
    test('lists touched files as the tools reported them, in first-touch order', () => {
        const result = summarizeLiveActivity([assistant('a', [
            tool('write', 'write', { input: { path: '/project/src/new.ts' }, metadata: { diff } }),
            tool('edit', 'edit', { input: { path: '/project/src/a.ts' }, metadata: { filediff: { file: '/project/src/a.ts', additions: 1, deletions: 0 } } }),
            tool('again', 'edit', { input: { path: '/project/src/new.ts' }, metadata: { diff: '@@ -1,1 +1,0 @@\n-after' } }),
            tool('outside', 'edit', { input: { path: '/elsewhere/b.ts' }, metadata: { diff } }),
        ])]);
        expect(result.changedFiles).toEqual([
            { path: '/project/src/new.ts', additions: 2, deletions: 2 },
            { path: '/project/src/a.ts', additions: 1, deletions: 0 },
            { path: '/elsewhere/b.ts', additions: 2, deletions: 1 },
        ]);
    });

    test('a Windows tool path joins the forward-slash path git prints for the same file', () => {
        const result = summarizeLiveActivity([assistant('windows', [
            tool('one', 'edit', { input: { path: 'C:\\Project\\src\\A.ts' }, metadata: { diff } }),
            tool('two', 'edit', { input: { path: 'c:/project/src/a.ts' }, metadata: { diff } }),
        ])]);
        expect(result.changedFiles).toEqual([{ path: 'C:/Project/src/A.ts', additions: 4, deletions: 2 }]);
    });

    test('rejects truncated diff counts and counts source lines resembling diff headers', () => {
        expect(summarizeLiveActivity([assistant('a', [tool('edit', 'edit', { input: { path: 'a' }, metadata: { diff: '@@ -1,1 +1,2 @@\n-old\n+incomplete' } })])]).hasCompleteDiff).toBe(false);
        expect(summarizeLiveActivity([assistant('a', [tool('edit', 'edit', { input: { path: 'a' }, metadata: { diff: '@@ -1,1 +1,1 @@\n---source\n+++source' } })])])).toMatchObject({ additions: 1, deletions: 1 });
    });

    test('failed edits and malformed metadata cannot erase another valid change', () => {
        const result = summarizeLiveActivity([assistant('a', [
            tool('bad', 'edit', { status: 'error', error: 'failed', input: { path: 'bad' }, metadata: { diff } }),
            tool('good', 'edit', { input: { path: 'good' }, metadata: { diff, files: 'invalid' } }),
        ])]);
        expect(result).toMatchObject({ files: 1, additions: 2, deletions: 1, hasCompleteDiff: true });
    });

    test('normalizes absolute dot segments and Windows path spelling', () => {
        expect(summarizeLiveActivity([assistant('unix', [
            tool('one', 'edit', { input: { path: '/project/src/../a' }, metadata: { diff } }),
            tool('two', 'edit', { input: { path: '/project/a' }, metadata: { diff } }),
        ])]).files).toBe(1);
        expect(summarizeLiveActivity([assistant('windows', [
            tool('one', 'edit', { input: { path: 'C:\\Project\\A.ts' }, metadata: { diff } }),
            tool('two', 'edit', { input: { path: 'c:/project/./a.ts' }, metadata: { diff } }),
        ])]).files).toBe(1);
    });

    test('a confirmed no-op is not a changed file, but creating an empty file is', () => {
        expect(summarizeLiveActivity([assistant('a', [tool('patch', 'patch', { metadata: { files: [
            { file: '/project/noop', additions: 0, deletions: 0, status: 'modified' },
            { file: '/project/empty', additions: 0, deletions: 0, status: 'added' },
        ] } })])])).toMatchObject({ files: 1, additions: 0, deletions: 0, hasCompleteDiff: true });
    });
});

describe('getShownPages', () => {
    test('keeps text with a UI block in view, except the final answer and code samples', () => {
        const block = text('Overview:\n```openui-lang\nroot = Stack([])\n```');
        const sample = text('```openui-lang literal\nroot = Stack([])\n```');
        const step = assistant('step', [block, sample], { finish: 'tool-calls' });
        const answer = assistant('answer', [text('```openui-lang\nroot = Stack([])\n```')], { finish: 'stop' });
        expect(getShownPages([step, answer], answer)).toEqual([block]);
    });

    test('a form stays in view while it waits and folds with Activity once it settles; a page that only shows stays', () => {
        const form = { action: 'render.page', parameters: { ui: 'root = Stack([])', title: 'Scope', awaitAnswer: true } };
        const page = { action: 'render.page', parameters: { html: '<p>a</p>', title: 'Mockup' } };
        const waiting = tool('waiting', 'openchamber_render', { status: 'running', input: form });
        const answered = tool('answered', 'openchamber_render', { input: form, metadata: { openchamber: { ok: true, answer: { answered: true, summary: 'Minimal', data: {} } } } });
        const inChat = tool('in-chat', 'openchamber_render', { input: form, metadata: { openchamber: { ok: true, answer: { answered: false } } } });
        const stopped = tool('stopped', 'openchamber_render', { status: 'error', input: form, error: 'aborted' });
        const shown = tool('shown', 'openchamber_render', { input: page, metadata: { openchamber: { ok: true } } });
        const step = assistant('step', [waiting, answered, inChat, stopped, shown], { finish: 'tool-calls' });
        expect(getShownPages([step]).map((part) => part.id)).toEqual(['waiting', 'shown']);
        const chat = leadConversation([user(), step]).messages;
        expect(getShownPages(chat).map((part) => part.id)).toEqual(step.parts.map((part) => part.id));
        expect(getShownPages([step]).map((part) => part.id)).toEqual(['waiting', 'shown']);
    });

    test('a settled form after shown text stays between it and the reply; a secret card still folds', () => {
        const form = { action: 'render.page', parameters: { ui: 'root = Stack([])', title: 'Scope', awaitAnswer: true } };
        const answer = { metadata: { openchamber: { ok: true, answer: { answered: true, summary: 'Minimal', data: {} } } } };
        const lead = text('Overview:\n```openui-lang\nroot = Stack([])\n```\nThe one decision:');
        const asked = tool('asked', 'openchamber_render', { input: form, ...answer });
        const again = tool('again', 'openchamber_render', { input: form, ...answer });
        const reply = assistant('reply', [text('It stayed scoped.')], { finish: 'stop' });
        const step = assistant('step', [lead, asked, again], { finish: 'tool-calls' });
        expect(getShownPages([step, reply], reply)).toEqual([lead, asked, again]);

        const secret = tool('secret', 'openchamber_secret', { input: { action: 'secret.request', parameters: { name: 'TOKEN' } } });
        expect(getShownPages([assistant('step', [lead, secret], { finish: 'tool-calls' })])).toEqual([lead]);
    });
});
