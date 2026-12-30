import React, { act } from 'react';
import { Window } from 'happy-dom';
import { describe, expect, spyOn, test } from 'bun:test';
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

const project: DraftTargetProject = { id: 'p1', path: '/repo', label: 'repo', kind: 'project' };

const renderBranchSheet = (onCreateCustomWorktree?: () => void) => renderSheet('branch', onCreateCustomWorktree);

const renderSheet = async (openPicker: 'project' | 'branch' | 'machine', onCreateCustomWorktree?: () => void, onDirectoryChange = (_directory: string) => {}) => {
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
                machineOptions={[{ id: 'local', label: 'This computer', isLocal: true }, { id: 'f0f00f5875a1', label: 'island' }]}
                onMachineChange={() => {}}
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
    test('Auto previews the selected model and applies the displayed choice only on click', async () => {
        const previousDraft = useSessionUIStore.getState().newSessionDraft;
        const { currentProviderId, currentModelId } = useConfigStore.getState();
        const previousFetch = globalThis.fetch;
        const selected: string[] = [];
        let recordBody!: (body: unknown) => void;
        const requested = new Promise<unknown>((resolve) => { recordBody = resolve; });
        let answerPreview!: (response: Response) => void;
        const answer = new Promise<Response>((resolve) => { answerPreview = resolve; });
        let requests = 0;
        let sheet: Awaited<ReturnType<typeof renderSheet>> | undefined;
        try {
            useConfigStore.setState({ currentProviderId: 'test-provider', currentModelId: 'test-model' });
            useSessionUIStore.setState({ newSessionDraft: { ...previousDraft, open: true, directoryOverride: '/repo' } });
            globalThis.fetch = async (input, init) => {
                if (String(input).endsWith('/nodes')) return Response.json({ nodes: [], localActivity: { kind: 'busy' } });
                if (!String(input).endsWith('/nodes/auto')) return previousFetch(input, init);
                requests += 1;
                recordBody(JSON.parse(String(init?.body)));
                return answer;
            };
            sheet = await renderSheet('machine', undefined, (directory) => selected.push(directory));
            expect(await requested).toEqual({ directory: '/repo', model: 'test-provider/test-model' });
            expect(sheet.button('AutoUnknown')?.disabled).toBe(true);
            await act(async () => {
                answerPreview(Response.json({ target: { kind: 'node', nodeId: 'f0f00f5875a1', name: 'island' }, reason: 'headroom', directory: '/nodes/f0f00f5875a1/repo', passed: [] }));
            });
            expect(selected).toEqual([]);
            expect(sheet.button('This computerBusy')).not.toBeNull();
            expect(sheet.button('islandUnknown')).not.toBeNull();
            const auto = sheet.button('Autoisland · most headroom');
            expect(auto).not.toBeNull();
            await act(async () => auto?.click());
            expect(selected).toEqual(['/nodes/f0f00f5875a1/repo']);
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
