import { afterAll, afterEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Message, Metadata, Session, SyntheticMessage } from '@/lib/opencode/model';
import type { ChatMessageEntry } from '../../../lib/turns/types';
import type { TimelineRowContextValue } from '../../../timeline/timelineRowContext';
import type { RenderRow } from '../../../timeline/types';
import { installDom } from '../testing/dom';

const dom = installDom();
const { ParityHarness, parityHtml } = await import('../testing/parity');
const { RowView } = await import('./rowView');
const { TimelineNotice, SessionPromptNotice } = await import('../../../message/TimelineNotice');
const { default: TurnItem } = await import('../../../components/TurnItem');
const { NestedRow } = await import('../../../components/NestedRow');
const { projectTurnRecords } = await import('../../../lib/turns/projectTurnRecords');
const { createLiveTailStore } = await import('../../../timeline/liveTailStore');
const { keepCommandSubagentReports } = await import('@/lib/opencode/subagent-run');
const { useUIStore } = await import('@/stores/useUIStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useChildStoreManager } = await import('@/sync/directory-sync-hooks');
const { ChatSurfaceContext } = await import('../../../chatSurfaceContextValue');
const { loadMarkdownRendererModule } = await import('../../../markdownRendererLoader');
await loadMarkdownRendererModule();

const sessionID = 'parity-session';
const time = { created: Date.now() - 200, completed: Date.now() };
const noop = () => {};
const env: TimelineRowContextValue = {
    turnExpansion: new Map(), onToggleTurnActivity: noop, shouldAnimateUserMessage: () => false,
    onUserAnimationConsumed: noop, streamingTailKey: null, liveTail: createLiveTailStore(), sessionIsWorking: false,
    activeStreamingMessageId: null, activeStreamingPhase: null,
};
const synthetic = (id: string, metadata?: Metadata, text = 'The **details** are here.'): SyntheticMessage => ({
    id, role: 'synthetic', sessionID, time, text, description: 'Background result', metadata,
});
const shell: Extract<Message, { role: 'shell' }> = {
    id: 'shell', role: 'shell', sessionID, time, shellID: 'sh', command: 'echo hello', status: 'exited', exit: 0,
    output: { output: 'hello\n', cursor: 6, size: 6, truncated: false },
};
const compaction: Extract<Message, { role: 'compaction' }> = {
    id: 'compaction', role: 'compaction', sessionID, time, status: 'completed', reason: 'auto', summary: 'A **summary**.',
    model: { id: 'model', providerID: 'provider' },
};
const user: ChatMessageEntry = {
    info: { id: 'prompt', role: 'user', sessionID, time, metadata: { openchamber: { promptedBy: { sessionID: 'child', title: 'Saved title' } } } },
    parts: [{ type: 'text', id: 'text', sessionID, messageID: 'prompt', text: 'Read **this**.' }],
};
const subagent = synthetic('subagent', { source: 'subagent', childID: 'child', state: 'completed', agent: 'explore' });
const called = synthetic('called', subagent.metadata);
keepCommandSubagentReports([{
    info: { id: 'answer', role: 'assistant', sessionID, time, agent: 'build', modelID: 'model', providerID: 'provider', finish: 'stop' },
    parts: [{ type: 'tool', tool: 'subagent', id: 'tool', callID: 'tool', sessionID, messageID: 'answer', state: {
        status: 'completed', input: {}, output: '', time: { start: time.created, end: time.completed }, metadata: { sessionID: 'child' },
    } }],
}, { info: called, parts: [] }], () => time.created);

const cases: [string, Message][] = [
    ['compaction', compaction],
    ['empty compaction', { ...compaction, summary: '' }],
    ['failed compaction', { ...compaction, status: 'failed', summary: '', error: { type: 'unknown', message: 'Failed to compact' } }],
    ['running compaction', { ...compaction, status: 'running', summary: '' }],
    ['shell', shell],
    ['failed shell', { ...shell, exit: 1 }],
    ['running shell', { ...shell, status: 'running' }],
    ['shell wake', synthetic('wake', { source: 'shell', shellID: 'sh', state: 'completed' })],
    ['cancelled shell wake', synthetic('cancelled', { source: 'shell', shellID: 'sh', state: 'cancelled' })],
    ['subagent run', subagent],
    ['running subagent', { ...subagent, id: 'subagent-run:child', metadata: { ...subagent.metadata, state: 'running' } }],
    ['called subagent', called],
    ['dispatched session', synthetic('dispatched', { source: 'openchamber-session', sessionID: 'child', state: 'error', title: '  Build report  ' })],
    ['untitled dispatched session', synthetic('dispatched', { source: 'openchamber-session', sessionID: 'child', state: 'cancelled' })],
    ...(['completed', 'failed', 'stopped', 'declined'] as const).map((state): [string, Message] => [`workflow ${state}`, synthetic('workflow', { source: 'openchamber-workflow', runId: 'run', name: 'Review', state })]),
    ['share answer', synthetic('share', { source: 'openchamber-share-answer', callId: 'call', recipientId: 'recipient', label: 'Review', title: 'Fallback' }, 'Summary: "A short answer"')],
    ['plugin', synthetic('plugin')],
    ['restart', synthetic('restart', { notice: 'restart' })],
    ['command failed', synthetic('command', { source: 'shell', state: 'error' })],
    ['moved', { id: 'moved', role: 'system', sessionID, time, text: 'Working directory: /project/work', metadata: { notice: 'instructions', instructionSources: ['core/environment'] } }],
    ['pull request', synthetic('pr', { source: 'openchamber-pr-watch', url: 'https://github.com/example/repo/pull/42', events: ['checks-failed'], failedChecks: ['CI'] }, '<openchamber-pull-request number="42">')],
    ['extension wait', synthetic('wait', { source: 'openchamber-wait', subject: 'Quota', outcome: 'ended', summary: 'Quota reset' })],
    ['timer', synthetic('timer', { source: 'openchamber-wait', subject: 'Timer', outcome: 'fired', summary: '', extension: null, type: 'timer', minutes: 2 })],
    ['page answer', synthetic('page', { source: 'openchamber-page-answer', title: 'Review', outcome: 'answered' }, '{"summary":"Approved"}')],
    ['lead answer', synthetic('lead', { openchamberLeadAnswer: { question: 'Which license?', answer: 'MIT' } })],
    ['lead handover', synthetic('lead', { source: 'openchamber-lead-handover', title: 'Review' })],
    ['hidden record', { ...synthetic('hidden'), description: 'ACP embedded context' }],
];

let harness: InstanceType<typeof ParityHarness>;
let view: InstanceType<typeof RowView>;
const settings = useUIStore.getState();

afterEach(async () => {
    view?.dispose();
    await harness?.dispose();
    useUIStore.setState({ isMobile: settings.isMobile, expandReasoningWhileStreaming: settings.expandReasoningWhileStreaming });
});
afterAll(async () => { await dom.restore(); });

function noticeHtml(root: Node) {
    const copy = root.cloneNode(true);
    if (!(copy instanceof HTMLElement)) throw new Error('Expected native content');
    for (const node of copy.querySelectorAll('[data-base-ui-tooltip-trigger][data-slot="tooltip-trigger"]')) {
        node.removeAttribute('data-base-ui-tooltip-trigger');
        node.removeAttribute('id');
    }
    for (const node of copy.querySelectorAll('[data-row-tooltip]')) node.removeAttribute('data-row-tooltip');
    for (const node of copy.querySelectorAll('[id], [aria-controls]')) {
        for (const name of ['id', 'aria-controls']) {
            const value = node.getAttribute(name);
            if (value?.match(/^oc-(?:timeline-notice|notice-detail)-\d+$/)) node.setAttribute(name, '_r_u7_');
        }
    }
    return parityHtml(copy);
}

function compareMarkup() {
    const oracle = document.querySelector('[data-parity-oracle]');
    if (!oracle) throw new Error('Expected a React notice');
    expect(noticeHtml(harness.native)).toBe(noticeHtml(oracle));
}

async function draw(row: RenderRow, oracle: React.ReactNode) {
    harness = new ParityHarness();
    const context = await harness.render(oracle);
    await harness.commit(() => { view = new RowView(harness.native, row, env, context); });
}

function firstRow(info: Message, isFirstRow: boolean): RenderRow {
    return { kind: 'ungrouped', key: info.id, entry: { kind: 'ungrouped', key: info.id, isFirstRow, message: { info, parts: [] } } };
}

function turnHead(message: ChatMessageEntry, sessionPrompt: boolean) {
    const turn = { ...projectTurnRecords([user]).turns[0], turnId: message.info.id, userMessageId: message.info.id, userMessage: message };
    const row: RenderRow = { kind: 'turn-head', key: turn.turnId, depth: 0, gapBelow: false, underFold: false, finalMessageId: undefined, sessionPrompt,
        entry: { kind: 'turn', key: turn.turnId, turn, isLastTurn: true } };
    return { turn, row };
}

for (const [name, info] of cases) {
    for (const inTurn of [false, true]) {
        test(`${name} ${inTurn ? 'in a turn' : 'as the first row'}`, async () => {
            useUIStore.setState({ isMobile: false, expandReasoningWhileStreaming: false });
            const now = Date.now;
            Date.now = () => time.completed;
            try {
                if (inTurn) {
                    const { row, turn } = turnHead({ info, parts: [] }, false);
                    await draw(row, <NestedRow depth={0}><TurnItem turn={turn} renderMessage={() => <TimelineNotice message={info} />} /></NestedRow>);
                } else await draw(firstRow(info, true), <TimelineNotice message={info} isFirstRow />);
                compareMarkup();
                if (name !== 'running subagent' && name !== 'subagent run' && name !== 'running compaction') expect(harness.hub.getSnapshot()).toHaveLength(0);
            } finally { Date.now = now; }
        });
    }
}

test('a session prompt opens details by keyboard and delegates its native actions', async () => {
    const { row, turn } = turnHead(user, true);
    await draw(row, <NestedRow depth={0}><TurnItem turn={turn} sessionPrompt renderMessage={() => null} /></NestedRow>);
    expect(harness.hub.getSnapshot()).toHaveLength(0);
    const context = harness.context();
    if (!context.notices) throw new Error('Expected a notice environment');
    const calls: string[][] = [];
    view.update(row, env, { ...context, notices: { ...context.notices, open: (id) => calls.push(['open', id]) } });
    const cut = [...harness.native.querySelectorAll<HTMLButtonElement>('button[data-row-tooltip]')];
    expect(cut.map((button) => button.dataset.rowTooltip)).toEqual([
        context.i18n.t('chat.messageBody.actions.revert'), context.i18n.t('chat.messageBody.actions.fork'),
    ]);
    compareMarkup();
    const { revertToMessage, forkFromMessage } = useSessionUIStore.getState();
    useSessionUIStore.setState({
        revertToMessage: async (...args) => { calls.push(['revert', ...args]); return { filesUnchanged: true }; },
        forkFromMessage: async (...args) => { calls.push(['fork', ...args]); },
    });
    try {
        await harness.commit(() => cut.forEach((button) => button.click()));
    } finally { useSessionUIStore.setState({ revertToMessage, forkFromMessage }); }
    expect(harness.hub.getSnapshot()).toHaveLength(0);
    const toggle = harness.native.querySelector<HTMLElement>('[role="button"]');
    const oracleToggle = document.querySelector<HTMLElement>('[data-parity-oracle] [role="button"]');
    await harness.commit(() => {
        toggle?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        oracleToggle?.click();
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(harness.hub.getSnapshot()).toHaveLength(1);
    const open = harness.native.querySelector<HTMLButtonElement>('[data-message-action-group] button');
    expect(open?.dataset.rowTooltip).toBe(context.i18n.t('contextTooltips.chat.dispatchedOpen'));
    compareMarkup();
    await harness.commit(() => open?.click());
    expect(calls).toEqual([['revert', sessionID, 'prompt'], ['fork', sessionID, 'prompt'], ['open', 'child']]);
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    await harness.commit(() => {
        toggle?.click();
        oracleToggle?.click();
    });
    compareMarkup();
    await harness.commit(() => view.dispose());
    expect(harness.hub.getSnapshot()).toHaveLength(0);
});

test('session prompts follow the live title across directories and keep surface-specific actions', async () => {
    useUIStore.setState({ isMobile: true });
    const { row, turn } = turnHead(user, true);
    let manager: ReturnType<typeof useChildStoreManager> | undefined;
    const Capture = () => { manager = useChildStoreManager(); return null; };
    const oracle = (mode: React.ComponentProps<typeof ChatSurfaceContext.Provider>['value']) => <ChatSurfaceContext.Provider value={mode}>
        <Capture />
        <SessionPromptNotice message={user} origin={{ sessionID: 'child', title: 'Saved title' }} />
    </ChatSurfaceContext.Provider>;
    await draw(row, <><Capture /><NestedRow depth={0}><TurnItem turn={turn} sessionPrompt renderMessage={() => null} /></NestedRow></>);
    expect(harness.native.querySelector('bdi')?.textContent).toBe('Saved title');
    compareMarkup();
    const directory = '/elsewhere';
    const child: Session = { id: 'child', directory, projectID: 'project', title: ' Live title ', cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: time.created, updated: time.completed } };
    await act(async () => manager?.ensureChild(directory, { bootstrap: false }).setState({ session: [child] }));
    const context = harness.context();
    await harness.commit(() => view.update(row, env, context));
    expect(harness.native.querySelector('bdi')?.textContent).toBe('Live title');
    compareMarkup();
    const { notices } = context;
    if (!notices) throw new Error('Expected a notice environment');
    await act(async () => manager?.ensureChild(directory, { bootstrap: false }).setState({
        session: [{ ...child, time: { ...child.time, updated: time.completed + 100 } }],
    }));
    expect(harness.context().notices === notices).toBe(true);
    for (const [surface, count] of [['mini-chat', 1], ['peek', 0]] as const) {
        await harness.render(oracle(surface));
        await harness.commit(() => view.update(row, env, { ...context, notices: { ...notices, surface } }));
        const expected = document.querySelector('[data-parity-oracle]');
        const actual = harness.native.querySelector('[data-turn-id]');
        if (!expected || !actual) throw new Error('Expected both notices');
        expect(noticeHtml(actual)).toBe(noticeHtml(expected));
        expect(actual.querySelectorAll('button[data-row-tooltip]')).toHaveLength(count);
        expect(harness.hub.getSnapshot()).toHaveLength(0);
    }
});
