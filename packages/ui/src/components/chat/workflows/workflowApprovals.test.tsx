import React, { act } from 'react';
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import type { ChatMessageEntry } from '../lib/turns/types';
import type { WorkflowRun } from '@/lib/workflows/model';
import { installDom, type TestDom } from '../engine/native/testing/dom';

const moduleDom = installDom();
const { useUIStore } = await import('@/stores/useUIStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { opencodeClient } = await import('@/lib/opencode/client');
const { useWorkflowRunsStore } = await import('@/lib/workflows/store');
const { ParityProviders } = await import('../engine/native/testing/ParityProviders');
const { PendingWorkflowApprovals } = await import('./PendingWorkflowApprovals');
const { WorkflowLiveColumn } = await import('./WorkflowLiveColumn');
const { WorkflowAgentsView } = await import('./WorkflowAgentsView');
const { applyGlobalBlockingRequestEvents, resetGlobalBlockingRequests } = await import('@/sync/global-blocking-requests');
const { WorkflowsPanel } = await import('./WorkflowsPanel');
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
const assistant = (id: string, parts: ChatMessageEntry['parts']): ChatMessageEntry => ({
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
    try {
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
    } finally {
        resetGlobalBlockingRequests();
    }
});

test("an agent placed without a model shows the model its machine's session answers with", async () => {
    const machineDirectory = '/nodes/a1b2c3d4e5f6/repo';
    const agentId = 'ses_machine_default_model';
    const run: WorkflowRun = {
        ...runOf('machine-run'),
        state: 'running',
        agents: [{ key: 'agent', label: 'Machine agent', phase: null, state: 'running', sessionId: agentId, directory: machineDirectory }],
    };
    await act(async () => root.render(
        <ParityProviders sessionId={sessionId} directory={directory}>
            <WorkflowAgentsView run={run} directory={directory} />
        </ParityProviders>,
    ));
    expect(host.textContent).not.toContain('deepseek-v4.1-flash');
    const store = getSyncChildStores().ensureChild(machineDirectory, { bootstrap: false });
    const answer = { ...assistant('machine-answer', []).info, sessionID: agentId, providerID: 'opencode-go', modelID: 'deepseek-v4.1-flash' };
    await act(async () => store.setState({ message: { [agentId]: [answer] } }));
    expect(host.textContent).toContain('deepseek-v4.1-flash');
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
