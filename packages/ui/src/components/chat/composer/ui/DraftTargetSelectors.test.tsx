import React, { act } from 'react';
import { Window } from 'happy-dom';
import { describe, expect, jest, spyOn, test } from 'bun:test';
import { createRoot } from 'react-dom/client';

import { I18nProvider } from '@/lib/i18n';
import { git } from '@/lib/gitApi';
import { themes } from '@/lib/theme/themes';

import type { DraftTargetProject } from '../state/useDraftTarget';
import { useMachineWorktreeOptions } from '../state/useMachineWorktreeOptions';
import { sessionEvents } from '@/lib/sessionEvents';
import { MobileDraftTargetSheets } from './DraftTargetSelectors';
import { MobileDraftTargetTriggers } from './MobileDraftTargetTriggers';
import { DraftFolderTarget } from './DraftFolderTarget';
import { ComposerDraftTargets } from './ComposerDraftTargets';
import { DraftTitleMount } from '../input/ComposerDraftTitle';
import { DraftTitleProvider } from '../../column/DraftTitleProvider';
import { useSessionFoldersStore } from '@/stores/useSessionFoldersStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useConfigStore } from '@/stores/useConfigStore';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';

const project: DraftTargetProject = { id: 'p1', path: '/repo', label: 'repo', kind: 'project' };
const island = {
    id: 'f0f00f5875a1', name: 'island', serverId: 'island', source: 'pairing', routes: [], auto: true,
    addedAt: '', lastSeenAt: null, last: null, reach: 'online', route: 'relay', error: null, slots: null, projects: [], checkedAt: null,
};
const islandChoice = { target: { kind: 'node', nodeId: island.id, name: island.name }, reason: 'headroom', directory: `/nodes/${island.id}/repo`, passed: [] };

const renderBranchSheet = (onCreateCustomWorktree?: () => void) => renderSheet('branch', onCreateCustomWorktree);

const renderSheet = async (openPicker: 'project' | 'branch' | 'machine' | null, onCreateCustomWorktree?: () => void, onDirectoryChange = (_directory: string) => {}, unavailable = false) => {
    const win = new Window({ url: 'http://localhost' });
    const values = {
        window: win,
        document: win.document, Event: win.Event, CustomEvent: win.CustomEvent,
        navigator: win.navigator,
        localStorage: win.localStorage,
        requestAnimationFrame: win.requestAnimationFrame.bind(win),
        cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
        IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let pickerChanges = 0;
    let pickerOpen: string | null = openPicker;
    await act(async () => root.render(
        <I18nProvider>
            <MobileDraftTargetSheets
                projects={[project]}
                selectedProject={project}
                selectedDirectory="/repo"
                selectedBranchLabel="main"
                selectedBranchIsKnown
                hasUncommittedChanges={false}
                projectRootBranchOption={{ value: '/repo', label: 'main' }}
                worktreeBranchOptions={[]}
                spaceBranchOptions={[]} machineBranchOptions={[{ value: '/nodes/f0f00f5875a1/repo', label: 'island' }]}
                machineOptions={[{ id: 'local', label: 'This computer', isLocal: true }, { id: island.id, label: island.name, ...(unavailable && { unavailable: true }) }]}
                onMachineChange={openPicker === 'machine' || openPicker === null ? () => {} : undefined}
                branchItems={[{ value: '/repo', label: 'main' }]}
                showBranchSelector
                onProjectChange={() => {}}
                onDirectoryChange={onDirectoryChange}
                onCreateCustomWorktree={onCreateCustomWorktree}
                theme={themes[0]}
                openPicker={openPicker}
                onOpenPickerChange={(next) => { pickerChanges += 1; pickerOpen = next; }}
            />
        </I18nProvider>,
    ));
    const button = (label: string) => [...document.body.querySelectorAll('button')].find((node) => node.textContent?.trim() === label) ?? null;
    return { root, button, picker: () => ({ changes: pickerChanges, open: pickerOpen }) };
};

describe('draft worktree actions', () => {
    test('offer a quick worktree and the dialog, and the dialog entry closes the sheet', async () => {
        let opened = 0;
        const { root, picker, button } = await renderBranchSheet(() => { opened += 1; });
        expect(button('Quick worktree')).not.toBeNull();
        const custom = button('New worktree…');
        expect(custom).not.toBeNull();
        await act(async () => { custom?.click(); });
        expect(opened).toBe(1);
        expect(picker()).toEqual({ changes: 1, open: null });
        await act(async () => root.unmount());
    });

    test('leave the dialog entry out where the draft cannot open it', async () => {
        const { root, button } = await renderBranchSheet();
        expect(button('Quick worktree')).not.toBeNull();
        expect(button('New worktree…')).toBeNull();
        await act(async () => root.unmount());
    });
});

describe('draft machine targets', () => {
    test('a saved unavailable machine alone does not start polling', async () => {
        const previous = globalThis.fetch;
        let calls = 0;
        let sheet: Awaited<ReturnType<typeof renderSheet>> | undefined;
        try {
            globalThis.fetch = async () => { calls++; return Response.json({}); };
            sheet = await renderSheet(null, undefined, undefined, true);
            expect(calls).toBe(0);
        } finally {
            await act(async () => sheet?.root.unmount());
            globalThis.fetch = previous;
        }
    });
    for (const reach of ['removed', 'unreachable']) test(`drops a cached Auto destination once the list says ${reach}`, async () => {
        const previousFetch = globalThis.fetch;
        let reopening = false;
        let sheet: Awaited<ReturnType<typeof renderSheet>> | undefined;
        try {
            globalThis.fetch = async input => {
                if (String(input).endsWith('/auto')) return reopening ? new Promise<Response>(() => {}) : Response.json(islandChoice);
                return Response.json({ nodes: !reopening ? [island] : reach === 'removed' ? [] : [{ ...island, reach }] });
            };
            sheet = await renderSheet('machine');
            expect(sheet.button('Autoisland · most headroom')).not.toBeNull();
            await act(async () => sheet?.root.unmount());
            reopening = true;
            sheet = await renderSheet('machine');
            expect(sheet.button('Auto')?.disabled).toBe(true);
            expect(sheet.button('Autoisland · most headroom')).toBeNull();
        } finally {
            await act(async () => sheet?.root.unmount());
            globalThis.fetch = previousFetch;
        }
    });

    test('stops on an enterprise refusal and stays stopped under a known prohibition', async () => {
        const previousFetch = globalThis.fetch;
        const previous = useEnterprisePolicyStore.getState();
        let sheet: Awaited<ReturnType<typeof renderSheet>> | undefined;
        let calls = 0;
        const load = spyOn(previous, 'load').mockResolvedValue(null);
        jest.useFakeTimers();
        try {
            globalThis.fetch = async () => {
                calls++;
                return Response.json({ code: 'enterprise_mode', error: 'Disabled' }, { status: 403 });
            };
            sheet = await renderSheet(null);
            await act(async () => { jest.advanceTimersByTime(15_000); });
            expect(calls).toBe(2);
            expect(load).toHaveBeenCalledTimes(1);
            await act(async () => sheet?.root.unmount());
            useEnterprisePolicyStore.setState({ status: 'known', remoteMachines: false });
            sheet = await renderSheet(null);
            expect(calls).toBe(2);
            await act(async () => useEnterprisePolicyStore.setState({ remoteMachines: true }));
            expect(calls).toBe(4);
        } finally {
            await act(async () => sheet?.root.unmount());
            load.mockRestore();
            useEnterprisePolicyStore.setState(previous);
            globalThis.fetch = previousFetch;
            jest.useRealTimers();
        }
    });
    test('loads before opening the picker and reuses the result before the next request finishes', async () => {
        const previousFetch = globalThis.fetch;
        let calls = 0;
        let sheet: Awaited<ReturnType<typeof renderSheet>> | undefined;
        try {
            globalThis.fetch = async (input) => {
                if (++calls > 2) return new Promise<Response>(() => {});
                return Response.json(String(input).endsWith('/auto')
                    ? { target: { kind: 'local' }, reason: 'only', directory: '/repo', passed: [] }
                    : { nodes: [], localActivity: { kind: 'idle' } });
            };
            sheet = await renderSheet(null);
            expect(calls).toBe(2);
            await act(async () => sheet?.root.unmount());
            const clock = spyOn(Date, 'now').mockReturnValue(Date.now() + 35_000);
            try {
                sheet = await renderSheet('machine');
            } finally {
                clock.mockRestore();
            }
            expect(sheet.button('This computerIdle')).not.toBeNull();
            expect(document.body.textContent).toContain('AutoThis computer');
            expect(calls).toBe(4);
        } finally {
            await act(async () => sheet?.root.unmount());
            globalThis.fetch = previousFetch;
        }
    });
    test('refreshes a visible draft with the picker closed, then stops when the draft closes', async () => {
        const previousFetch = globalThis.fetch;
        const requests: string[] = [];
        let sheet: Awaited<ReturnType<typeof renderSheet>> | undefined;
        jest.useFakeTimers();
        try {
            globalThis.fetch = async input => {
                requests.push(String(input));
                return Response.json(String(input).endsWith('/auto') ? { target: null, passed: [] } : { nodes: [] });
            };
            sheet = await renderSheet(null);
            expect(requests).toHaveLength(2);
            await act(async () => { jest.advanceTimersByTime(5_000); });
            expect(requests).toHaveLength(4);
            await act(async () => sheet?.root.unmount());
            sheet = undefined;
            await act(async () => { jest.advanceTimersByTime(5_000); });
            expect(requests).toHaveLength(4);
        } finally {
            await act(async () => sheet?.root.unmount());
            jest.useRealTimers();
            globalThis.fetch = previousFetch;
        }
    });
    test('shows placeholders until reports arrive, then keeps both readings across draft mounts', async () => {
        const previousFetch = globalThis.fetch;
        const runtimeKey = getRuntimeKey();
        let resolveList!: (value: Response) => void;
        let resolveAuto!: (value: Response) => void;
        const list = new Promise<Response>(resolve => { resolveList = resolve; });
        const auto = new Promise<Response>(resolve => { resolveAuto = resolve; });
        let sheet: Awaited<ReturnType<typeof renderSheet>> | undefined;
        let calls = 0;
        try {
            switchRuntimeEndpoint({ apiBaseUrl: 'http://localhost', runtimeKey: 'picker-test' });
            globalThis.fetch = async (input) => {
                if (!String(input).includes('/nodes')) return Response.json({});
                if (++calls > 2) return new Promise<Response>(() => {});
                return String(input).endsWith('/auto') ? auto : list;
            };
            sheet = await renderSheet('machine');
            expect(document.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
            expect(document.body.textContent).not.toContain('Unknown');
            await act(async () => { resolveList(Response.json({ nodes: [], localActivity: { kind: 'idle' } })); });
            expect(document.body.textContent).toContain('This computerIdle');
            expect(sheet.button('This computerIdle')?.getAttribute('aria-current')).toBe('true');
            expect(sheet.button('islandUnknown')).not.toBeNull();
            expect(sheet.button('Auto')?.disabled).toBe(true);
            await act(async () => { resolveAuto(Response.json({ target: { kind: 'local' }, reason: 'only', directory: '/repo', passed: [] })); });
            const text = document.body.textContent;
            expect(text).toContain('AutoThis computer');
            await act(async () => sheet?.root.unmount());
            sheet = await renderSheet('machine');
            expect(calls).toBe(4);
            expect(document.body.textContent).toBe(text);
            await act(async () => switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey }));
            expect(document.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
        } finally {
            await act(async () => sheet?.root.unmount());
            if (getRuntimeKey() !== runtimeKey) switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey });
            globalThis.fetch = previousFetch;
        }
    });

    for (const result of ['confirmed', 'fallback', 'draft changed']) test(`Auto confirmation: ${result}`, async () => {
        const fallback = result === 'fallback';
        const model = `model-${result.replace(' ', '-')}`;
        const previousDraft = useSessionUIStore.getState().newSessionDraft;
        const { currentProviderId, currentModelId } = useConfigStore.getState();
        const previousFetch = globalThis.fetch;
        const selected: string[] = [];
        let recordBody!: (body: string) => void;
        const requested = new Promise<string>((resolve) => { recordBody = resolve; });
        let answerPreview!: (response: Response) => void;
        const answer = new Promise<Response>((resolve) => { answerPreview = resolve; });
        let requests = 0;
        let confirmation = '';
        let sheet: Awaited<ReturnType<typeof renderSheet>> | undefined;
        try {
            useConfigStore.setState({ currentProviderId: 'test-provider', currentModelId: model });
            useSessionUIStore.setState({ newSessionDraft: { ...previousDraft, open: true, directoryOverride: '/repo' } });
            globalThis.fetch = async (input, init) => {
                if (String(input).split('?')[0].endsWith('/nodes')) return Response.json({ nodes: [island], localActivity: { kind: 'busy' } });
                if (String(input).endsWith('/nodes/auto/confirm')) {
                    confirmation = String(init?.body);
                    if (result === 'draft changed') {
                        useSessionUIStore.setState({ newSessionDraft: { ...previousDraft, open: true, directoryOverride: '/other' } });
                    }
                    return Response.json(fallback ? { target: { kind: 'local' }, reason: 'only', directory: '/repo', passed: [] } : islandChoice);
                }
                if (!String(input).endsWith('/nodes/auto')) return previousFetch(input, init);
                requests += 1;
                recordBody(String(init?.body));
                return answer;
            };
            sheet = await renderSheet('machine', undefined, (directory) => selected.push(directory));
            expect(JSON.parse(await requested)).toEqual({ directory: '/repo', model: `test-provider/${model}` });
            expect(sheet.button('This computerBusy')).not.toBeNull();
            expect(sheet.button('Auto')?.disabled).toBe(true);
            await act(async () => {
                answerPreview(Response.json(islandChoice));
            });
            expect(selected).toEqual([]);
            expect(sheet.button('This computerBusy')).not.toBeNull();
            expect(sheet.button('islandUnknown')).not.toBeNull();
            const auto = sheet.button('Autoisland · most headroom');
            expect(auto).not.toBeNull();
            await act(async () => auto?.click());
            expect(JSON.parse(confirmation)).toEqual({ directory: '/repo', model: `test-provider/${model}`, selected: { id: island.id, directory: islandChoice.directory } });
            expect(selected).toEqual(result === 'draft changed' ? [] : [fallback ? '/repo' : islandChoice.directory]);
            expect(document.body.textContent).toContain(fallback ? 'AutoThis computer' : 'Autoisland');
            expect(requests).toBe(1);
        } finally {
            await act(async () => sheet?.root.unmount());
            globalThis.fetch = previousFetch;
            useSessionUIStore.setState({ newSessionDraft: previousDraft });
            useConfigStore.setState({ currentProviderId, currentModelId });
        }
    });

    test("list a machine's worktrees under it and create one there, quick or through the dialog", async () => {
        const win = new Window({ url: 'http://localhost' });
        const values = { window: win, document: win.document, Event: win.Event, CustomEvent: win.CustomEvent, navigator: win.navigator, localStorage: win.localStorage, IS_REACT_ACT_ENVIRONMENT: true };
        for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        const machineRoot = '/nodes/f0f00f5875a1/home/me/app';
        const created: string[] = [];
        const chosen: string[] = [];
        let pickerOpen: string | null = 'branch';
        const branches = [
            { value: machineRoot, label: 'island', startsInWorktree: true as const },
            { value: 'machine-send:abcdef012345', label: 'other', missing: true as const },
        ];
        const fetchStub = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
        let listingStarted!: () => void;
        const listing = new Promise<void>((resolve) => { listingStarted = resolve; });
        const listWorktrees = spyOn(git.worktree, 'list').mockImplementation(async () => {
            listingStarted();
            return [{ path: `${machineRoot}-fix`, name: 'fix', branch: 'fix-login', head: 'abc' }];
        });
        const Sheet = () => {
            const worktrees = useMachineWorktreeOptions(true, project.id, branches, null);
            return (
                <MobileDraftTargetSheets
                    projects={[project]} selectedProject={project} selectedDirectory={machineRoot} selectedBranchLabel="island" selectedBranchIsKnown
                    hasUncommittedChanges={false} projectRootBranchOption={{ value: '/repo', label: 'main' }} worktreeBranchOptions={[]} spaceBranchOptions={[]}
                    selectedMachineId="f0f00f5875a1"
                    machineOptions={[{ id: 'local', label: 'This computer', isLocal: true }, { id: 'f0f00f5875a1', label: 'island' }]}
                    onMachineChange={() => {}}
                    machineBranchOptions={branches}
                    machineWorktreeOptions={worktrees}
                    onCreateMachineWorktree={(target, kind) => { created.push(`${kind}:${target}`); }}
                    branchItems={[{ value: '/repo', label: 'main' }]} showBranchSelector
                    onProjectChange={() => {}} onDirectoryChange={(directory) => { chosen.push(directory); }} theme={themes[0]}
                    openPicker="branch" onOpenPickerChange={(next) => { pickerOpen = next; }}
                />
            );
        };
        const button = (label: string) => [...document.body.querySelectorAll('button')].find((node) => node.textContent?.trim() === label) ?? null;
        try {
            await act(async () => root.render(<I18nProvider><Sheet /></I18nProvider>));
            await act(async () => listing);
            expect(listWorktrees.mock.calls).toEqual([[machineRoot]]);
            expect(document.body.textContent).toContain('Starts in a new worktree on island');
            await act(async () => { button('fix-login')?.click(); });
            await act(async () => { button('Quick worktree')?.click(); });
            await act(async () => { button('New worktree…')?.click(); });
            expect(chosen).toEqual([`${machineRoot}-fix`]);
            expect(created).toEqual([`quick:${machineRoot}`, `custom:${machineRoot}`]);
            expect(pickerOpen).toBeNull();
        } finally {
            await act(async () => root.unmount());
            listWorktrees.mockRestore();
            fetchStub.mockRestore();
        }
    });
});

describe('draft project picker', () => {
    test('ends with Add project…, which closes the sheet and asks for a folder', async () => {
        let requested = 0;
        const stop = sessionEvents.onDirectoryRequest(() => { requested += 1; });
        const { root, picker, button } = await renderSheet('project');
        const add = button('Add project…');
        expect(add).not.toBeNull();
        await act(async () => { add?.click(); });
        expect(requested).toBe(1);
        expect(picker()).toEqual({ changes: 1, open: null });
        stop();
        await act(async () => root.unmount());
    });
});

describe('draft folder destination', () => {
    test('names the folder the send files the session in, and hides it once the draft leaves that scope', async () => {
        const win = new Window({ url: 'http://localhost' });
        for (const [key, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, IS_REACT_ACT_ENVIRONMENT: true })) {
            Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
        }
        const previousFolders = useSessionFoldersStore.getState().foldersMap;
        const previousDraft = useSessionUIStore.getState().newSessionDraft;
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        const draft = { ...previousDraft, open: true, target: 'project' as const, directoryOverride: '/repo', pendingWorktreeRequestId: null, targetFolderId: 'folder' };
        try {
            useSessionFoldersStore.setState({ foldersMap: { '/repo': [{ id: 'folder', name: 'Plans', sessionIds: [], createdAt: 1 }] } });
            useSessionUIStore.setState({ newSessionDraft: draft });
            await act(async () => root.render(<I18nProvider><DraftFolderTarget /></I18nProvider>));
            expect(container.textContent).toBe('In folder Plans');
            await act(async () => useSessionFoldersStore.setState({ foldersMap: { '/repo': [{ id: 'folder', name: 'Renamed', sessionIds: [], createdAt: 1 }] } }));
            expect(container.textContent).toBe('In folder Renamed');
            await act(async () => useSessionUIStore.setState({ newSessionDraft: { ...draft, directoryOverride: '/other' } }));
            expect(container.textContent).toBe('');
            await act(async () => useSessionUIStore.setState({ newSessionDraft: draft }));
            await act(async () => root.render(<I18nProvider><ComposerDraftTargets
                isVSCode isMobile={false} showSelectors={false} exiting={false}
                presentationClassName="" onOpenPicker={() => {}} selectedProject={null} projects={[]}
                selectedDirectory="/repo" selectedBranchLabel={null} selectedBranchIsKnown={false}
                hasUncommittedChanges={false} projectRootBranchOption={null} worktreeBranchOptions={[]}
                spaceBranchOptions={[]} machineBranchOptions={[]} branchItems={[]} showBranchSelector={false}
                onProjectChange={() => {}} onDirectoryChange={() => {}} theme={themes[0]}
            /></I18nProvider>));
            expect(container.textContent).toBe('In folder Renamed');
            await act(async () => useSessionFoldersStore.setState({ foldersMap: { '/repo': [] } }));
            expect(container.textContent).toBe('');
        } finally {
            await act(async () => root.unmount());
            useSessionFoldersStore.setState({ foldersMap: previousFolders });
            useSessionUIStore.setState({ newSessionDraft: previousDraft });
        }
    });
});

describe('mobile draft target triggers', () => {
    test('show machine, project and branch labels for fitting instead of icon-only triggers', async () => {
        const win = new Window({ url: 'http://localhost' });
        for (const [key, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, Element: win.Element, HTMLElement: win.HTMLElement, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
            Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
        }
        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        try {
            await act(async () => root.render(
                <I18nProvider>
                    <MobileDraftTargetTriggers
                        selectedMachineId={null}
                        machineOptions={[{ id: 'local', label: 'This computer', isLocal: true }, { id: 'node-1', label: 'island' }]}
                        selectedProject={project}
                        selectedDirectory="/repo"
                        selectedBranchLabel="main"
                        worktreeBranchOptions={[]}
                        machineWorktreeOptions={[]}
                        hasUncommittedChanges={false}
                        showBranchSelector
                        theme={themes[0]}
                        onOpenPicker={() => {}}
                    />
                </I18nProvider>,
            ));
            expect(container.querySelector('[data-fit-label="machine"]')?.textContent).toBe('This computer');
            expect(container.querySelector('[data-fit-label="project"]')?.textContent).toBe('repo');
            expect(container.querySelector('[data-fit-label="branch"]')?.textContent).toBe('main');

            const opened: string[] = [];
            await act(async () => root.render(
                <I18nProvider>
                    <DraftTitleProvider>
                        <DraftTitleMount.Consumer>{mount => <div data-welcome="" ref={mount} />}</DraftTitleMount.Consumer>
                        <MobileDraftTargetTriggers
                            heading="What's next for {project}?"
                            selectedProject={project}
                            selectedDirectory="/repo"
                            selectedBranchLabel="main"
                            machineOptions={[{ id: 'local', label: 'This computer', isLocal: true }]}
                            worktreeBranchOptions={[]}
                            hasUncommittedChanges={false}
                            showBranchSelector
                            theme={themes[0]}
                            onOpenPicker={picker => opened.push(picker)}
                        />
                    </DraftTitleProvider>
                </I18nProvider>,
            ));
            const welcome = container.querySelector('[data-welcome]')!;
            expect(welcome.querySelector('h1')?.textContent).toBe("What's next for repo?");
            expect(welcome.querySelector('h1 br')).not.toBeNull();
            expect(container.querySelectorAll('button[aria-label="repo"]')).toHaveLength(1);
            expect(container.querySelectorAll('button[aria-label="main"]')).toHaveLength(1);
            expect(welcome.querySelector('[data-fit-label="machine"]')).toBeNull();
            welcome.querySelector<HTMLButtonElement>('h1 button')?.click();
            welcome.querySelector<HTMLButtonElement>('button[aria-label="main"]')?.click();
            expect(opened).toEqual(['project', 'branch']);

            await act(async () => root.render(
                <I18nProvider>
                    <DraftTitleProvider>
                        <DraftTitleMount.Consumer>{mount => <div data-welcome="" ref={mount} />}</DraftTitleMount.Consumer>
                        <MobileDraftTargetTriggers
                            heading="What are we working on?"
                            selectedProject={{ id: 'chat', path: '', label: 'Chat', kind: 'chat' }}
                            selectedDirectory={null}
                            selectedBranchLabel={null}
                            worktreeBranchOptions={[]}
                            hasUncommittedChanges={false}
                            showBranchSelector={false}
                            theme={themes[0]}
                            onOpenPicker={picker => opened.push(picker)}
                        />
                    </DraftTitleProvider>
                </I18nProvider>,
            ));
            const noProject = container.querySelector<HTMLButtonElement>('[data-welcome] h1 + div button');
            expect(noProject?.textContent).toBe('No project');
            expect(noProject?.querySelector('svg')).toBeNull();
            expect(container.querySelector('[data-fit-label="project"]')).toBeNull();
            expect(container.querySelector('[data-fit-label="branch"]')).toBeNull();
            noProject?.click();
            expect(opened).toEqual(['project', 'branch', 'project']);

            await act(async () => root.render(
                <I18nProvider>
                    <MobileDraftTargetTriggers
                        selectedMachineId={null}
                        machineOptions={[]}
                        selectedProject={{ id: 'chat', path: '', label: 'Chat', kind: 'chat' }}
                        selectedDirectory={null}
                        selectedBranchLabel={null}
                        worktreeBranchOptions={[]}
                        machineWorktreeOptions={[]}
                        hasUncommittedChanges={false}
                        showBranchSelector={false}
                        theme={themes[0]}
                        onOpenPicker={() => {}}
                    />
                </I18nProvider>,
            ));
            expect(container.querySelector('[data-fit-label="project"]')?.textContent).toBe('Choose project');
            expect(container.querySelector('[data-fit-label="branch"]')).toBeNull();
        } finally {
            await act(async () => root.unmount());
        }
    });
});
