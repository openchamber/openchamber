import { afterAll, afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import React, { act } from 'react';
import type { Agent, Message, Metadata, Session, SyntheticMessage } from '@/lib/opencode/model';
import type { ChatMessageEntry } from '../../../lib/turns/types';
import type { TimelineRowContextValue } from '../../../timeline/timelineRowContext';
import type { RenderRow } from '../../../timeline/types';
import { installDom } from '../testing/dom';

const dom = installDom();
const { ParityHarness, parityHtml, withLiveButtons } = await import('../testing/parity');
const { RowView } = await import('./rowView');
const { TurnLineView } = await import('./lines');
const { useGuestsStore } = await import('@/lib/guests/store');
const { projectTurnRecords } = await import('../../../lib/turns/projectTurnRecords');
const { createLiveTailStore } = await import('../../../timeline/liveTailStore');
const { projectSubagentHistory } = await import('@/lib/opencode/subagent-run');
const { useConfigStore } = await import('@/stores/useConfigStore');
const { useUIStore } = await import('@/stores/useUIStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useChildStoreManager } = await import('@/sync/directory-sync-hooks');
const { parseNodeMarks, useNodesStore } = await import('@/lib/locations/nodes-store');
const { loadMarkdownRendererModule } = await import('../../../markdownRendererLoader');
await loadMarkdownRendererModule();

const sessionID = 'parity-session';
const completed = Date.now();
const time = { created: completed - 200, completed };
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
const jsonReport = synthetic('json-report', subagent.metadata, '{"toString":"result"}');
const calledUnnamed = { ...synthetic('called-unnamed', subagent.metadata), description: undefined };
const calledFailed = { ...synthetic('called-failed', { ...subagent.metadata, agent: 'reviewer', state: 'error' }), description: 'review' };
const STUDIO = { kind: 'node', id: 'f0f00f5875a1', name: 'studio' };
const studioMarks = parseNodeMarks([{ ...STUDIO, state: 'complete', reach: 'online' }]) ?? [];
projectSubagentHistory([{
    info: { id: 'answer', role: 'assistant', sessionID, time, agent: 'build', modelID: 'model', providerID: 'provider', finish: 'stop' },
    parts: [{ type: 'tool', tool: 'subagent', id: 'tool', callID: 'tool', sessionID, messageID: 'answer', state: {
        status: 'completed', input: {}, output: '', time: { start: time.created, end: time.completed }, metadata: { sessionID: 'child' },
    } }],
}, { info: calledUnnamed, parts: [] }, { info: calledFailed, parts: [] }, { info: jsonReport, parts: [] }, { info: called, parts: [] }], () => time.created);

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
    ['hook completed', synthetic('hook-completed', {
        source: 'openchamber-hooks',
        hookNotice: {
            event: 'UserPromptSubmit',
            status: 'ok',
            outcomes: [{ hookId: 'h1', hookName: 'Prompt guard', scope: 'user', status: 'ok', exitCode: 0 }],
        },
    }, 'Ran 1 hook for UserPromptSubmit.\n\n- Event: UserPromptSubmit\n- Status: ok\n- Prompt guard (user) [h1]: ok; exit code 0')],
    ['hook blocked', synthetic('hook-blocked', {
        source: 'openchamber-hooks',
        hookNotice: {
            event: 'PreToolUse',
            status: 'blocked',
            outcomes: [{ hookId: 'h2', hookName: 'Tool guard', scope: 'project', status: 'blocked', exitCode: 2, reason: 'denied by policy' }],
        },
    }, 'Tool guard: blocked — denied by policy\n\n- Event: PreToolUse\n- Status: blocked\n- Tool guard (project) [h2]: blocked — denied by policy; exit code 2')],
    ['hook failed', synthetic('hook-failed', {
        source: 'openchamber-hooks',
        hookNotice: {
            event: 'Stop',
            status: 'error',
            outcomes: [{ hookId: 'h3', hookName: 'Slow hook', scope: 'user', status: 'error', timedOut: true, reason: 'Hook timed out after 500ms' }],
        },
    }, 'Slow hook: error — Hook timed out after 500ms\n\n- Event: Stop\n- Status: error\n- Slow hook (user) [h3]: error — Hook timed out after 500ms; timed out')],
    ['hidden record', { ...synthetic('hidden'), description: 'ACP embedded context' }],
];

let harness: InstanceType<typeof ParityHarness>;
let view: InstanceType<typeof RowView>;
const settings = useUIStore.getState();
const nodes = useNodesStore.getState();
const guests = useGuestsStore.getState();
const config = useConfigStore.getState();
const agent = (name: string, displayName: string): Agent => ({
    id: name, name, displayName, native: true, mode: 'subagent', hidden: false,
    request: { settings: {}, headers: {}, body: {} }, permissions: [],
});

beforeEach(() => { useConfigStore.setState({ activeDirectoryKey: '/project', agents: [agent('explore', 'explore')] }); });
afterEach(async () => {
    useConfigStore.setState(config, true);
    view?.dispose();
    await harness?.dispose();
    useGuestsStore.setState(guests, true);
    useNodesStore.setState(nodes, true);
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

function compareMarkup(slug: string, actual: Node = harness.native) {
    const fixture = readFileSync(new URL(`./__fixtures__/timelineNotice/${slug}.html`, import.meta.url), 'utf8');
    const html = fixture.slice(fixture.indexOf('\n') + 1).replace(/\n$/, '');
    expect(noticeHtml(actual)).toBe(withLiveButtons(html));
}

async function draw(row: RenderRow, providersChild?: React.ReactNode) {
    harness = new ParityHarness();
    const context = await harness.render(providersChild);
    await harness.commit(() => { view = new RowView(harness.native, row, env, context); });
}

function firstRow(info: Message, isFirstRow: boolean): RenderRow {
    return { kind: 'ungrouped', key: info.id, entry: { kind: 'ungrouped', key: info.id, isFirstRow, message: { info, parts: [] } } };
}

function turnHead(message: ChatMessageEntry, sessionPrompt: boolean): RenderRow {
    const turn = { ...projectTurnRecords([user]).turns[0], turnId: message.info.id, userMessageId: message.info.id, userMessage: message };
    return { kind: 'turn-head', key: turn.turnId, depth: 0, gapBelow: false, sessionPrompt,
        entry: { kind: 'turn', key: turn.turnId, turn, isLastTurn: true } };
}

for (const [name, info] of cases) {
    for (const inTurn of [false, true]) {
        test(`${name} ${inTurn ? 'in a turn' : 'as the first row'}`, async () => {
            useUIStore.setState({ isMobile: false, expandReasoningWhileStreaming: false });
            if (name === 'dispatched session') useNodesStore.getState().applyMarks(studioMarks);
            const now = Date.now;
            Date.now = () => time.completed;
            try {
                await draw(inTurn ? turnHead({ info, parts: [] }, false) : firstRow(info, true));
                compareMarkup(`${name.replaceAll(' ', '-')}-${inTurn ? 'in-turn' : 'first-row'}`);
                if (name !== 'running subagent' && name !== 'subagent run' && name !== 'running compaction') expect(harness.hub.getSnapshot()).toHaveLength(0);
            } finally { Date.now = now; }
        });
    }
}

test('a warning-only hook notice appears with warning styling in the native timeline', async () => {
    const info = synthetic('hook-warning', { source: 'openchamber-hooks', hookNotice: { event: 'UserPromptSubmit', status: 'error', warning: true,
        outcomes: [{ hookId: 'h1', hookName: 'Optional memory', scope: 'user', status: 'error', warning: true, exitCode: 0, reason: 'dependency failed' }] } },
        'Optional memory: warning — dependency failed');
    await draw(firstRow(info, true));
    const row = harness.native.querySelector<HTMLElement>('[role="button"]');
    expect(harness.native.textContent).toContain('Hook warning');
    expect(row?.getAttribute('aria-label')).toBe('Hook warning. Show hook results');
    expect(row?.className).toContain('bg-[var(--status-warning-background)]');
    expect(row?.className).not.toContain('status-error');
});

test('the native Stop notice opens the per-hook results before its technical details', async () => {
    const info = synthetic('hook-usage', { source: 'openchamber-hooks', hookNotice: { event: 'Stop', status: 'ok',
        outcomes: [{ hookId: 'h1', hookName: 'Hindsight', scope: 'global', status: 'ok', exitCode: 0,
            notice: { version: 1, component: 'hindsight', code: 'usage', recall: 'start', docs: 'current', memory: 'already_recorded' } }] } },
        'private markdown');
    await draw(firstRow(info, true));
    const row = harness.native.querySelector<HTMLElement>('[role="button"]');
    expect(row?.textContent).toContain('Already saved to memory');
    expect(row?.getAttribute('aria-label')).toBe('Already saved to memory. Show hook results');
    expect(row?.textContent).not.toContain('Exit code');
    await harness.commit(() => row?.click());
    expect(row?.getAttribute('aria-label')).toBe('Already saved to memory. Hide hook results');
    expect(harness.native.querySelector('li')?.textContent).toContain('Hindsight');
    expect(harness.native.querySelector('details')?.open).toBe(false);
    expect(harness.native.querySelector('details')?.textContent).toContain('Exit code 0');
    expect(harness.native.textContent).not.toContain('private');
});

async function drawCalled(info: Message) {
    const row = turnHead({ info, parts: [] }, false);
    if (row.kind !== 'turn-head') throw new Error('Expected a turn head');
    await draw(row);
    const input = { turn: row.entry.turn, wake: true, open: false, unread: false, onToggle: noop };
    const line = new TurnLineView(input, harness.context());
    const check = (label: string) => {
        expect(harness.native.querySelector('[data-notice-row] [title]')?.getAttribute('title')).toBe(label);
        expect(line.element.querySelector('[title]')?.getAttribute('title')).toBe(label);
        expect(line.element.textContent?.startsWith(label)).toBe(true);
    };
    const redraw = () => harness.commit(() => {
        view.update(row, env, harness.context());
        line.update(input, harness.context());
    });
    const rename = async (...agents: Agent[]) => {
        await act(async () => useConfigStore.setState({ agents }));
        await redraw();
    };
    const update = async (title: string, enabled: boolean) => {
        await act(async () => useGuestsStore.setState({ guests: [{
            id: 'labels', name: 'Labels', icon: 'tools', enabled, capabilities: { requested: [], granted: [] },
            tools: [{ match: 'subagent', title, name: 'Fallback', subtitle: 'Extra detail' }],
        }] }));
        await redraw();
    };
    return { line, check, update, rename };
}

test('a called notice and its folded line follow tool title changes on the same turn', async () => {
    const { line, check, update } = await drawCalled(jsonReport);
    try {
        check('Subagent finished: Background result');
        await update('{input.agent}', true);
        check('Subagent finished: explore · Background result');
        const label = line.element.querySelector('bdi');
        await update('{input.agent}', true);
        expect(line.element.querySelector('bdi')).toBe(label);
        await update('{input.agent}: {input.description}', true);
        check('Subagent finished: explore: Background result');
        await update('{input.unknown}', true);
        check('Subagent finished: Background result');
        await update('{output}', true);
        check('Subagent finished: {"toString":"result"} · Background result');
        await update('{input.agent}', true);
        check('Subagent finished: explore · Background result');
        await update('{input.agent}', false);
        check('Subagent finished: Background result');
    } finally { line.dispose(); }
});

test('a failed called notice and its folded line keep a task whose text is part of the title', async () => {
    const { line, check, update } = await drawCalled(calledFailed);
    try {
        check('Subagent failed: review');
        await update('{input.agent}', true);
        check('Subagent failed: reviewer · review');
        await update('{input.agent}: {input.description}', true);
        check('Subagent failed: reviewer: review');
    } finally { line.dispose(); }
});

test('an extension title keeps the agent id while the default label follows a renamed agent', async () => {
    const { line, check, update, rename } = await drawCalled(calledUnnamed);
    try {
        await rename(agent('explore', 'Track Scout'));
        check('Subagent finished: Track Scout');
        await update('Run by {input.agent}', true);
        check('Subagent finished: Run by explore');
        await rename(agent('explore', 'Pit Wall'));
        check('Subagent finished: Run by explore');
        await update('{input.description}', true);
        check('Subagent finished: Pit Wall');
        await rename(agent('explore', 'Race Engineer'));
        check('Subagent finished: Race Engineer');
        await rename(agent('build', 'Build'));
        check('Subagent finished: explore');
    } finally { line.dispose(); }
});

test('a session prompt opens details by keyboard and has no Revert or Fork', async () => {
    const row = turnHead(user, true);
    await draw(row);
    expect(harness.hub.getSnapshot()).toHaveLength(0);
    const context = harness.context();
    if (!context.notices) throw new Error('Expected a notice environment');
    const calls: string[][] = [];
    view.update(row, env, { ...context, notices: { ...context.notices, open: (id) => calls.push(['open', id]) } });
    expect(harness.native.querySelectorAll('button[data-row-tooltip]')).toHaveLength(0);
    compareMarkup('session-prompt-desktop-collapsed');
    const toggle = harness.native.querySelector<HTMLElement>('[role="button"]');
    await harness.commit(() => {
        toggle?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(harness.hub.getSnapshot()).toHaveLength(1);
    const buttons = [...harness.native.querySelectorAll<HTMLButtonElement>('button[data-row-tooltip]')];
    expect(buttons.map((button) => button.dataset.rowTooltip)).toEqual([context.i18n.t('contextTooltips.chat.dispatchedOpen')]);
    const open = harness.native.querySelector<HTMLButtonElement>('[data-message-action-group] button');
    expect(open === buttons[0]).toBe(true);
    compareMarkup('session-prompt-desktop-expanded');
    await harness.commit(() => open?.click());
    expect(calls).toEqual([['open', 'child']]);
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    jest.useFakeTimers();
    try {
        await harness.commit(() => toggle?.click());
        compareMarkup('session-prompt-desktop-closing');
        await harness.commit(() => view.dispose());
    } finally {
        jest.useRealTimers();
    }
    expect(harness.hub.getSnapshot()).toHaveLength(0);
});

test('a subagent run reverts and forks from its row, with the actions each surface allows', async () => {
    useUIStore.setState({ isMobile: false });
    const row = firstRow(subagent, true);
    await draw(row);
    const context = harness.context();
    const { notices } = context;
    if (!notices) throw new Error('Expected a notice environment');
    const actions = () => [...harness.native.querySelectorAll<HTMLButtonElement>('.group\\/subagent-run > div:last-child > button[data-row-tooltip]')];
    expect(actions().map((button) => button.dataset.rowTooltip)).toEqual([
        context.i18n.t('chat.messageBody.actions.revert'), context.i18n.t('chat.messageBody.actions.fork'),
    ]);
    expect(actions()[0].disabled).toBe(true);
    const calls: unknown[][] = [];
    const { revertToMessage, forkFromMessage } = useSessionUIStore.getState();
    useSessionUIStore.setState({
        revertToMessage: async (...args) => { calls.push(['revert', ...args]); return { filesUnchanged: true }; },
        forkFromMessage: async (...args) => { calls.push(['fork', ...args]); },
    });
    try {
        await harness.commit(() => view.update(row, env, { ...context, conversationOnlyRewind: true }));
        await harness.commit(() => actions()[0].click());
        const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
        expect(items.map((item) => item.textContent)).toEqual(['Rewind conversation only', 'Rewind conversation and files']);
        expect(calls).toEqual([]);
        await harness.commit(() => items[0].click());
        await harness.commit(() => view.update(row, env, { ...context, conversationOnlyRewind: false }));
        expect(actions()[0].hasAttribute('aria-haspopup')).toBe(false);
        await harness.commit(() => actions()[0].click());
        await harness.commit(() => actions()[1].click());
    } finally { useSessionUIStore.setState({ revertToMessage, forkFromMessage }); }
    expect(calls).toEqual([
        ['revert', sessionID, 'subagent', { files: false }],
        ['revert', sessionID, 'subagent', { files: true }],
        ['fork', sessionID, 'subagent'],
    ]);
    // Pointer devices lay the actions over the end of the line; a phone keeps them as a row below it.
    expect(actions()[0].parentElement?.classList.contains('absolute')).toBe(true);
    await harness.commit(() => view.update(row, env, { ...context, notices: { ...notices, mobile: true } }));
    expect(actions()).toHaveLength(2);
    expect(actions()[0].parentElement?.classList.contains('absolute')).toBe(false);
    for (const [surface, tooltips] of [['mini-chat', ['chat.messageBody.actions.revert']], ['peek', []]] as const) {
        await harness.commit(() => view.update(row, env, { ...context, notices: { ...notices, surface } }));
        expect(actions().map((button) => button.dataset.rowTooltip)).toEqual(tooltips.map((key) => context.i18n.t(key)));
    }
});

test('a subagent notice without a description names its agent, folded and expanded, and follows the catalog', async () => {
    const row = firstRow({ ...subagent, description: undefined }, true);
    useConfigStore.setState({ agents: [agent('explore', 'Track Scout')] });
    await draw(row);
    const headerRow = () => harness.native.querySelector<HTMLElement>('.group\\/tool');
    expect(headerRow()?.textContent).toContain('Track Scout');
    await harness.commit(() => harness.native.querySelector<HTMLElement>('.cursor-pointer .cursor-pointer')?.click());
    expect(headerRow()?.textContent).toContain('Track Scout');
    expect(harness.native.querySelector('[aria-hidden="false"]') === null).toBe(false);
    await act(async () => useConfigStore.setState({ agents: [agent('explore', 'Pit Wall')] }));
    await harness.commit(() => view.update(row, env, harness.context()));
    expect(headerRow()?.textContent).toContain('Pit Wall');
    await act(async () => useConfigStore.setState({ agents: [agent('build', 'Build')] }));
    await harness.commit(() => view.update(row, env, harness.context()));
    expect(headerRow()?.textContent).toContain('explore');
});

test('a subagent notice keeps its task description over the agent name', async () => {
    useConfigStore.setState({ agents: [agent('explore', 'Track Scout')] });
    await draw(firstRow(subagent, true));
    const text = harness.native.querySelector('.group\\/tool')?.textContent;
    expect(text).toContain('Background result');
    expect(text).not.toContain('Track Scout');
});

for (const { label, status, output, truncated, shown, hidden } of [
    { label: 'last failure line', status: 'exited', output: 'Opening terminal\nsudo: a password is required\n', truncated: false, shown: 'sudo: a password is required', hidden: 'Opening terminal' },
    { label: 'no output', status: 'exited', output: '', truncated: false, shown: 'exited (1)', hidden: null },
    { label: 'timeout', status: 'timeout', output: 'Compiling 34/120\n', truncated: false, shown: 'timeout', hidden: 'Compiling 34/120' },
    { label: 'truncated output', status: 'exited', output: '1\n2\n16566\n', truncated: true, shown: 'exited (1)', hidden: '16566' },
] as const) {
    test(`collapsed shell notice reports ${label}`, async () => {
        await draw(firstRow({ ...shell, command: 'sudo true', status, exit: 1,
            output: { output, cursor: output.length, size: output.length, truncated } }, true));
        expect(harness.native.textContent).toContain('sudo true');
        expect(harness.native.textContent).toContain(shown);
        if (hidden) expect(harness.native.textContent).not.toContain(hidden);
    });
}

const dispatchedResult = (origin: typeof STUDIO | undefined, chosenByAuto: boolean) => synthetic('dispatched', {
    source: 'openchamber-session', sessionID: 'child', state: 'completed', title: 'README heading',
    ...(origin ? { origin } : {}), ...(chosenByAuto ? { chosenByAuto } : {}),
});

for (const { origin, auto, place } of [
    { origin: STUDIO, auto: false, place: 'on studio' },
    { origin: undefined, auto: false, place: undefined },
    { origin: STUDIO, auto: true, place: 'Least busy machine: studio' },
    { origin: undefined, auto: true, place: 'Least busy machine: this computer' },
] as const) {
    test(`a dispatched result ${place ? `shows "${place}"` : 'shows no place'} beside its title only when the hub has machines`, async () => {
        const result = firstRow(dispatchedResult(origin, auto), true);
        await draw(result);
        if (place) expect(harness.native.textContent).not.toContain(place);
        await act(async () => useNodesStore.getState().applyMarks(studioMarks));
        await harness.commit(() => view.update(result, env, harness.context()));
        const shown = harness.native.textContent ?? '';
        if (place) expect(shown).toContain(place);
        else expect(shown).not.toContain('on this computer');
    });
}

test('an older completed compaction without a recorded model has no attribution', async () => {
    await draw(firstRow({ ...compaction, model: undefined }, true));
    expect(harness.native.textContent).toContain('Conversation compacted');
    expect(harness.native.textContent).not.toContain(' · ');
});

test('session prompts follow the live title across directories and have no Revert or Fork on any surface', async () => {
    useUIStore.setState({ isMobile: true });
    const row = turnHead(user, true);
    let manager: ReturnType<typeof useChildStoreManager> | undefined;
    const Capture = () => { manager = useChildStoreManager(); return null; };
    await draw(row, <Capture />);
    expect(harness.native.querySelector('bdi')?.textContent).toBe('Saved title');
    compareMarkup('session-prompt-mobile-saved-title');
    const directory = '/elsewhere';
    const child: Session = { id: 'child', directory, projectID: 'project', title: ' Live title ', cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: time.created, updated: time.completed } };
    await act(async () => manager?.ensureChild(directory, { bootstrap: false }).setState({ session: [child] }));
    const context = harness.context();
    await harness.commit(() => view.update(row, env, context));
    expect(harness.native.querySelector('bdi')?.textContent).toBe('Live title');
    compareMarkup('session-prompt-mobile-live-title');
    const { notices } = context;
    if (!notices) throw new Error('Expected a notice environment');
    await act(async () => manager?.ensureChild(directory, { bootstrap: false }).setState({
        session: [{ ...child, time: { ...child.time, updated: time.completed + 100 } }],
    }));
    expect(harness.context().notices === notices).toBe(true);
    for (const surface of ['mini-chat', 'peek'] as const) {
        await harness.commit(() => view.update(row, env, { ...context, notices: { ...notices, surface } }));
        compareMarkup('session-prompt-mobile-live-title');
        expect(harness.native.querySelectorAll('button[data-row-tooltip]')).toHaveLength(0);
        expect(harness.hub.getSnapshot()).toHaveLength(0);
    }
});
