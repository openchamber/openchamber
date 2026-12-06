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
const { useWorkflowRunsStore } = await import('@/lib/workflows/store');
const { ParityProviders } = await import('../engine/native/testing/ParityProviders');
const { PendingWorkflowApprovals } = await import('./PendingWorkflowApprovals');
const { WorkflowsPanel } = await import('./WorkflowsPanel');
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
