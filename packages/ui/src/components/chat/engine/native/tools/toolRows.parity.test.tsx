import { expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Window as HappyWindow } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import { useBackgroundShellsStore } from '@/sync/background-shells';
import type { Agent, ToolPart as ToolPartData, ToolInput, Metadata } from '@/lib/opencode/model';
import { selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useGuestsStore } from '@/lib/guests/store';
import { resolveGuestToolPresentation } from '@/lib/guests/tool-presentation';
import type { InstalledGuest } from '@/lib/guests/types';
import { useDeviceInfo } from '@/lib/device';
import { getFileTypeIconHref } from '@/lib/fileTypeIcons';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useUIStore } from '@/stores/useUIStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { DedicatedMobileAppProvider } from '@/apps/mobileAppContext';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { contrastRatio } from '@/lib/theme/color';
import { getDefaultTheme } from '@/lib/theme/themes';
import type { Theme } from '@/types/theme';
import type { RuntimeAPIs } from '@/lib/api/types';
import { onRowExpand } from '../../../lib/scroll/timelineScrollIntent';
import { ChatColumnActionsContext, ChatTranscriptDirectoryContext } from '../../../chatColumnSession';
import type { TurnActivityRecord } from '../../../lib/turns/types';
import { StaticToolRow } from '../../../message/parts/ProgressiveGroup';
import ToolPart from '../../../message/parts/ToolPart';
import { IslandHub } from '../islandHub';
import { canonicalHtml } from '../canonicalHtml';
import type { NativeContext } from '../types';
import { writeExpandedToolsCache } from '../../../message/expandedToolsCache';
import { createExpandableToolRow, createStaticToolRow, useNativeToolRowsEnvironment } from './index';

const customIcon = 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E';
const guest: InstalledGuest & { icons: Record<string, string> } = {
    id: 'parity-catalog',
    name: 'Parity Catalog',
    icon: 'task',
    icons: { 'inspect.svg': customIcon },
    entry: 'panel/index.html',
    capabilities: { requested: [], granted: [] },
    toolAccents: [
        { match: 'subagent', agent: 'input.agent' },
        { match: 'deploy_check', value: 'input.env', tones: { staging: 'info' } },
        { match: 'execute', value: 'input.code', tones: { 'deploy.check()': 'success' } },
        { match: 'parity_catalog_*', value: 'input.project', tones: { Demo: 'info' } },
        { match: 'shell', value: 'input.command', tones: { 'exit 1': 'success' } },
        { match: 'glob', value: 'input.pattern', tones: { '**/*.ts': 'warning' } },
        { match: 'catalog.read', value: 'input.path', tones: { 'src/a.ts': 'info' } },
    ],
    tools: [{ match: 'catalog.read', name: 'Inspect', icon: 'inspect.svg' }, {
        match: 'parity_catalog_list',
        name: 'Catalog',
        icon: 'checkbox-circle',
        title: 'Catalog for {input.project}',
        subtitle: '{output.total} entries',
        inputCode: { field: 'query', language: 'sql' },
        hideInputPreview: true,
        output: 'json',
    }],
};
const catalogQuery = 'SELECT name\nFROM catalog;';

let sequence = 0;
const startedAt = 9_000_000_000_000;
function toolPart(tool: string, input: ToolInput, status: ToolPartData['state']['status'] = 'completed', metadata: Metadata = {}, output = ''): ToolPartData {
    const id = `parity-${++sequence}`;
    const time = { start: startedAt, end: startedAt + 200 };
    return {
        tool, type: 'tool', id, callID: id, messageID: `message-${id}`, sessionID: 'session-parity', executed: true,
        state: status === 'pending' ? { status, input, raw: '' }
            : status === 'running' ? { status, input, metadata, time: { start: time.start } }
                : status === 'error' ? { status, input, error: output || 'Oops', metadata, time }
                    : { status, input, metadata, output, time },
    };
}

function activity(part: ToolPartData): TurnActivityRecord {
    return { kind: 'tool', id: part.id, part, turnId: '', messageId: part.messageID, partIndex: 0 };
}

function normalized(markup: Element | null): string {
    if (!markup) throw new Error('Missing rendered tool row');
    const copy = markup.cloneNode(true);
    if (!(copy instanceof Element)) throw new Error('Missing tool row element');
    for (const trigger of copy.querySelectorAll('[data-row-tooltip]')) trigger.removeAttribute('data-row-tooltip');
    for (const trigger of copy.querySelectorAll('[data-base-ui-tooltip-trigger][id^="base-ui-"]')) trigger.removeAttribute('id');
    return canonicalHtml(copy).replaceAll('><', '>\n<');
}

function tooltipLabels(element: HTMLElement) {
    const triggers = [...element.querySelectorAll('button[data-row-tooltip]')];
    for (const trigger of triggers) expect(trigger.getAttribute('data-row-tooltip-side')).toBeNull();
    return triggers.map((trigger) => trigger.getAttribute('data-row-tooltip'));
}

function Portals({ hub }: { hub: IslandHub }) {
    const islands = React.useSyncExternalStore(hub.subscribe, hub.getSnapshot);
    return <>{islands.map(({ id, node, element }) => createPortal(element, node, id))}</>;
}

// The matrix renders about 160 rows twice, React and native, including a 2,100-line diff: 0.7 s on an M5,
// 4 s on a Linux x86 runner, so the default 5 s limit fails it on CI's slower machines.
test('native tool rows match React markup and keep tool interactions on their original nodes', async () => {
    const happyWindow = new HappyWindow({ url: 'http://localhost' });
    const globals = {
        window: happyWindow, document: happyWindow.document, navigator: happyWindow.navigator,
        localStorage: happyWindow.localStorage, customElements: happyWindow.customElements,
        Node: happyWindow.Node, Text: happyWindow.Text, NodeList: happyWindow.NodeList,
        Element: happyWindow.Element, HTMLElement: happyWindow.HTMLElement, SVGElement: happyWindow.SVGElement,
        Event: happyWindow.Event, CustomEvent: happyWindow.CustomEvent, KeyboardEvent: happyWindow.KeyboardEvent,
        MutationObserver: happyWindow.MutationObserver, ResizeObserver: happyWindow.ResizeObserver,
        requestAnimationFrame: happyWindow.requestAnimationFrame.bind(happyWindow),
        cancelAnimationFrame: happyWindow.cancelAnimationFrame.bind(happyWindow),
        getComputedStyle: happyWindow.getComputedStyle.bind(happyWindow), IS_REACT_ACT_ENVIRONMENT: true,
    };
    const restore = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    const oldGuests = useGuestsStore.getState();
    const oldConfig = useConfigStore.getState();
    const { skills: oldSkills, skillsByDirectory } = useSkillsStore.getState();
    const oldFileIcons = useUIStore.getState().showToolFileIcons;
    const oldMobile = useUIStore.getState().isMobile;
    const oldDirectory = useDirectoryStore.getState().currentDirectory;
    const oldShells = useBackgroundShellsStore.getState();
    const reactHost = document.createElement('div');
    const nativeHost = document.createElement('div');
    document.body.append(reactHost, nativeHost);
    const root = createRoot(reactHost);
    const hub = new IslandHub();
    const frames: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (fn) => frames.push(fn);
    const drainFrames = async () => {
        while (frames.length > 0) {
            await act(async () => {
                for (const frame of frames.splice(0)) frame(0);
            });
        }
    };
    const sdk = OpenCode.make({
        baseUrl: 'http://localhost',
        fetch: async () => new Response('[]', { headers: { 'Content-Type': 'application/json' } }),
    });
    let collected: NativeContext | undefined;
    const unavailable = (): never => { throw new Error('Unexpected runtime API call'); };
    const theme = getDefaultTheme(true);
    let themeContext: ThemeContextValue = {
        currentTheme: theme, availableThemes: [theme], customThemeIds: [], customThemesLoading: false,
        setTheme: unavailable, reloadCustomThemes: unavailable, importTheme: unavailable,
        deleteImportedTheme: unavailable,
        themeMode: 'dark', setThemeMode: unavailable, lightThemeId: getDefaultTheme(false).metadata.id,
        darkThemeId: theme.metadata.id, setLightThemePreference: unavailable, setDarkThemePreference: unavailable,
    };
    const editorCalls: { file: string; line?: number }[] = [];
    const diffCalls: { file: string; line?: number; patch?: string }[] = [];
    const subtaskCalls: [string, string | null][] = [];
    const column = {
        pinned: true,
        openSession: (sessionId: string, directory: string | null) => { subtaskCalls.push([sessionId, directory]); },
        openTimelineDialog: unavailable,
        focusInput: unavailable,
    };
    const editorRuntime: RuntimeAPIs = {
        runtime: { platform: 'vscode', isDesktop: false, isVSCode: true },
        editor: {
            openFile: async (file, line) => { editorCalls.push({ file, line }); },
            openDiff: async (_, file, _label, options) => { diffCalls.push({ file, ...options }); },
        },
        get terminal() { return unavailable(); },
        get git() { return unavailable(); },
        get files() { return unavailable(); },
        get settings() { return unavailable(); },
        get notifications() { return unavailable(); },
        get sourceControl() { return unavailable(); },
    };
    function Capture({ children }: React.PropsWithChildren) {
        const i18n = useI18n();
        const directory = useEffectiveDirectory();
        const agents = useConfigStore((state) => selectConfigAgentsForDirectory(state, directory));
        const device = useDeviceInfo();
        const runtime = React.useContext(RuntimeAPIContext);
        const toolRows = useNativeToolRowsEnvironment('session-parity', directory);
        const showToolFileIcons = useUIStore((state) => state.showToolFileIcons);
        collected = {
            islands: hub, i18n, directory, device, sessionId: 'session-parity',
            agents,
            settings: { showToolFileIcons },
            toolRows: {
                ...toolRows, runtime, openChatLink: () => {}, themeVariant: 'dark',
                resolvePresentation: resolveGuestToolPresentation,
            },
        };
        return <>{children}<Portals hub={hub} /></>;
    }
    let mobileFiles = 0;
    const mobileActions = {
        openFiles: () => { mobileFiles++; }, openPlan: unavailable, openSharedPage: unavailable, openChanges: unavailable, openSourceBoard: unavailable,
    };
    const render = async (children: React.ReactNode, runtime: RuntimeAPIs | null = null, mobile = false) => {
        await act(async () => {
            root.render(
                <RuntimeAPIContext.Provider value={runtime}>
                    <ThemeSystemContext.Provider value={themeContext}>
                        <SyncProvider sdk={sdk} directory="/repo"><I18nProvider>
                            <ChatTranscriptDirectoryContext.Provider value="/repo">
                                <ChatColumnActionsContext.Provider value={column}>
                                    {mobile ? <DedicatedMobileAppProvider actions={mobileActions}><Capture>{children}</Capture></DedicatedMobileAppProvider> : <Capture>{children}</Capture>}
                                </ChatColumnActionsContext.Provider>
                            </ChatTranscriptDirectoryContext.Provider>
                        </I18nProvider></SyncProvider>
                    </ThemeSystemContext.Provider>
                </RuntimeAPIContext.Provider>,
            );
        });
        if (!collected) throw new Error('Missing native context');
        return collected;
    };
    const attach = async (element: HTMLElement) => {
        nativeHost.replaceChildren(element);
        await act(async () => hub.commit());
    };
    const expectParity = (element: HTMLElement, label: string) => {
        expect(`${label}\n${normalized(element)}`).toBe(`${label}\n${normalized(reactHost.firstElementChild)}`);
    };
    const unmount = async (view: { dispose(): void }) => {
        await act(async () => {
            view.dispose();
            hub.commit();
        });
        expect(hub.getSnapshot()).toHaveLength(0);
        nativeHost.replaceChildren();
    };

    try {
        useGuestsStore.setState({ status: 'ready', guests: [guest], runtimeKey: 'test-parity' });
        useDirectoryStore.setState({ currentDirectory: '/repo' });
        useSkillsStore.setState({
            skills: [{ id: 'known-id', name: 'Known', path: '/other/skills/known/SKILL.md', scope: 'project', source: 'agents' }],
            skillsByDirectory: { '/repo': [
                { id: 'known-id', name: 'Known', path: '/repo/skills/known/SKILL.md', scope: 'project', source: 'agents' },
                { id: 'Known', name: 'Legacy', path: '/repo/skill/legacy.md', scope: 'project', source: 'agents' },
            ] },
        });
        const explore = (color: string): Agent => ({
            id: 'explore', name: 'explore', displayName: 'Explore', mode: 'subagent', hidden: false, color,
            request: { settings: {}, headers: {}, body: {} }, permissions: [],
        });
        const scoped = (color: string) => ({ '/repo': {
            providers: [], agents: [explore(color), { ...explore('#fab285'), id: 'auditor', name: 'auditor', hidden: true }], currentProviderId: '', currentModelId: '',
            currentAgentName: undefined, selectedProviderId: '', agentModelSelections: {}, defaultProviders: {},
        } });
        useConfigStore.setState({ activeDirectoryKey: '/other', agents: [explore('#fab285')], directoryScoped: scoped('#b285fa') });
        const agentCall = toolPart('subagent', { agent: 'explore' });
        const deploy = { tool: 'deploy.check', status: 'completed', input: { env: 'staging' } };
        const script = (metadata: Metadata) => toolPart('execute', { code: 'deploy.check()' }, 'completed', metadata);
        const titleColor = (row: HTMLElement) => row.querySelector<HTMLElement>('.typography-meta[title]')?.style.color;
        const colors = [];
        for (const part of [agentCall, toolPart('subagent', { agent: 'auditor' }), script({ toolCalls: [deploy] }), script({ toolCalls: [deploy], error: true }), script({ toolCalls: [deploy, deploy] })]) {
            const context = await render(<ToolPart part={part} isExpanded={false} onToggle={() => {}} isMobile={false} />);
            const view = createExpandableToolRow({ part }, context);
            try {
                await attach(view.element);
                expect(titleColor(view.element)).toBe(titleColor(reactHost));
                colors.push(titleColor(view.element));
            } finally {
                await unmount(view);
            }
        }
        expect(colors).toEqual(['#b285fa', '#fab285', theme.colors.status.info, 'var(--tools-description)', 'var(--tools-description)']);
        const defaultContext = themeContext;
        const whiteChat: Theme = {
            ...theme,
            parts: { chat: { background: '#ffffff' } },
            states: { activity: { busy: { parts: { chat: { background: '#101010' } } }, waiting: { parts: { chat: { background: 'oklch(1 0 0)' } } } } },
        };
        themeContext = { ...themeContext, currentTheme: whiteChat };
        await act(async () => useConfigStore.setState({ directoryScoped: scoped('#fafafa') }));
        const staticCall = { toolName: 'glob', activities: [activity(toolPart('glob', { pattern: '**/*.ts' }))], animateTailText: false };
        const failedCall = toolPart('subagent', { agent: 'explore' }, 'error');
        const rows = [
            { react: <ToolPart part={agentCall} isExpanded={false} onToggle={() => {}} isMobile={false} />, native: (context: NativeContext) => createExpandableToolRow({ part: agentCall }, context), seed: '#fafafa' },
            { react: <ToolPart part={toolPart('subagent', { agent: 'build' })} isExpanded={false} onToggle={() => {}} isMobile={false} />, native: (context: NativeContext) => createExpandableToolRow({ part: toolPart('subagent', { agent: 'build' }) }, context), seed: theme.colors.status.success },
            { react: <StaticToolRow {...staticCall} />, native: (context: NativeContext) => createStaticToolRow(staticCall, context), seed: theme.colors.status.warning },
            { react: <ToolPart part={failedCall} isExpanded={false} onToggle={() => {}} isMobile={false} />, native: (context: NativeContext) => createExpandableToolRow({ part: failedCall }, context), seed: null },
        ];
        for (const { react, native, seed } of rows) {
            const context = await render(react);
            const readColors = async (activityState: string | null) => {
                await act(async () => {
                    if (activityState) document.documentElement.setAttribute('data-oc-activity', activityState);
                    else document.documentElement.removeAttribute('data-oc-activity');
                    await happyWindow.happyDOM.waitUntilComplete();
                });
                const view = native(collected ?? context);
                try {
                    await attach(view.element);
                    expect(titleColor(view.element)).toBe(titleColor(reactHost));
                    return titleColor(view.element) ?? '';
                } finally {
                    await unmount(view);
                }
            };
            const onWhite = await readColors(null);
            if (seed === null) {
                expect(onWhite).toBe('var(--status-error)');
                expect(await readColors('busy')).toBe('var(--status-error)');
                continue;
            }
            expect(contrastRatio(seed, '#ffffff')).toBeLessThan(4.5);
            expect(contrastRatio(onWhite, '#ffffff')).toBeGreaterThanOrEqual(4.5);
            expect(await readColors('busy')).toBe(seed);
            expect(await readColors('waiting')).toBe('var(--tools-description)');
            expect(await readColors(null)).toBe(onWhite);
        }
        themeContext = defaultContext;
        await act(async () => useConfigStore.setState({ directoryScoped: scoped('#85fabc') }));
        const patch: { files: Metadata[] } = { files: [{ file: 'src/a.ts', additions: 7, deletions: 3 }, { file: 'src/b.ts', additions: 0, deletions: 2, status: 'deleted' }] };
        const editDiff = ['--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1,2101 +1,2101 @@', '-old', '+new', ...Array<string>(2100).fill(' context')].join('\n');
        const outputDiff = '--- a/src/a.ts\r\n+++ b/src/a.ts\r\n@@ -6,3 +6,4 @@\r\n context\r\n-old\r\n+new\r\n+another  \r\n \r\n';
        const outputEdit = toolPart('runtime.edit:2', { path: '/repo/src/a.ts', edits: [] }, 'completed', { diff: ' ', files: [{ file: '/repo/src/a.ts' }] }, outputDiff);
        const truncated = toolPart('provider.edit', { path: 'src/a.ts' }, 'completed', {}, outputDiff.replace('+another', ''));
        const oversized = toolPart('provider.edit', { path: 'src/a.ts' }, 'completed', {}, editDiff);
        const structured = toolPart('edit', { path: 'src/a.ts' }, 'completed', { diff: outputDiff }, '--- ignored\n+++ ignored\n@@ -1 +1 @@\n-a\n+b');
        const nonzero = { ...toolPart('provider.shell', { command: 'test' }, 'completed', {}, 'no match'), native: { exit: 7 } };
        const zero = { ...toolPart('runtime.shell:2', { command: 'pwd' }, 'completed', {}, '/repo'), native: { exit: 0 } };
        const failedShell = { ...toolPart('shell', { command: 'test' }, 'error'), native: { exit: 7 } };
        const newFile = toolPart('runtime.edit:2', { path: 'src/new.ts' }, 'completed', {}, 'diff --git a/src/new.ts b/src/new.ts\nnew file mode 100644\nindex 0000000..123abcd\n--- /dev/null\n+++ b/src/new.ts\n@@ -0,0 +1,2 @@\n+one\n+two\n\n');
        const twoFiles = toolPart('provider.edit', { path: 'src/a.ts' }, 'completed', {}, `${outputDiff}--- a/src/b.ts\n+++ b/src/b.ts\n@@ -1 +1 @@\n-a\n+b\n`);
        const countsOnly = toolPart('edit', { path: 'src/a.ts' }, 'completed', { files: [{ file: 'src/a.ts', additions: 2, deletions: 1 }] }, outputDiff);
        const names = new Map([
            ['runtime.list_dir:2', ['tools', 'List dir']], ['antigravity.view_file', ['tools', 'View file']],
            ['github.search', ['git-branch', 'Search']], ['notion.search', ['tools', 'Search']], ['notion.create', ['tools', 'Create']],
            ['linear.search', ['linear', 'Search']], ['provider.grep:1', ['menu-search', 'Search Files']],
            ['runtime.openchamber_web:2', ['global', 'OpenChamber Web']], ['runtime.generate_video', ['file-video', 'Generate video']],
            ['opencode.session.rename', ['opencode', 'OpenCode']],
        ]);
        const scriptIcons = new Map([
            ['github.list_issues', 'git-branch'], ['github.search', 'git-branch'], ['notion.search', 'tools'], ['notion.read', 'tools'],
            ['linear.search', 'tools'], ['cloudflare.execute', 'tools'], ['read', 'file-text'],
        ]);
        const calls = [...scriptIcons.keys()].map((tool) => ({ tool, status: 'completed', input: { query: 'x' } }));
        const scripts = calls.map((call) => toolPart('execute', { code: 'run()' }, 'completed', { toolCalls: [call] }));
        const callList = toolPart('runtime.execute:2', { code: 'run()' }, 'completed', { toolCalls: calls });
        const rejected = toolPart('provider.read', { path: '/repo/private' }, 'error', {}, 'Permission rejected by the user');
        const shelledError = toolPart('read:1', { path: '/repo/private' }, 'error', { openchamberContentShell: { chars: 8 } }, 'Permission rejected by the user');
        const missing = toolPart('runtime.skill:2', { id: 'missing' }, 'error', {}, 'Skill not found: missing');
        const expandable = [
            ...[...names.keys()].map((name) => toolPart(name, { path: 'src', title: 'Integration tests' })), ...scripts, callList, failedShell, newFile, twoFiles, countsOnly,
            rejected, shelledError, missing, nonzero, zero, outputEdit, truncated, oversized, structured,
            toolPart('runtime.write:2', { path: 'src/a.ts', content: 'a\nb\n' }),
            toolPart('runtime.todowrite:2', { todos: [{ content: 'Write tests', status: 'in_progress' }] }),
            toolPart('provider.shell', { command: 'test' }, 'completed', {}, 'exit 7'),
            toolPart('opencode.session.rename', { title: 'Integration tests' }),
            toolPart('edit', { path: 'src/a.ts' }, 'pending'),
            toolPart('edit', { path: 'src/a.ts' }, 'running'),
            toolPart('edit', { path: 'src/a.ts' }, 'error'),
            toolPart('edit', { path: 'src/a.ts' }, 'completed', { files: [patch.files[0]] }),
            toolPart('edit', { path: 'src/a.ts' }, 'completed', { diff: editDiff }),
            toolPart('write', { path: 'src/a.ts', content: 'one\ntwo' }),
            toolPart('patch', { patch: '*** Begin Patch\n*** Update File: src/a.ts\n*** End Patch' }, 'running'),
            toolPart('apply_patch', {}, 'completed', patch),
            toolPart('bash', { command: 'pwd', description: 'Working directory' }, 'running'),
            toolPart('shell', { command: 'pwd' }, 'pending'),
            toolPart('shell', { command: 'pwd' }, 'completed', {}, '/repo'),
            toolPart('shell', { command: 'pwd' }, 'running', { shellID: 'sh_foreground_parity', output: 'live output' }),
            toolPart('shell', { command: 'pwd' }, 'completed', { status: 'running', shellID: 'sh_parity' }, 'Background'),
            toolPart('shell', { command: 'pwd' }, 'error', { interrupted: true }),
            toolPart('shell', { command: 'bun test packages/web', description: 'Run the web package tests' }, 'completed', {}, 'ok'),
            toolPart('shell', { command: 'bun run dev', description: 'Start the dev server' }, 'completed', { status: 'running', shellID: 'sh_described_parity' }, 'Background'),
            toolPart('shell', { command: 'exit 1', description: 'Fail on purpose' }, 'error'),
            toolPart('subagent', { agent: 'explore', description: 'Find references', prompt: 'Find usage examples.' }, 'completed', { sessionID: 'ses_child_parity' }, 'Found two references.'),
            toolPart('subagent', { sessionID: 'ses_child_parity', agent: 'explore', description: 'Check changes', prompt: 'Check again.' }, 'completed', { sessionID: 'ses_child_parity', status: 'running' }, 'Launch notice'),
            toolPart('task', { subagent_type: 'explore', description: 'Find references' }),
            toolPart('todowrite', { todos: [{ content: 'Write tests', status: 'in_progress' }] }),
            toolPart('question', { questions: [{ header: 'Theme', question: 'Which theme?' }] }),
            toolPart('mcp_tasks_list', { description: 'MCP tasks' }, 'completed', {}, 'No tasks'),
            toolPart('parity_catalog_list', { project: 'Demo', query: catalogQuery }, 'completed', {}, '{"total":3}'),
        ];
        const staticParts = [
            toolPart('read', { path: '/repo/src/a.ts', offset: 4 }),
            toolPart('read', { path: '/repo/diagram.png' }),
            toolPart('antigravity.read', { path: '/repo/diagram.png' }),
            toolPart('runtime.read:2', { path: '/repo/diagram.png' }),
            toolPart('glob', { pattern: '**/*.ts' }, 'running'),
            toolPart('grep', { pattern: 'function' }),
            toolPart('list', { path: 'src' }),
            toolPart('webfetch', { url: 'https://github.com/example/guide' }),
            toolPart('skill', { id: 'review' }, 'completed', { name: 'review', directory: '/repo/.agents/skills/review' }),
        ];
        let now = startedAt + 10_000;
        const clock = spyOn(Date, 'now').mockImplementation(() => now);
        try {
            for (const isMobile of [false, true]) {
                if (isMobile) {
                    happyWindow.happyDOM.setViewport({ width: 390, height: 844 });
                    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
                    await act(async () => happyWindow.dispatchEvent(new happyWindow.Event('resize')));
                    await drainFrames();
                }
                await act(async () => useUIStore.setState({ isMobile }));
                for (const showToolFileIcons of [true, false]) {
                    await act(async () => useUIStore.setState({ showToolFileIcons }));
                    const checkStatic = async (part: ToolPartData, icon: string, label: string, detail: string, file?: string, line?: number) => {
                        const input = { toolName: part.tool, activities: [activity(part)], animateTailText: false };
                        const context = await render(<StaticToolRow key={part.id} {...input} />, editorRuntime);
                        const view = createStaticToolRow(input, context);
                        try {
                            await attach(view.element);
                            expectParity(view.element, part.tool);
                            for (const row of [reactHost, view.element]) {
                                if (icon === customIcon) expect(row.querySelector<HTMLElement>('.bg-current')?.style.maskImage).toContain(customIcon);
                                else expect(row.querySelector('use')?.getAttribute('href')).toBe(`#oc-${icon}`);
                                expect(row.textContent).toContain(label);
                                expect(row.textContent).toContain(detail);
                                if (part.tool === 'catalog.read' && detail === 'src/a.ts') expect(titleColor(row)).toBe(theme.colors.status.info);
                                const buttons = row.querySelectorAll('button');
                                expect(buttons.length).toBe(file ? 1 : 0);
                                if (!file) continue;
                                if (line && icon === 'file-text') {
                                    expect(buttons[0].title).toBe(`${detail}:${line}`);
                                    expect(buttons[0].querySelector('use')?.getAttribute('href')).toBe(
                                        showToolFileIcons ? getFileTypeIconHref(file, { themeVariant: 'dark' }) : undefined,
                                    );
                                }
                                editorCalls.length = 0;
                                await act(async () => buttons[0].click());
                                expect(editorCalls).toEqual([{ file, line }]);
                            }
                        } finally {
                            await unmount(view);
                        }
                    };
                    for (const name of ['read', 'antigravity.read', 'runtime.read:2']) {
                        for (const status of ['running', 'completed'] as const) {
                            await checkStatic(toolPart(name, { path: '/repo/src/a.ts', offset: 8 }, status), 'file-text', 'Read File', 'src/a.ts', '/repo/src/a.ts', 8);
                        }
                    }
                    await checkStatic(toolPart('catalog.read', { path: 'src/a.ts' }), customIcon, 'Inspect', 'src/a.ts', '/repo/src/a.ts');
                    for (const name of ['skill', 'antigravity.skill', 'runtime.skill:2']) {
                        const path = '/repo/skills/design/SKILL.md';
                        await checkStatic(toolPart(name, { id: 'design', name: 'Design', path }), 'book', 'Load Skill', 'Design', path);
                        await checkStatic(toolPart(name, { id: 'design', file_path: '/repo/skills/design' }), 'book', 'Load Skill', 'design', path);
                        await checkStatic(toolPart(name, { id: 'design', path: 'skill://design' }), 'book', 'Load Skill', 'design');
                        await checkStatic(toolPart(name, { id: 'unknown' }), 'book', 'Load Skill', 'unknown');
                        await checkStatic(toolPart(name, { id: 'known-id', path }), 'book', 'Load Skill', 'Known', '/repo/skills/known/SKILL.md');
                        await checkStatic(toolPart(name, { name: 'Known' }), 'book', 'Load Skill', 'Known', '/repo/skills/known/SKILL.md');
                        await checkStatic(toolPart(name, { id: 'Known' }), 'book', 'Load Skill', 'Legacy', '/repo/skill/legacy.md');
                        await checkStatic(toolPart(name, { id: 'unknown' }, 'completed', { name: 'Built-in', directory: '<built-in>' }), 'book', 'Load Skill', 'Built-in');
                        await checkStatic(toolPart(name, { id: 'review' }, 'running'), 'book', 'Load Skill', 'review');
                        await checkStatic(toolPart(name, { id: 'review', path }, 'completed', { directory: '/repo/skills/review' }), 'book', 'Load Skill', 'review', '/repo/skills/review/SKILL.md');
                    }
                    for (const path of ['/repo/.agents/skills/review/SKILL.md', 'C:\\repo\\skills\\review\\SKILL.md']) {
                        for (const name of ['read', 'antigravity.read', 'runtime.read:2']) {
                            await checkStatic(toolPart(name, { path, offset: 5 }), 'book', 'Read Skill', 'review', path.replaceAll('\\', '/'), 5);
                        }
                        await checkStatic(toolPart('catalog.read', { path }), customIcon, 'Inspect', 'review', path.replaceAll('\\', '/'));
                    }
                    await checkStatic(toolPart('read', { path: '/repo/docs/SKILL.md' }), 'file-text', 'Read File', 'docs/SKILL.md', '/repo/docs/SKILL.md');
                    for (const part of expandable) {
                        for (const isExpanded of [false, true]) {
                            const input = { part, animateTailText: part.state.status === 'running', failureReason: part.tool === 'shell' ? 'Exited' : undefined };
                            const context = await render(<ToolPart key={`${part.id}:${isExpanded}`} {...input} isExpanded={isExpanded} onToggle={() => {}} isMobile={isMobile} />, part === outputEdit ? editorRuntime : null);
                            expect(context.device.isMobile).toBe(isMobile);
                            if (isExpanded) writeExpandedToolsCache(part.messageID, new Set([part.id]));
                            const view = createExpandableToolRow(input, context);
                            try {
                                await attach(view.element);
                                const label = `${part.tool}/${part.state.status} (${part.id}), mobile=${isMobile}, expanded=${isExpanded}, fileIcons=${showToolFileIcons}`;
                                // Script rows fold with a different wrapper in each renderer, so only their headers are compared.
                                if (part === callList || scripts.includes(part)) {
                                    expect(normalized(view.element.firstElementChild)).toBe(normalized(reactHost.firstElementChild?.firstElementChild ?? null));
                                } else expectParity(view.element, label);
                                for (const row of [reactHost, view.element]) {
                                    if (part === rejected || part === missing || part === shelledError) {
                                        expect(titleColor(row)).toBe('var(--status-error)');
                                        if (isExpanded) expect(row.textContent).toContain(part === missing ? 'Skill not found: missing' : 'Permission rejected by the user');
                                    }
                                    if (part.tool === 'provider.shell') {
                                        expect(row.querySelector('use')?.getAttribute('href')).toBe('#oc-terminal-box');
                                        expect(row.textContent?.includes('Exit code 7')).toBe(part === nonzero);
                                    }
                                    if (part === zero) expect(row.textContent).not.toContain('Exit code');
                                    if (part === failedShell) {
                                        expect(row.textContent?.includes('Exited')).toBe(!isExpanded);
                                        expect(row.textContent?.includes('Exit code 7')).toBe(isExpanded);
                                    }
                                    const named = names.get(part.tool);
                                    if (named) {
                                        expect(row.querySelector('use')?.getAttribute('href')).toBe(`#oc-${named[0]}`);
                                        expect(row.querySelector('.typography-meta[title], .typography-meta')?.textContent).toBe(named[1]);
                                    }
                                    const script = scripts.indexOf(part);
                                    if (script >= 0) expect(row.querySelector('use')?.getAttribute('href')).toBe(`#oc-${scriptIcons.get(calls[script].tool)}`);
                                    if (part === callList) {
                                        expect(row.querySelector('use')?.getAttribute('href')).toBe('#oc-braces');
                                        if (isExpanded) {
                                            const icons = [...row.querySelectorAll('button[aria-expanded]')].map((call) => call.querySelector('use')?.getAttribute('href'));
                                            expect(icons).toEqual([...scriptIcons.values()].map((icon) => `#oc-${icon}`));
                                        }
                                    }
                                    if (part === newFile) {
                                        expect(row.textContent).toContain('+2');
                                        if (isExpanded) expect(row.querySelector(`[aria-label="${context.i18n.t('chat.toolPart.openFileDiff')}"]`)).not.toBeNull();
                                    }
                                    if (isExpanded && [truncated, twoFiles, countsOnly, oversized].includes(part)) {
                                        expect(row.querySelectorAll('code').length).toBe(part === oversized ? 0 : 1);
                                    }
                                    if (part === truncated || part === oversized) {
                                        expect(row.textContent).not.toContain('−1');
                                        expect(row.querySelector(`[aria-label="${context.i18n.t('chat.toolPart.openFileDiff')}"]`)).toBeNull();
                                        if (isExpanded) {
                                            expect(row.textContent).toContain('--- a/src/a.ts');
                                            if (part === oversized) expect(row.textContent).toContain('…');
                                        }
                                    }
                                    if (part === structured) {
                                        expect(row.textContent).toContain('+2 −1');
                                        expect(row.textContent).not.toContain('ignored');
                                    }
                                    if (part.tool === 'opencode.session.rename') {
                                        expect(row.querySelector('use')?.getAttribute('href')).toBe('#oc-opencode');
                                        expect(row.textContent).toContain('Integration tests');
                                    }
                                    if (part.tool === 'runtime.write:2') expect(row.textContent).toContain('+2');
                                    if (part.tool === 'runtime.todowrite:2' && isExpanded) expect(row.textContent).toContain('Write tests');
                                    if (part === outputEdit) {
                                        expect(row.textContent).toContain('+2 −1');
                                        const open = (label: string) => row.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
                                        editorCalls.length = diffCalls.length = 0;
                                        await act(async () => {
                                            if (isExpanded) {
                                                open(context.i18n.t('chat.toolPart.openFileAtFirstChange'))?.click();
                                                open(context.i18n.t('chat.toolPart.openFileDiff'))?.click();
                                            } else {
                                                open(context.i18n.t('chat.toolPart.openFile'))?.click();
                                            }
                                        });
                                        expect(editorCalls).toEqual(isExpanded ? [{ file: '/repo/src/a.ts', line: 7 }] : []);
                                        expect(diffCalls).toEqual([{ file: '/repo/src/a.ts', line: 7, patch: outputDiff }]);
                                    }
                                }
                                if (part.tool === 'parity_catalog_list') {
                                    expect(view.element.querySelector<HTMLElement>('[title="Catalog for Demo"]')?.style.color).toBe(theme.colors.status.info);
                                }
                                if (part.tool === 'shell' && part.state.input.command === 'exit 1') {
                                    expect(view.element.querySelector<HTMLElement>('.typography-meta[title]')?.style.color).toBe('var(--status-error)');
                                }
                                if (part.tool === 'subagent' && part.state.input.sessionID) {
                                    expect(view.element.querySelector<HTMLElement>('.typography-meta[title]')?.style.color).toBe('#85fabc');
                                    expect(view.element.textContent).toContain('Agent Task');
                                    expect(view.element.textContent).not.toContain('Launch notice');
                                    expect(view.element.textContent).not.toContain('No output produced');
                                    if (isExpanded) expect(view.element.textContent).toContain('Check again.');
                                }
                                if (part.tool === 'parity_catalog_list' && isExpanded) {
                                    expect(view.element.querySelector('.tool-input-surface code')?.textContent).toBe(catalogQuery);
                                    expect(view.element.querySelector('.tool-input-text')).toBeNull();
                                }
                                if (part.state.status === 'completed' && part.state.metadata?.diff === editDiff && isExpanded) {
                                    const labels = [context.i18n.t('chat.toolPart.openFileAtFirstChange'), context.i18n.t('chat.toolPart.openFileDiff')];
                                    expect(tooltipLabels(view.element).filter((value) => labels.some((label) => label === value))).toEqual(labels);
                                }
                                if (part.tool === 'mcp_tasks_list' && !isExpanded) expect(hub.getSnapshot()).toHaveLength(0);
                                if (part.tool === 'subagent' && !isExpanded) {
                                    expect(tooltipLabels(view.element)).toEqual([context.i18n.t('chat.toolPart.openSubtask', { type: 'Explore' })]);
                                    expect(hub.getSnapshot()).toHaveLength(1);
                                    subtaskCalls.length = 0;
                                    await act(async () => {
                                        reactHost.querySelector<HTMLButtonElement>('button')?.click();
                                        view.element.querySelector<HTMLButtonElement>('button[data-row-tooltip]')?.click();
                                    });
                                    expect(subtaskCalls).toEqual([['ses_child_parity', '/repo'], ['ses_child_parity', '/repo']]);
                                }
                            } finally {
                                await unmount(view);
                                if (isExpanded) writeExpandedToolsCache(part.messageID, new Set());
                            }
                        }
                    }
                    for (const part of staticParts) {
                        const input = { toolName: part.tool, activities: [activity(part), activity(part)], animateTailText: part.state.status === 'running' };
                        const context = await render(<StaticToolRow key={part.id} {...input} />);
                        const view = createStaticToolRow(input, context);
                        try {
                            await attach(view.element);
                            expectParity(view.element, `${part.tool}, mobile=${isMobile}, fileIcons=${showToolFileIcons}`);
                            if (part.state.input.path === '/repo/diagram.png') {
                                expect(tooltipLabels(view.element)).toEqual(isMobile ? [] : [context.i18n.t('contextTooltips.chat.openImage')]);
                                for (const row of [reactHost, view.element]) {
                                    expect(row.querySelectorAll('button').length).toBe(isMobile ? 1 : 2);
                                    if (isMobile) continue;
                                    const open = spyOn(useUIStore.getState(), 'openContextFile').mockImplementation(() => {});
                                    try {
                                        row.querySelector('button')?.click();
                                        expect(open.mock.calls).toEqual([['/repo', '/repo/diagram.png', { expanded: true }]]);
                                    } finally {
                                        open.mockRestore();
                                    }
                                }
                                expect(hub.getSnapshot()).toHaveLength(0);
                            }
                            if (part.tool === 'webfetch') {
                                expect(view.element.querySelector('a use')?.getAttribute('href')).toBe('#oc-github-fill');
                                view.update(input, context);
                                expect(normalized(view.element)).toBe(normalized(reactHost.firstElementChild));
                                expect(hub.getSnapshot()).toHaveLength(0);
                            }
                        } finally {
                            await unmount(view);
                        }
                    }
                }
            }

            const shellID = 'sh_live_parity';
            const shell = toolPart('shell', { command: 'pwd' }, 'completed', { status: 'running', shellID }, 'Background');
            const shellInput = { part: shell, animateTailText: false };
            let nextTimer = 0;
            const timers = new Map<number, () => void>();
            const browserWindow: Window = window;
            const intervals = spyOn(browserWindow, 'setInterval').mockImplementation((handler, interval) => {
                if (typeof handler !== 'function' || interval !== 1000) throw new Error('Unexpected interval');
                timers.set(++nextTimer, () => handler());
                return nextTimer;
            });
            const clearInterval = spyOn(browserWindow, 'clearInterval').mockImplementation((timer) => {
                timers.delete(Number(timer));
            });
            try {
                useBackgroundShellsStore.setState({ byId: new Map([[shellID, {
                    id: shellID, sessionID: shell.sessionID, directory: '/repo', command: 'pwd', file: '', startedAt, background: true,
                }]]) });
                const context = await render(<ToolPart {...shellInput} isExpanded={false} onToggle={() => {}} isMobile />);
                const view = createExpandableToolRow(shellInput, context);
                try {
                    await attach(view.element);
                    expectParity(view.element, 'running background shell');
                    const duration = view.element.querySelector('.tabular-nums')?.firstChild;
                    expect(duration?.textContent).toBe('10s');
                    expect(view.element.querySelector('button')?.getAttribute('aria-label')).toBe(context.i18n.t('chat.toolPart.background.stop'));
                    expect(tooltipLabels(view.element)).toEqual([context.i18n.t('chat.toolPart.background.stop')]);
                    expect(hub.getSnapshot()).toHaveLength(1);
                    now += 3_000;
                    await act(async () => { for (const tick of timers.values()) tick(); });
                    expect(duration?.textContent).toBe('13s');
                    expectParity(view.element, 'running background shell after a clock tick');
                } finally {
                    await unmount(view);
                    await render(null);
                }
                expect(timers.size).toBe(0);
            } finally {
                intervals.mockRestore();
                clearInterval.mockRestore();
            }
        } finally {
            clock.mockRestore();
        }

        for (const mobile of [false, true]) {
            const part = toolPart('runtime.read:2', { path: 'src/nested.ts', offset: 13 });
            const input = { toolName: part.tool, activities: [activity(part)], animateTailText: false };
            const context = await render(<StaticToolRow {...input} />, null, mobile);
            const view = createStaticToolRow(input, context);
            const open = spyOn(useUIStore.getState(), 'openContextFileAtLine').mockImplementation(() => {});
            try {
                await attach(view.element);
                for (const row of [reactHost, view.element]) row.querySelector('button')?.click();
                expect(open.mock.calls).toEqual(Array(2).fill(['/repo', '/repo/src/nested.ts', 13, 1]));
                expect(mobileFiles).toBe(mobile ? 2 : 0);
            } finally {
                open.mockRestore();
                await unmount(view);
            }
        }
        editorCalls.length = 0;
        const shell = toolPart('provider.shell', { command: 'pwd' });
        const shellProps = { isExpanded: false, onToggle: () => {}, isMobile: false, animateTailText: false };
        await render(<ToolPart {...shellProps} part={shell} />);
        expect(reactHost.textContent).not.toContain('Exit code');
        await render(<ToolPart {...shellProps} part={{ ...shell, native: { exit: 7 } }} />);
        expect(reactHost.textContent).toContain('Exit code 7');
        const editorPatch = toolPart('patch', {}, 'completed', patch);
        const editorPatchInput = { part: editorPatch, animateTailText: false };
        const editorContext = await render(<ToolPart {...editorPatchInput} isExpanded={false} onToggle={() => {}} isMobile />, editorRuntime);
        const editorView = createExpandableToolRow(editorPatchInput, editorContext);
        await attach(editorView.element);
        expect(normalized(editorView.element)).toBe(normalized(reactHost.firstElementChild));
        expect(tooltipLabels(editorView.element)).toEqual([`${editorContext.i18n.t('chat.toolPart.openFileDiff')}: src/a.ts`]);
        expect(hub.getSnapshot()).toHaveLength(0);
        editorView.element.querySelector<HTMLElement>('button')?.click();
        expect(editorCalls).toEqual([{ file: '/repo/src/a.ts', line: undefined }]);
        expect(editorView.element.lastElementChild?.getAttribute('aria-hidden')).toBe('true');
        await unmount(editorView);

        const editing = toolPart('edit', { path: 'src/a.ts' });
        const input = { part: editing, animateTailText: false };
        const context = await render(null);
        const view = createExpandableToolRow(input, context);
        await attach(view.element);
        expect(tooltipLabels(view.element)).toEqual([context.i18n.t('chat.toolPart.openFile')]);
        expect(hub.getSnapshot()).toHaveLength(0);
        const mutations: MutationRecord[] = [];
        const observer = new MutationObserver((records) => mutations.push(...records));
        observer.observe(view.element, { subtree: true, childList: true, attributes: true, characterData: true });
        const status = { ...editing, state: { ...editing.state, status: 'error' as const, input: editing.state.input, error: 'Oops', time: { start: 1, end: 2 } } };
        view.update({ ...input, part: status }, context);
        await happyWindow.happyDOM.waitUntilComplete();
        mutations.push(...observer.takeRecords());
        observer.disconnect();
        expect(mutations.map(({ type, attributeName, target }) => [type, attributeName, target instanceof Element ? target.tagName : target.nodeName])).toEqual([
            ['attributes', 'style', 'DIV'],
            ['attributes', 'style', 'SPAN'],
        ]);

        const header = view.element.querySelector<HTMLElement>('[role="button"]')!;
        const body = view.element.lastElementChild!;
        const chronology: (string | null)[] = [];
        const unsubscribe = onRowExpand(nativeHost, () => chronology.push(body.getAttribute('aria-hidden')));
        await act(async () => header.click());
        expect(chronology).toEqual(['true']);
        expect(body.getAttribute('aria-hidden')).toBe('false');
        expect(body.childElementCount).toBe(0);
        await drainFrames();
        expect(body.firstElementChild?.className).toBe('relative ms-2 ps-3 pt-1 pb-2');
        expect(hub.getSnapshot().filter((island) => island.node === body)).toHaveLength(1);
        await act(async () => header.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })));
        expect(body.getAttribute('aria-hidden')).toBe('true');
        expect(body.childElementCount).toBe(0);
        expect(chronology).toEqual(['true']);
        await act(async () => header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
        expect(chronology).toEqual(['true', 'true']);
        await unmount(view);
        const rebuilt = createExpandableToolRow({ ...input, part: status }, context);
        await attach(rebuilt.element);
        expect(rebuilt.element.lastElementChild?.getAttribute('aria-hidden')).toBe('false');
        expect(rebuilt.element.lastElementChild?.childElementCount).toBe(1);
        await drainFrames();
        await unmount(rebuilt);
        unsubscribe();

        const firstRead = activity(staticParts[0]);
        const secondRead = activity(toolPart('read', { path: '/repo/src/b.ts', offset: 9 }));
        const initialReads = { toolName: 'read', activities: [firstRead, secondRead], animateTailText: false };
        const readContext = await render(<StaticToolRow {...initialReads} />, editorRuntime);
        const readView = createStaticToolRow(initialReads, readContext);
        try {
            await attach(readView.element);
            const nativeLink = readView.element.querySelector<HTMLElement>('button[title="src/b.ts:9"]')!;
            const reactLink = reactHost.querySelector<HTMLElement>('button[title="src/b.ts:9"]')!;
            nativeLink.focus();
            const remainingReads = { ...initialReads, activities: [secondRead] };
            const nextContext = await render(<StaticToolRow {...remainingReads} />, editorRuntime);
            readView.update(remainingReads, nextContext);
            expect(normalized(readView.element)).toBe(normalized(reactHost.firstElementChild));
            expect(reactLink === reactHost.querySelector('button')).toBe(true);
            expect(nativeLink === readView.element.querySelector('button')).toBe(true);
            expect(nativeLink === document.activeElement).toBe(true);
            nativeLink.click();
            expect(editorCalls.at(-1)).toEqual({ file: '/repo/src/b.ts', line: 9 });
            expect(hub.getSnapshot()).toHaveLength(0);
        } finally {
            await unmount(readView);
        }
    } finally {
        await act(async () => root.unmount());
        useGuestsStore.setState(oldGuests);
        useConfigStore.setState(oldConfig);
        useSkillsStore.setState({ skills: oldSkills, skillsByDirectory });
        useUIStore.setState({ showToolFileIcons: oldFileIcons, isMobile: oldMobile });
        useBackgroundShellsStore.setState(oldShells);
        useDirectoryStore.setState({ currentDirectory: oldDirectory });
        await happyWindow.happyDOM.abort();
        for (const [key, descriptor] of restore) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else Reflect.deleteProperty(globalThis, key);
        }
    }
}, 30_000);
