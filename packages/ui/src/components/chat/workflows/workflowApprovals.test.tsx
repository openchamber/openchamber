import React, { act } from 'react';
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import type { ChatMessageEntry } from '../lib/turns/types';
import type { AssistantMessage } from '@/lib/opencode/model';
import type { WorkflowRun } from '@/lib/workflows/model';
import { installDom, type TestDom } from '../engine/native/testing/dom';

const moduleDom = installDom();
const { useUIStore } = await import('@/stores/useUIStore');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { OperatorChildWorkflowApprovals } = await import('./OperatorChildWorkflowApprovals');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { opencodeClient } = await import('@/lib/opencode/client');
const { useWorkflowRunsStore } = await import('@/lib/workflows/store');
const { ParityProviders } = await import('../engine/native/testing/ParityProviders');
const { PendingWorkflowApprovals } = await import('./PendingWorkflowApprovals');
const { WorkflowLiveColumn } = await import('./WorkflowLiveColumn');
const { WorkflowAgentsView } = await import('./WorkflowAgentsView');
const { WorkflowQuestionBlock } = await import('./WorkflowQuestionBlock');
const { applyGlobalBlockingRequestEvents, resetGlobalBlockingRequests } = await import('@/sync/global-blocking-requests');
const { WorkflowsPanel } = await import('./WorkflowsPanel');
const { WorkflowRunDialog } = await import('./WorkflowRunDialog');
const { useWorkflowAgentModel } = await import('./workflowRunPresentation');
const { WorkStatusWorkflowsSection } = await import('../work-status/WorkStatusWorkflowsSection');
const { default: MessageList } = await import('../MessageList');
await moduleDom.restore();

const sessionId = 'workflow-approvals';
const directory = '/project';
const runOf = (id: string): WorkflowRun => ({
    id, parentSessionId: sessionId, directory, name: `Workflow ${id}`, description: 'Review files',
    state: 'awaiting-approval', attempt: 0, createdAt: 1, currentPhase: null, phases: [], agents: [], steps: [], questions: [], logs: [],
});
const proposal = (id: string, messageID: string) => ({
    type: 'tool', tool: 'openchamber_workflow', id, callID: id, sessionID: sessionId, messageID,
    state: { status: 'completed', input: { action: 'workflow.run' },
        output: JSON.stringify({ ok: true, action: 'workflow.run', data: { runId: id } }), time: { start: 1, end: 2 } },
} as const);
const assistant = (id: string, parts: ChatMessageEntry['parts']): ChatMessageEntry & { info: AssistantMessage } => ({
    info: { id, sessionID: sessionId, role: 'assistant', agent: 'build', modelID: 'model', providerID: 'provider', time: { created: 2 } },
    parts,
});

let dom: TestDom;
let host: HTMLDivElement;
let root: Root;
let savedUi: ReturnType<typeof useUIStore.getState>;
let savedSession: ReturnType<typeof useSessionUIStore.getState>;
let savedRuns: ReturnType<typeof useWorkflowRunsStore.getState>;

beforeEach(() => {
    dom = installDom(async (input) => {
        const url = String(input);
        if (url.includes('event')) return new Response(new ReadableStream({}), { headers: { 'Content-Type': 'text/event-stream' } });
        if (url.includes('session-warming')) return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
        if (url.endsWith('/location')) return Response.json({ directory, project: { directory } });
        if (url.endsWith('/home')) return Response.json({ home: '/home/test' });
        if (url.includes('/saved')) return Response.json({ workflows: [] });
        return Response.json([]);
    });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    savedUi = useUIStore.getState();
    savedSession = useSessionUIStore.getState();
    savedRuns = useWorkflowRunsStore.getState();
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    useSessionUIStore.setState({ currentSessionId: sessionId });
});

afterEach(async () => {
    await act(async () => root.unmount());
    resetGlobalBlockingRequests();
    useWorkflowRunsStore.setState(savedRuns);
    useSessionUIStore.setState(savedSession);
    useUIStore.setState(savedUi);
    await dom.restore();
});

const cards = () => host.querySelectorAll('[data-component="workflow-run"]');
const seedRuns = (runs: WorkflowRun[]) => useWorkflowRunsStore.setState({
    bySession: { [sessionId]: { status: 'ready', runs } }, byDirectory: { [directory]: 'ready' },
});

test('the live board and focused agent read the machine session in its own directory', async () => {
    const machineDirectory = '/nodes/a1b2c3d4e5f6/repo';
    const agentId = 'ses_machine_workflow_agent';
    const call = assistant('machine-step', []).info;
    const run: WorkflowRun = {
        ...runOf('machine-run'),
        state: 'running',
        agents: [{ key: 'machine-agent', label: 'Machine agent', phase: null, state: 'running', sessionId: agentId, directory: machineDirectory }],
    };
    const loadHistory = spyOn(opencodeClient, 'getSessionMessages').mockRejectedValue(new Error('Network unavailable'));
    const draw = async (selected: string | null) => act(async () => root.render(
        <ParityProviders sessionId={sessionId} directory={directory}>
            <WorkflowLiveColumn run={run} directory={directory} selected={selected} onSelect={() => {}} />
        </ParityProviders>,
    ));
    try {
        await draw(null);
        const store = getSyncChildStores().ensureChild(machineDirectory, { bootstrap: false });
        await act(async () => store.setState({
            message: { [agentId]: [{ ...call, sessionID: agentId }] },
            session_status: { [agentId]: { type: 'retry', attempt: 2, next: 0, message: 'Machine retry' } },
            part: { [call.id]: [
                { type: 'tool', id: 'machine-call', messageID: call.id, sessionID: agentId, callID: 'machine-call', tool: 'read', state: { status: 'running', input: { filePath: '/repo/machine.txt' }, time: { start: 1 } } },
                { type: 'text', id: 'machine-text', messageID: call.id, sessionID: agentId, text: 'Text from the machine' },
            ] },
        }));
        expect(host.textContent).toContain('Machine retry');
        expect(host.textContent).toContain('machine.txt');
        await draw('machine-agent');
        expect(host.textContent).toContain('machine.txt');
        expect(host.textContent).toContain('Text from the machine');
        expect(loadHistory.mock.calls.some(([id, , dir]) => id === agentId && dir === machineDirectory)).toBe(true);
    } finally {
        loadHistory.mockRestore();
    }
});

test('a machine agent waiting on a permission says so in the run view and opens its session in one click', async () => {
    const machineDirectory = '/nodes/a1b2c3d4e5f6/repo';
    const agentId = 'ses_machine_waiting';
    const opened: unknown[] = [];
    useUIStore.setState({ openContextPanelTab: (dir, tab) => { opened.push({ dir, target: tab?.targetDirectory }); } });
    const run: WorkflowRun = {
        ...runOf('machine-run'),
        state: 'running',
        agents: [{ key: 'agent', label: 'Machine agent', phase: null, state: 'running', sessionId: agentId, directory: machineDirectory, startedAt: 1 }],
    };
    await act(async () => root.render(
        <ParityProviders sessionId={sessionId} directory={directory}>
            <WorkflowAgentsView run={run} directory={directory} />
        </ParityProviders>,
    ));
    expect(host.textContent).not.toContain('needs permission');
    await act(async () => applyGlobalBlockingRequestEvents(machineDirectory, [{
        type: 'permission.asked',
        properties: { id: 'perm', sessionID: agentId, action: 'bash', resources: ['ls'], metadata: {} },
    }]));
    expect(host.textContent).toContain('needs permission');
    const row = host.querySelector<HTMLButtonElement>('button[title="Open its session to answer"]');
    if (!row) throw new Error('Expected the waiting agent row to open its session');
    await act(async () => row.click());
    expect(opened).toEqual([{ dir: directory, target: machineDirectory }]);
});

test('opening a waiting agent from the phone Workflows tab closes the drawer', async () => {
    const { MobileWorkspaceDrawer } = await import('@/apps/MobileWorkspaceDrawer');
    const agentId = 'ses_phone_waiting';
    const actions: string[] = [];
    useUIStore.setState({ isMobile: true });
    useSessionUIStore.setState({ setCurrentSession: async (id) => { actions.push(`open:${id}`); } });
    seedRuns([{
        ...runOf('phone-run'),
        state: 'running',
        agents: [{ key: 'agent', label: 'Phone agent', phase: null, state: 'running', sessionId: agentId }],
    }]);
    applyGlobalBlockingRequestEvents(directory, [{
        type: 'permission.asked',
        properties: { id: 'phone-perm', sessionID: agentId, action: 'bash', resources: ['ls'], metadata: {} },
    }]);
    await act(async () => root.render(
        <ParityProviders sessionId={sessionId} directory={directory}>
            <MobileWorkspaceDrawer
                open tab="workflows" onClose={() => actions.push('close')}
                onTabChange={() => {}} registerPreviewBackHandler={() => {}}
                pendingChangesDiff={null} pendingChangesCommit={null}
                onOpenPlan={() => {}} onOpenReceivedPage={() => {}}
            />
        </ParityProviders>,
    ));
    const row = document.querySelector<HTMLButtonElement>('button[title="Open its session to answer"]');
    if (!row) throw new Error('Expected a waiting agent in the mobile drawer');
    await act(async () => row.click());
    expect(actions).toEqual([`open:${agentId}`, 'close']);
});

test('a waiting local agent opens in the run worktree from the progress row and live card', async () => {
    const runDirectory = '/other-worktree';
    const agentId = 'ses_local_waiting';
    const opened: { owner: string; target: string | null | undefined }[] = [];
    useUIStore.setState({ isMobile: false, openContextPanelTab: (owner, tab) => { opened.push({ owner, target: tab?.targetDirectory }); } });
    const run: WorkflowRun = {
        ...runOf('worktree-run'), directory: runDirectory, state: 'running',
        agents: [{ key: 'agent', label: 'Local agent', phase: null, state: 'running', sessionId: agentId }],
    };
    applyGlobalBlockingRequestEvents(runDirectory, [{
        type: 'permission.asked',
        properties: { id: 'local-perm', sessionID: agentId, action: 'bash', resources: ['ls'], metadata: {} },
    }]);
    const draw = (selected: string | null) => act(async () => root.render(
        <ParityProviders sessionId={sessionId} directory={directory}>
            <WorkflowAgentsView run={run} directory={directory} />
            <WorkflowLiveColumn run={run} directory={directory} selected={selected} onSelect={() => {}} />
        </ParityProviders>,
    ));
    await draw(null);
    const buttons = host.querySelectorAll<HTMLButtonElement>('button[title="Open its session to answer"]');
    expect(buttons).toHaveLength(2);
    for (const button of buttons) await act(async () => button.click());
    await draw('agent');
    const focused = Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'Open session');
    if (!focused) throw new Error('Expected the focused agent to offer Open session');
    await act(async () => focused.click());
    expect(opened).toEqual(Array(3).fill({ owner: directory, target: runDirectory }));
});

test('a focused agent replaces its timer with a visible permission label when it starts waiting', async () => {
    const agentId = 'ses_focused_waiting';
    const run: WorkflowRun = {
        ...runOf('focused-run'), state: 'running',
        agents: [{ key: 'agent', label: 'Focused agent', phase: null, state: 'running', sessionId: agentId, startedAt: 1, endedAt: 13501 }],
    };
    await act(async () => root.render(
        <ParityProviders sessionId={sessionId} directory={directory}>
            <WorkflowLiveColumn run={run} directory={directory} selected="agent" onSelect={() => {}} />
        </ParityProviders>,
    ));
    expect(host.textContent).toContain('13.5s');
    await act(async () => applyGlobalBlockingRequestEvents(directory, [{
        type: 'permission.asked',
        properties: { id: 'focus-perm', sessionID: agentId, action: 'bash', resources: ['ls'], metadata: {} },
    }]));
    expect(host.textContent).toContain('needs permission');
    expect(host.textContent).not.toContain('13.5s');
});

test('a default-model agent shows its latest named reply model even before that reply reports usage', async () => {
    const agentId = 'ses_fallback_model';
    const run: WorkflowRun = {
        ...runOf('fallback-run'), state: 'running',
        agents: [{ key: 'agent', label: 'Fallback agent', phase: null, state: 'running', sessionId: agentId }],
    };
    await act(async () => root.render(
        <ParityProviders sessionId={sessionId} directory={directory}>
            <WorkflowAgentsView run={run} directory={directory} />
        </ParityProviders>,
    ));
    const store = getSyncChildStores().ensureChild(directory, { bootstrap: false });
    await act(async () => store.setState({ message: { [agentId]: [
        { ...assistant('measured-answer', []).info, sessionID: agentId, modelID: 'previous-model', tokens: { input: 5, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } },
        { ...assistant('fallback-answer', []).info, sessionID: agentId, modelID: 'fallback-model' },
        { ...assistant('unattributed-answer', []).info, sessionID: agentId, modelID: '' },
    ] } }));
    expect(host.querySelector('[title="provider/fallback-model"]')).not.toBeNull();
});

test("an agent placed without a model shows the model its machine's session answers with", async () => {
    const machineDirectory = '/nodes/a1b2c3d4e5f6/repo';
    const agentId = 'ses_machine_default_model';
    const agent = { key: 'agent', label: 'Machine agent', phase: null, state: 'running', sessionId: agentId, directory: machineDirectory } as const;
    const Model = ({ label }: { label: string }) => <span>{label}: {useWorkflowAgentModel(agent, directory)}</span>;
    const draw = (label: string) => act(async () => root.render(
        <ParityProviders sessionId={sessionId} directory={directory}>
            <Model label={label} />
        </ParityProviders>,
    ));
    await draw('Model');
    expect(host.textContent).not.toContain('deepseek-v4.1-flash');
    let modelReads = 0;
    const answer = {
        ...assistant('machine-answer', []).info, sessionID: agentId, providerID: 'opencode-go',
        get modelID() { modelReads += 1; return 'deepseek-v4.1-flash'; },
    };
    const manager = getSyncChildStores();
    await act(async () => {
        manager.ensureChild(machineDirectory, { bootstrap: false }).setState({ message: { [agentId]: [answer] } });
    });
    expect(host.textContent).toContain('deepseek-v4.1-flash');
    const readCount = modelReads;
    expect(readCount).toBeGreaterThan(0);
    await act(async () => {
        manager.ensureChild(directory, { bootstrap: false }).setState({ message: { [agentId]: [{ ...assistant('unrelated', []).info }] } });
    });
    await draw('Actual model');
    expect(host.textContent).toContain('Actual model: opencode-go/deepseek-v4.1-flash');
    expect(modelReads).toBe(readCount);
});

test('opening a workflow agent from its status row passes the agent directory', async () => {
    Object.defineProperty(window, '__VSCODE_CONFIG__', { configurable: true, value: { workspaceFolder: directory } });
    const opened: { id: string | null; directory: string | null | undefined }[] = [];
    const machineDirectory = '/nodes/a1b2c3d4e5f6/repo';
    useSessionUIStore.setState({ setCurrentSession: async (id, dir) => { opened.push({ id, directory: dir }); } });
    seedRuns([{
        ...runOf('machine-run'),
        state: 'running',
        agents: [{ key: 'agent', label: 'Machine agent', phase: null, state: 'running', sessionId: 'ses_machine', directory: machineDirectory }],
    }]);
    await act(async () => root.render(
        <ParityProviders sessionId={sessionId} directory={directory}>
            <WorkStatusWorkflowsSection sessionId={sessionId} directory={directory} />
        </ParityProviders>,
    ));
    const row = host.querySelector<HTMLButtonElement>('button[aria-label^="Open agent Machine agent"]');
    if (!row) throw new Error('Expected a workflow agent row');
    await act(async () => row.click());
    expect(opened).toEqual([{ id: 'ses_machine', directory: machineDirectory }]);
});

const operator = (id: string, parentID: string) => ({
    id, parentID, title: id, directory, projectID: 'project', time: { created: 1, updated: 2 },
    cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    metadata: { openchamber: { kind: 'operator-child', parentID } },
});

test('approval discovery stays linear even with hundreds of operator children', async () => {
    const saved = useGlobalSessionsStore.getState();
    let reads = 0;
    const sessions = Array.from({ length: 9171 }, (_, i) => ({
        ...operator(`child-${i}`, i < 200 ? sessionId : 'elsewhere'),
        get parentID() { reads++; return i < 200 ? sessionId : 'elsewhere'; },
    }));
    try {
        saved.applySnapshot(sessions, []);
        useWorkflowRunsStore.setState({ bySession: Object.fromEntries(sessions.slice(0, 200).map(({ id }) =>
            [id, { status: 'ready', runs: id === 'child-199' ? [{ ...runOf('last'), parentSessionId: id }] : [] }])) });
        reads = 0;
        await act(async () => root.render(
            <ParityProviders sessionId={sessionId} directory={directory}>
                <OperatorChildWorkflowApprovals sessionId={sessionId} />
            </ParityProviders>,
        ));
        expect(host.querySelector('[data-operator-child-workflow="child-199"]')).not.toBeNull();
        expect(reads).toBeLessThanOrEqual(sessions.length * 2);
    } finally {
        await act(async () => useGlobalSessionsStore.setState(saved));
    }
});

test('operator approvals follow active sibling order, ancestry, titles and run state', async () => {
    const saved = useGlobalSessionsStore.getState();
    const a = operator('a', sessionId);
    const b = operator('b', sessionId);
    const c = operator('c', 'a');
    const run = (id: string) => ({ ...runOf(`run-${id}`), parentSessionId: id });
    const order = () => Array.from(host.querySelectorAll('[data-operator-child-workflow]'),
        el => el.getAttribute('data-operator-child-workflow'));
    try {
        saved.applySnapshot([c, a, b], []);
        useWorkflowRunsStore.setState({ bySession: Object.fromEntries([a, b, c].map(({ id }) =>
            [id, { status: 'ready', runs: [run(id)] }])) });
        await act(async () => root.render(
            <ParityProviders sessionId={sessionId} directory={directory}>
                <OperatorChildWorkflowApprovals sessionId={sessionId} />
            </ParityProviders>,
        ));
        expect(order()).toEqual(['a', 'b', 'c']);
        await act(async () => saved.upsertSession(operator('b', 'elsewhere')));
        expect(order()).toEqual(['a', 'c']);
        await act(async () => saved.upsertSession({ ...b, title: 'Renamed' }));
        expect(order()).toEqual(['a', 'b', 'c']);
        expect(host.textContent).toContain('Renamed');
        await act(async () => saved.removeSessions(['a']));
        expect(order()).toEqual(['b']);
        await act(async () => useWorkflowRunsStore.getState().apply({ ...run('b'), state: 'declined' }));
        expect(order()).toEqual([]);
    } finally {
        await act(async () => useGlobalSessionsStore.setState(saved));
    }
});

test('the footer shows each missing approval and cedes it once the call loads', async () => {
    const runs = [runOf('first'), runOf('second')];
    seedRuns(runs);
    const draw = async (messages: ChatMessageEntry[], target = sessionId) => act(async () => root.render(
        <ParityProviders sessionId={target} directory={directory}>
            <PendingWorkflowApprovals sessionId={target} messages={messages} />
        </ParityProviders>,
    ));
    await draw([]);
    expect(cards()).toHaveLength(2);
    await draw([assistant('step', [proposal('first', 'step')])]);
    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.textContent).toContain('Workflow second');
    await act(async () => useWorkflowRunsStore.getState().apply({ ...runs[1], state: 'declined' }));
    expect(cards()).toHaveLength(0);
    await draw([], 'other');
    expect(cards()).toHaveLength(0);
});

test('the native live row takes over the approval from the footer while the snapshot stays stale', async () => {
    const geometry = spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 720, 600));
    const run = runOf('streaming');
    seedRuns([run]);
    const user: ChatMessageEntry = {
        info: { id: 'prompt', role: 'user', sessionID: sessionId, time: { created: 1 } },
        parts: [{ type: 'text', id: 'request', sessionID: sessionId, messageID: 'prompt', text: 'Request' }],
    };
    const progress = (id: string) => assistant(id, [{ type: 'text', id: `${id}-text`, sessionID: sessionId, messageID: id, text: 'Preparing approval' }]);
    const step = progress('live-step');
    const draw = async (messages: ChatMessageEntry[]) => act(async () => root.render(
        <ParityProviders sessionId={sessionId} directory={directory}>
            <MessageList sessionKey={sessionId} directory={directory} messages={messages} sessionIsWorking
                activeStreamingMessageId={messages.at(-1)?.info.id} activeStreamingPhase="streaming" isLoadingOlder={false} />
        </ParityProviders>,
    ));
    try {
        await draw([user, step]);
        expect(cards()).toHaveLength(1);
        const store = getSyncChildStores().getChild(directory);
        if (!store) throw new Error('Expected mounted directory store');
        await act(async () => store.setState({ part: { [step.info.id]: [...step.parts, proposal(run.id, step.info.id)] } }));
        expect(step.parts).toHaveLength(1);
        expect(host.querySelectorAll('[data-turn-row] [data-component="workflow-run"]')).toHaveLength(1);
        expect(cards()).toHaveLength(1);
        await draw([user, step, progress('next-step')]);
        expect(host.querySelectorAll('[data-turn-row] [data-component="workflow-run"]')).toHaveLength(1);
        expect(cards()).toHaveLength(1);
    } finally {
        geometry.mockRestore();
    }
});

test('the panel uses the decline endpoint and disables both buttons until it responds', async () => {
    seedRuns([runOf('pending')]);
    const originalFetch = globalThis.fetch;
    let finish = () => {};
    const requests: { url: string; method?: string }[] = [];
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        if (!String(input).endsWith('/pending/decline')) return originalFetch(input, init);
        requests.push({ url: String(input), method: init?.method });
        await new Promise<void>((resolve) => { finish = resolve; });
        return Response.json({});
    });
    try {
        await act(async () => root.render(<ParityProviders sessionId={sessionId} directory={directory}>
            <WorkflowsPanel directory={directory} />
        </ParityProviders>));
        const approve = host.querySelector<HTMLButtonElement>('button[aria-label="Run workflow"]');
        const decline = host.querySelector<HTMLButtonElement>(`button[aria-label="Don't run"]`);
        if (!approve || !decline) throw new Error('Expected both workflow actions');
        await act(async () => decline.click());
        expect(requests).toEqual([{ url: '/api/openchamber/workflows/pending/decline', method: 'POST' }]);
        expect([approve.disabled, decline.disabled]).toEqual([true, true]);
        await act(async () => finish());
        expect([approve.disabled, decline.disabled]).toEqual([false, false]);
    } finally {
        finish();
        fetchSpy.mockRestore();
    }
});

test('each status row keeps its own progress on the action that started it', async () => {
    seedRuns([runOf('one'), runOf('two')]);
    const originalFetch = globalThis.fetch;
    const finish = new Map<string, () => void>();
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const id = /workflows\/(one|two)\/(?:approve|decline)$/.exec(String(input))?.[1];
        if (!id) return originalFetch(input, init);
        await new Promise<void>((resolve) => { finish.set(id, resolve); });
        return Response.json({});
    });
    try {
        await act(async () => root.render(<ParityProviders sessionId={sessionId} directory={directory}>
            <WorkStatusWorkflowsSection sessionId={sessionId} directory={directory} />
        </ParityProviders>));
        const actions = (label: string) => Array.from(host.querySelectorAll('button')).filter((button) => button.textContent === label);
        const busy = (label: string) => actions(label).map((button) => button.getAttribute('aria-busy'));
        // The newest run, two, is listed first.
        await act(async () => actions("Don't run")[0]?.click());
        await act(async () => actions('Run workflow')[1]?.click());
        expect(busy("Don't run")).toEqual(['true', 'false']);
        expect(busy('Run workflow')).toEqual(['false', 'true']);
        await act(async () => finish.get('one')?.());
        expect(busy("Don't run")).toEqual(['true', 'false']);
        expect(busy('Run workflow')).toEqual(['false', 'false']);
        expect(actions('Run workflow').map((button) => button.disabled)).toEqual([true, false]);
    } finally {
        finish.forEach((resolve) => resolve());
        fetchSpy.mockRestore();
    }
});

test('an open workflow question renders its markdown and keeps its line breaks', async () => {
    const { loadMarkdownRendererModule } = await import('@/components/chat/markdownRendererLoader');
    await loadMarkdownRendererModule();
    const run: WorkflowRun = {
        ...runOf('markdown-question'),
        state: 'waiting',
        questions: [{
            key: 'lines', phase: null, askedAt: 1, choices: null,
            question: 'First line\nSecond line',
        }, {
            key: 'table', phase: null, askedAt: 2,
            question: 'Pick **one**\n\n| Verdict | Reason |\n| --- | --- |\n| delete | old |\n| keep | new |',
            choices: ['Run the report', 'Skip this round'],
        }],
    };
    await act(async () => root.render(<ParityProviders sessionId={sessionId} directory={directory}>
        <WorkflowQuestionBlock run={run} />
    </ParityProviders>));
    const lines = [...host.querySelectorAll('p')].find((paragraph) => paragraph.textContent?.includes('First line'));
    expect(lines?.querySelectorAll('br')).toHaveLength(1);
    expect(lines?.textContent).toContain('Second line');
    expect(host.querySelector('strong')?.textContent).toBe('one');
    expect(host.querySelector('table')).not.toBeNull();
    expect(host.querySelector('td')?.textContent).toBe('delete');
    expect(host.textContent).not.toContain('| Verdict | Reason |');
});

test('the fields of a workflow question are corrected by the keyboard on a phone only', async () => {
    const run: WorkflowRun = {
        ...runOf('asking'),
        state: 'waiting',
        questions: [
            { key: 'open', phase: null, askedAt: 1, question: 'Which files first?', choices: null },
            { key: 'pick', phase: null, askedAt: 2, question: 'Run the report?', choices: ['Run it', 'Skip it'] },
        ],
    };
    const keyboards = () => Array.from(host.querySelectorAll('input'), (field) => (
        ['aria-label', 'autocorrect', 'autocapitalize', 'spellcheck'].map((name) => field.getAttribute(name))
    ));
    useUIStore.setState({ isMobile: false });
    await act(async () => root.render(<ParityProviders sessionId={sessionId} directory={directory}>
        <WorkflowQuestionBlock run={run} />
    </ParityProviders>));
    expect(keyboards()).toEqual([
        ['Your answer', 'off', 'off', 'false'],
        ['Add a note (optional)', 'off', 'off', 'false'],
    ]);
    await act(async () => useUIStore.setState({ isMobile: true }));
    expect(keyboards()).toEqual([
        ['Your answer', 'on', 'sentences', 'false'],
        ['Add a note (optional)', 'on', 'sentences', 'false'],
    ]);
});

test('on a phone the keyboard corrects only the text arguments of a run, since a string can be a branch or a path', async () => {
    const request: React.ComponentProps<typeof WorkflowRunDialog>['request'] = {
        title: 'Audit', notes: [], run: async () => {},
        spec: {
            branch: { type: 'string' }, brief: { type: 'text' },
            paths: { type: 'array' }, ports: { type: 'array', items: 'integer' },
            ratio: { type: 'number' }, limit: { type: 'integer' },
        },
    };
    const autocorrect = () => Object.fromEntries(Array.from(document.querySelectorAll('[id^="workflow-arg-"]'), (field) => (
        [field.id.replace('workflow-arg-', ''), field.getAttribute('autocorrect')]
    )));
    useUIStore.setState({ isMobile: false });
    await act(async () => root.render(<ParityProviders sessionId={sessionId} directory={directory}>
        <WorkflowRunDialog request={request} onClose={() => {}} />
    </ParityProviders>));
    expect(autocorrect()).toEqual({ branch: 'off', brief: 'off', paths: 'off', ports: 'off', ratio: 'off', limit: 'off' });
    await act(async () => useUIStore.setState({ isMobile: true }));
    expect(autocorrect()).toEqual({ branch: 'off', brief: 'on', paths: 'off', ports: 'off', ratio: 'off', limit: 'off' });
});

test('opening a run brings the panel back to its question view, even on the run already shown', async () => {
    const { openWorkflowRunInPanel } = await import('@/lib/workflows/panel');
    seedRuns([{ ...runOf('asking'), state: 'waiting' }]);
    await act(async () => root.render(<ParityProviders sessionId={sessionId} directory={directory}>
        <WorkflowsPanel directory={directory} />
    </ParityProviders>));
    const viewButton = (label: string) => host.querySelector<HTMLButtonElement>(`nav button[aria-label="${label}"]`);
    await act(async () => viewButton('Script')?.click());
    expect(viewButton('Script')?.getAttribute('aria-current')).toBe('page');
    await act(async () => openWorkflowRunInPanel(directory, sessionId, 'asking'));
    expect(viewButton('Progress')?.getAttribute('aria-current')).toBe('page');
});

test('a card waiting for approval names its script and opens it in the panel', async () => {
    seedRuns([{ ...runOf('saved'), savedName: 'saved' }, runOf('inline')]);
    const { WorkflowRunCard } = await import('./WorkflowRunCard');
    await act(async () => root.render(<ParityProviders sessionId={sessionId} directory={directory}>
        <div data-card="saved"><WorkflowRunCard sessionId={sessionId} runId="saved" /></div>
        <div data-card="inline"><WorkflowRunCard sessionId={sessionId} runId="inline" /></div>
        <WorkflowsPanel directory={directory} />
    </ParityProviders>));
    const card = (id: string) => host.querySelector<HTMLElement>(`[data-card="${id}"]`);
    const tab = (label: string) => host.querySelector(`nav button[aria-label="${label}"]`)?.getAttribute('aria-current');
    for (const [id, label] of [['saved', 'Saved workflow'], ['inline', 'Script of this run']] as const) {
        const button = [...card(id)?.querySelectorAll('button') ?? []].find((item) => item.textContent === label);
        await act(async () => button?.click());
        expect(tab('Script')).toBe('page');
        expect(host.querySelector('.workflows-header__run-name')?.textContent).toBe(`Workflow ${id}`);
    }
    const name = card('inline')?.querySelector('button');
    await act(async () => name?.click());
    expect(tab('Progress')).toBe('page');
});

test('a card waiting for approval shows the models and agents of each phase, and drops them once it runs', async () => {
    const planned = { models: [], sessionModel: false, scriptModel: false, agents: null };
    const run: WorkflowRun = { ...runOf('planned'), phases: ['Read', 'Check', 'Write'], plan: [
        { ...planned, phase: 'Read', models: ['go/flash', 'go/pro'], agents: 3 },
        { ...planned, phase: 'Check', sessionModel: true, agents: 1 },
        { ...planned, phase: null, scriptModel: true },
    ] };
    seedRuns([run]);
    const { WorkflowRunCard } = await import('./WorkflowRunCard');
    await act(async () => root.render(<ParityProviders sessionId={sessionId} directory={directory}>
        <WorkflowRunCard sessionId={sessionId} runId="planned" />
    </ParityProviders>));
    const rows = () => [...host.querySelectorAll('ol li')].map((row) => row.textContent);
    expect(rows()).toEqual(['Readflash, pro×3', "Checkthis chat's model×1", 'Write', 'Other agentsthe script picks the model']);
    await act(async () => seedRuns([{ ...run, state: 'running', plan: undefined }]));
    expect(rows()).toEqual(['Read', 'Check', 'Write']);
});
