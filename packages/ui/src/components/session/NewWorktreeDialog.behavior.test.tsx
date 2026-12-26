import React, { act } from 'react';
import { describe, expect, jest, mock, test } from 'bun:test';
import { Window } from 'happy-dom';

// React detects input-event support when its DOM renderer is first imported.
// Give that probe a document, then restore the caller's globals immediately.
const rendererWindow = new Window();
const rendererGlobals = ['window', 'document'] as const;
const previousRendererGlobals = rendererGlobals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
Object.defineProperty(globalThis, 'window', { value: rendererWindow, configurable: true, writable: true });
Object.defineProperty(globalThis, 'document', { value: rendererWindow.document, configurable: true, writable: true });
const { createRoot } = await import('react-dom/client');
for (const [name, descriptor] of previousRendererGlobals) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else Reflect.deleteProperty(globalThis, name);
}
rendererWindow.close();

type ReferencePickerSelectionForTest = import('@/components/references/referencePickerItems').ReferencePickerSelection;
type ReferenceConfirm = (selections: import('@/components/references/referencePickerItems').ReferencePickerSelection[]) => Promise<unknown>;

const project = { id: 'project-a', path: '/workspace/project-a' };
let confirmReference: ReferenceConfirm | null = null;

const projectStoreState = { getActiveProject: () => project };
const githubAuthState = { status: { connected: true }, hasChecked: true };
const uiState = { isMobile: false };
const gitState = { fetchBranches: async () => undefined };
let worktreeCreations = 0;
let lastSetupCommands: string[] | undefined;
let lastCreateNames: { branchName?: string; worktreeName?: string } | undefined;
let validatedNames: Array<{ branchName?: string; worktreeName?: string }> = [];
let referenceProvider = 'github';
let readContext: import('@/lib/api/types').SourceControlReadContext | null = null;
let createdPath: string | null = null;
let checkNames: () => Promise<import('@/lib/api/types').GitWorktreeValidationResult> = async () => ({ ok: true, errors: [] });
let readIssue: () => Promise<import('@/lib/api/types').Issue | null> = async () => null;

const selectProjectState = <T,>(selector: (state: typeof projectStoreState) => T): T => selector(projectStoreState);
const selectSourceControlAuthEntry = () => githubAuthState;
const selectUIState = <T,>(selector: (state: typeof uiState) => T): T => selector(uiState);
const selectGitState = <T,>(selector: (state: typeof gitState) => T): T => selector(gitState);

const passthrough = ({ children }: React.PropsWithChildren) => <div>{children}</div>;

const actualDialog = await import('@/components/ui/dialog');
const actualDropdownMenu = await import('@/components/ui/dropdown-menu');
const actualCommand = await import('@/components/ui/command');
const actualSessionUIStore = await import('@/sync/session-ui-store');
const actualSessionActions = await import('@/sync/session-actions');
const actualWorktreeManager = await import('@/lib/worktrees/worktreeManager');
const actualBranchNameGenerator = await import('@/lib/git/branchNameGenerator');

mock.module('@/components/ui/dialog', () => ({
  ...actualDialog,
  Dialog: ({ children, open }: React.PropsWithChildren<{ open: boolean }>) => open ? <>{children}</> : null,
  DialogContent: passthrough,
  DialogHeader: passthrough,
  DialogTitle: passthrough,
  DialogDescription: passthrough,
  DialogFooter: passthrough,
  DialogTrigger: passthrough,
}));

mock.module('@/components/ui/input', () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

mock.module('@/components/ui/button', () => ({
  ButtonFeedback: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));

mock.module('@/components/ui', () => ({
  toast: { error: () => undefined, success: () => undefined },
}));

mock.module('@/components/ui/dropdown-menu', () => ({
  ...actualDropdownMenu,
  DropdownMenu: passthrough,
  DropdownMenuTrigger: passthrough,
  DropdownMenuContent: passthrough,
  DropdownMenuLabel: passthrough,
  DropdownMenuItem: passthrough,
  DropdownMenuRadioGroup: passthrough,
  DropdownMenuRadioItem: passthrough,
  DropdownMenuSeparator: passthrough,
  DropdownMenuSub: passthrough,
  DropdownMenuSubTrigger: passthrough,
  DropdownMenuSubContent: passthrough,
}));

mock.module('@/components/ui/command', () => ({
  ...actualCommand,
  Command: passthrough,
  CommandEmpty: passthrough,
  CommandGroup: passthrough,
  CommandInput: ({ onValueChange, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { onValueChange?: (value: string) => void }) => (
    <input {...props} onChange={(event) => onValueChange?.(event.target.value)} />
  ),
  CommandItem: passthrough,
  CommandList: passthrough,
  CommandShortcut: passthrough,
  CommandSeparator: () => null,
}));

mock.module('@/components/ui/MobileOverlayPanel', () => ({
  MobileOverlayPanel: ({ children, open, subheader }: React.PropsWithChildren<{ open: boolean; subheader?: React.ReactNode }>) => open ? <div>{subheader}{children}</div> : null,
}));
mock.module('@/components/icon/Icon', () => ({ Icon: () => null }));
mock.module('@/components/ui/dropdown-trigger', () => ({ dropdownTriggerVariants: () => '' }));
mock.module('@/lib/utils', () => ({ isRecord: (value: unknown) => typeof value === 'object' && value !== null, cn: (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(' ') }));

const actualProjectsStore = await import('@/stores/useProjectsStore');
const actualSourceControlAuthStore = await import('@/stores/useSourceControlAuthStore');
const actualUIStore = await import('@/stores/useUIStore');
const actualGitStore = await import('@/stores/useGitStore');

mock.module('@/stores/useProjectsStore', () => ({
  ...actualProjectsStore,
  useProjectsStore: selectProjectState,
}));
mock.module('@/stores/useSourceControlAuthStore', () => ({
  ...actualSourceControlAuthStore,
  useSourceControlAuthEntry: selectSourceControlAuthEntry,
}));
mock.module('@/stores/useUIStore', () => ({
  ...actualUIStore,
  useUIStore: selectUIState,
}));
mock.module('@/sync/session-ui-store', () => ({
  ...actualSessionUIStore,
  materializeOpenDraftSession: async () => null,
  useSessionUIStore: actualSessionUIStore.useSessionUIStore,
}));
mock.module('@/sync/session-actions', () => ({
  ...actualSessionActions,
  createSession: async () => null,
  updateSessionTitle: async () => undefined,
}));
mock.module('@/hooks/useRuntimeAPIs', () => ({
  useRuntimeAPIs: () => ({ sourceControl: { issueGet: () => readIssue(), issueComments: async () => [] }, git: null }),
}));
mock.module('@/stores/useGitStore', () => ({
  ...actualGitStore,
  useGitBranches: () => ({ all: ['main'] }),
  useGitBranchesFetchedAt: () => 1,
  useGitLoadingBranches: () => false,
  useGitStore: selectGitState,
}));
mock.module('@/lib/worktrees/worktreeManager', () => ({
  ...actualWorktreeManager,
  validateWorktreeCreate: async (_project: unknown, args: { branchName?: string; worktreeName?: string }) => {
    validatedNames.push({ branchName: args.branchName, worktreeName: args.worktreeName });
    return checkNames();
  },
}));
mock.module('@/lib/worktrees/worktreeCreate', () => ({ createWorktreeWithDefaults: async (_project: { id: string; path: string }, args: { setupCommands?: string[]; branchName?: string; worktreeName?: string }) => {
  worktreeCreations += 1;
  lastSetupCommands = args.setupCommands;
  lastCreateNames = { branchName: args.branchName, worktreeName: args.worktreeName };
  return createdPath ? { path: createdPath, branch: args.branchName, name: args.worktreeName } : null;
} }));
mock.module('@/lib/worktrees/worktreeBootstrap', () => ({ waitForWorktreeBootstrap: async () => undefined }));
mock.module('@/lib/openchamberConfig', () => ({
  getWorktreeCreateCommand: async () => '',
  getProjectSetup: async () => ({ setupWorktree: ['bun install'] }),
  getWorktreeSetupWaitEnabled: async () => false,
}))
mock.module('@/lib/sharedTrustConfirmation', () => ({
  resolveWorktreeSetupCommands: async () => ['trusted-from-project'],
  resolveWorktreeSetupCommandsOrCancel: async () => ['trusted-from-project'],
}));
mock.module('@/lib/worktrees/worktreeStatus', () => ({ getRootBranch: async () => 'main' }));
mock.module('@/lib/git/branchNameGenerator', () => ({
  ...actualBranchNameGenerator,
  generateBranchSlug: () => 'draft-name',
}));

const actualReferenceSources = await import('@/components/references/referenceSources');
// The project's read context comes from its binding; a test that reaches a
// change request sets it here instead.
mock.module('@/components/references/referenceSources', () => ({
  ...actualReferenceSources,
  useRepositoryReadContext: () => readContext,
  useRepositorySourceStatus: () => 'ready',
  useRepositoryReferenceProvider: () => referenceProvider,
}));
mock.module('@/components/references/ReferencePickerDialog', () => ({
  ReferencePickerDialog: ({ onConfirm }: { onConfirm: ReferenceConfirm }) => {
    confirmReference = onConfirm;
    return null;
  },
}));

const { NewWorktreeDialog } = await import('./NewWorktreeDialog');
const { I18nProvider } = await import('@/lib/i18n');

const DOM_GLOBAL_NAMES = [
  'window',
  'document',
  'navigator',
  'Node',
  'Element',
  'HTMLElement',
  'HTMLInputElement',
  'KeyboardEvent',
  'Event',
  'HTMLIFrameElement',
  'localStorage',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'IS_REACT_ACT_ENVIRONMENT',
] as const;

const clickButton = async (container: HTMLElement, find: (button: HTMLElement) => boolean, what: string) => {
  const button = [...container.querySelectorAll<HTMLElement>('button, [role="button"]')].find(find);
  if (!button) throw new Error(`Missing ${what}`);
  await act(async () => button.click());
};

const installDom = () => {
  const happyWindow = new Window({ url: 'http://localhost' });
  const previous = DOM_GLOBAL_NAMES.map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  const values = {
    window: happyWindow,
    document: happyWindow.document,
    navigator: happyWindow.navigator,
    Node: happyWindow.Node,
    Element: happyWindow.Element,
    HTMLElement: happyWindow.HTMLElement,
    HTMLInputElement: happyWindow.HTMLInputElement,
    KeyboardEvent: happyWindow.KeyboardEvent,
    Event: happyWindow.Event,
    HTMLIFrameElement: happyWindow.HTMLIFrameElement,
    localStorage: happyWindow.localStorage,
    requestAnimationFrame: happyWindow.requestAnimationFrame.bind(happyWindow),
    cancelAnimationFrame: happyWindow.cancelAnimationFrame.bind(happyWindow),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const name of DOM_GLOBAL_NAMES) {
    Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
  }

  const container = document.createElement('div');
  document.body.appendChild(container);
  return {
    container,
    restore: () => {
      happyWindow.close();
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    },
  };
};

describe('NewWorktreeDialog behavior', () => {
  test('linked context arriving after another draft opens keeps the created draft target', async () => {
    const dom = installDom();
    const root = createRoot(dom.container);
    const { useSessionUIStore } = actualSessionUIStore;
    const previousSession = useSessionUIStore.getState();
    const { usePendingComposerReferences } = await import('@/components/chat/composer/pendingComposerReferences');
    const { getRuntimeKey } = await import('@/lib/runtime-switch');
    let resolveIssue!: (issue: import('@/lib/api/types').Issue) => void;
    const issueRead = new Promise<import('@/lib/api/types').Issue>((resolve) => { resolveIssue = resolve; });
    createdPath = '/workspace/worktree';
    readIssue = () => issueRead;
    readContext = {
      provider: 'github', instance: 'github.com', directory: project.path, repositoryId: 'repo',
      accountId: 'account', bindingRevision: 1, primaryRemote: 'origin',
    };
    usePendingComposerReferences.setState({ pending: [] });
    try {
      await act(async () => root.render(
        <I18nProvider><NewWorktreeDialog open onOpenChange={() => undefined}
          onWorktreeCreated={() => useSessionUIStore.setState({
            currentSessionId: null,
            newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: true, draftId: 700, workDraftId: 'work-a' },
          })}
          initialSelection={{
            source: 'repository', includeDiff: false,
            reference: {
              kind: 'issue', provider: 'github', number: 7, title: 'Worktree issue', url: 'https://github.com/acme/app/issues/7',
              body: '', bodyTruncated: false, createdAt: null, updatedAt: null, author: null, labels: [], commentCount: 0,
              sourceRepo: { owner: 'acme', repo: 'app', source: 'origin' }, state: 'open',
            },
          }}
        /></I18nProvider>,
      ));
      await clickButton(dom.container, (button) => button.textContent === 'Create worktree', 'create button');
      expect(useSessionUIStore.getState().newSessionDraft.draftId).toBe(700);
      expect(usePendingComposerReferences.getState().pending).toHaveLength(0);
      await act(async () => useSessionUIStore.setState({
        newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, draftId: 701, workDraftId: 'work-b' },
      }));
      await act(async () => resolveIssue({
        provider: 'github', instance: 'github.com', id: '7', number: 7, title: 'Worktree issue', url: 'https://github.com/acme/app/issues/7',
        project: { id: 'repo', owner: 'acme', name: 'app', provider: 'github', instance: 'github.com', url: 'https://github.com/acme/app' }, state: 'open',
      }));
      expect(usePendingComposerReferences.getState().consume({ kind: 'draft', workDraftId: 'work-b', runtimeKey: getRuntimeKey() })).toEqual([]);
      expect(usePendingComposerReferences.getState().consume({ kind: 'draft', workDraftId: 'work-a', runtimeKey: getRuntimeKey() })).toMatchObject([
        { kind: 'repository-issue', number: 7 },
      ]);
    } finally {
      await act(async () => root.unmount());
      useSessionUIStore.setState(previousSession);
      usePendingComposerReferences.setState({ pending: [] });
      createdPath = null;
      readIssue = async () => null;
      readContext = null;
      dom.restore();
    }
  });

  test('a linked issue waits for its own draft while opening that draft is held back', async () => {
    const dom = installDom();
    const root = createRoot(dom.container);
    const { useSessionUIStore } = actualSessionUIStore;
    const previousSession = useSessionUIStore.getState();
    const { usePendingComposerReferences } = await import('@/components/chat/composer/pendingComposerReferences');
    const { getRuntimeKey } = await import('@/lib/runtime-switch');
    const showDraft = (draftId: number, workDraftId: string) => useSessionUIStore.setState({
      currentSessionId: null,
      newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: true, draftId, workDraftId },
    });
    let proceed: (() => void) | undefined;
    createdPath = '/workspace/worktree';
    readIssue = async () => ({
      provider: 'github', instance: 'github.com', id: '7', number: 7, title: 'Worktree issue', url: 'https://github.com/acme/app/issues/7',
      project: { id: 'repo', owner: 'acme', name: 'app', provider: 'github', instance: 'github.com', url: 'https://github.com/acme/app' }, state: 'open',
    });
    readContext = {
      provider: 'github', instance: 'github.com', directory: project.path, repositoryId: 'repo',
      accountId: 'account', bindingRevision: 1, primaryRemote: 'origin',
    };
    usePendingComposerReferences.setState({ pending: [] });
    showDraft(699, 'work-old');
    try {
      await act(async () => root.render(
        <I18nProvider><NewWorktreeDialog open onOpenChange={() => undefined}
          guardDraftOpen={(openDraft) => { proceed = openDraft; }}
          onWorktreeCreated={() => showDraft(700, 'work-new')}
          initialSelection={{
            source: 'repository', includeDiff: false,
            reference: {
              kind: 'issue', provider: 'github', number: 7, title: 'Worktree issue', url: 'https://github.com/acme/app/issues/7',
              body: '', bodyTruncated: false, createdAt: null, updatedAt: null, author: null, labels: [], commentCount: 0,
              sourceRepo: { owner: 'acme', repo: 'app', source: 'origin' }, state: 'open',
            },
          }}
        /></I18nProvider>,
      ));
      await clickButton(dom.container, (button) => button.textContent === 'Create worktree', 'create button');
      expect(usePendingComposerReferences.getState().pending).toHaveLength(0);
      await act(async () => proceed?.());
      expect(usePendingComposerReferences.getState().consume({ kind: 'draft', workDraftId: 'work-old', runtimeKey: getRuntimeKey() })).toEqual([]);
      expect(usePendingComposerReferences.getState().consume({ kind: 'draft', workDraftId: 'work-new', runtimeKey: getRuntimeKey() })).toMatchObject([
        { kind: 'repository-issue', number: 7 },
      ]);
    } finally {
      await act(async () => root.unmount());
      useSessionUIStore.setState(previousSession);
      usePendingComposerReferences.setState({ pending: [] });
      createdPath = null;
      readIssue = async () => null;
      readContext = null;
      dom.restore();
    }
  });

  for (const isMobile of [false, true]) {
    test(`${isMobile ? 'mobile' : 'desktop'} Enter in branch search does not create a worktree`, async () => {
      const dom = installDom();
      const root = createRoot(dom.container);
      uiState.isMobile = isMobile;
      worktreeCreations = 0;
      try {
        await act(async () => root.render(<I18nProvider><NewWorktreeDialog open onOpenChange={() => undefined} /></I18nProvider>));
        if (isMobile) {
          const sourcePicker = [...dom.container.querySelectorAll('button')].find((button) => button.textContent === 'main');
          if (!sourcePicker) throw new Error('Missing source branch picker');
          await act(async () => sourcePicker.click());
        }
        const search = dom.container.querySelector<HTMLInputElement>('input[placeholder="Search branches..."]');
        if (!search) throw new Error('Missing branch search input');
        await act(async () => { search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
        expect(worktreeCreations).toBe(0);
      } finally {
        await act(async () => root.unmount());
        uiState.isMobile = false;
        confirmReference = null;
        dom.restore();
      }
    });
    for (const placeholder of ['feature/my-awesome-feature', 'my-worktree-directory']) {
      test(`${isMobile ? 'mobile' : 'desktop'} Enter in ${placeholder} creates once without reaching global shortcuts`, async () => {
        const dom = installDom();
        const root = createRoot(dom.container);
        uiState.isMobile = isMobile;
        worktreeCreations = 0;
        let globalEnters = 0;
        const globalShortcut = (event: KeyboardEvent) => { if (event.key === 'Enter') globalEnters += 1; };
        window.addEventListener('keydown', globalShortcut);
        try {
          await act(async () => root.render(<I18nProvider><NewWorktreeDialog open onOpenChange={() => undefined} /></I18nProvider>));
            const input = dom.container.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`);
          if (!input) throw new Error('Missing worktree form field');
          const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          if (!setValue) throw new Error('Missing input value setter');
          await act(async () => {
            setValue.call(input, '');
            input.dispatchEvent(new Event('input', { bubbles: true }));
          });
          await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
          expect(worktreeCreations).toBe(0);
          expect(globalEnters).toBe(0);
          await act(async () => {
            setValue.call(input, 'edited-worktree');
            input.dispatchEvent(new Event('input', { bubbles: true }));
          });
          for (const options of [{ isComposing: true }, { keyCode: 229 }]) {
            await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...options })); });
          }
          expect(worktreeCreations).toBe(0);
          globalEnters = 0;
          const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
          await act(async () => { input.dispatchEvent(enter); });
          expect(enter.defaultPrevented).toBe(true);
          expect(worktreeCreations).toBe(1);
          expect(globalEnters).toBe(0);
          await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true })); });
          expect(worktreeCreations).toBe(1);
        } finally {
          window.removeEventListener('keydown', globalShortcut);
          await act(async () => root.unmount());
          uiState.isMobile = false;
          confirmReference = null;
          dom.restore();
        }
      });
    }
  }
  test('opens on "PR or issue" with the item it was given already chosen', async () => {
    const dom = installDom();
    const root = createRoot(dom.container);
    try {
      await act(async () => root.render(
        <I18nProvider>
          <NewWorktreeDialog
            open
            onOpenChange={() => undefined}
            initialSelection={{
              source: 'repository',
              includeDiff: false,
              reference: {
                kind: 'issue',
                provider: 'github',
                number: 7,
                title: 'Started from the board',
                url: 'https://github.com/acme/project/issues/7',
                body: '',
                bodyTruncated: false,
                createdAt: null,
                updatedAt: null,
                author: null,
                labels: [],
                commentCount: 0,
                sourceRepo: { owner: 'acme', repo: 'project', source: 'origin' },
                state: 'open',
              },
            }}
          />
        </I18nProvider>,
      ));
      const branchInput = dom.container.querySelector<HTMLInputElement>('input[placeholder="feature/my-awesome-feature"]');
      expect(branchInput?.value).toBe('issue-7-draft-name');
      expect(dom.container.textContent).toContain('Started from the board');
    } finally {
      await act(async () => root.unmount());
      dom.restore();
    }
  });

  test('a Linear issue names the branch issue-IDENTIFIER-slug and shows the identifier', async () => {
    const dom = installDom();
    const root = createRoot(dom.container);
    try {
      await act(async () => root.render(
        <I18nProvider>
          <NewWorktreeDialog
            open
            onOpenChange={() => undefined}
            initialSelection={{
              source: 'tracker',
              provider: 'linear',
              item: {
                provider: 'linear',
                id: '11111111-2222-3333-4444-555555555555',
                identifier: 'ENG-12',
                title: 'Broken login',
                url: 'https://linear.app/openchamber/issue/ENG-12/broken-login',
                state: { id: 'state-started', name: 'In Progress', category: 'in-progress' },
              },
            }}
          />
        </I18nProvider>,
      ));
      const branchInput = dom.container.querySelector<HTMLInputElement>('input[placeholder="feature/my-awesome-feature"]');
      const worktreeInput = dom.container.querySelector<HTMLInputElement>('input[placeholder="my-worktree-directory"]');
      expect(branchInput?.value).toBe('issue-ENG-12-draft-name');
      expect(worktreeInput?.value).toBe('issue-ENG-12-draft-name');
      expect(dom.container.textContent).toContain('ENG-12');
      expect(dom.container.textContent).toContain('Broken login');
    } finally {
      await act(async () => root.unmount());
      dom.restore();
    }
  });

  test('a change from a review host gets a branch named after the change, not its patchset ref', async () => {
    const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
    const { githubLikeDescriptor, changeHostDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
    const previousRegistry = useSourceControlProviderRegistry.getState();
    const ordered = [githubLikeDescriptor(), changeHostDescriptor()];
    useSourceControlProviderRegistry.setState({ ordered, byId: new Map(ordered.map((entry) => [entry.id, entry])), status: 'ready', holdsList: true });
    referenceProvider = 'review-host';
    readContext = {
      provider: 'review-host', instance: 'https://review.example.com', directory: project.path, repositoryId: 'repo', accountId: 'review#1', bindingRevision: 1, primaryRemote: 'origin',
    };
    validatedNames = [];
    const dom = installDom();
    const root = createRoot(dom.container);
    try {
      await act(async () => root.render(
        <I18nProvider>
          <NewWorktreeDialog
            open
            onOpenChange={() => undefined}
            initialSelection={{
              source: 'repository',
              includeDiff: false,
              reference: {
                kind: 'pull', provider: 'review-host', number: 1234, title: 'A change', url: 'https://review.example.com/c/tools/app/+/1234',
                body: '', bodyTruncated: false, createdAt: null, updatedAt: null, author: null, labels: [], commentCount: 0,
                sourceRepo: { owner: 'tools', repo: 'app', source: 'origin' },
                state: 'open', draft: false, head: 'refs/changes/34/1234/5', base: 'main', headSha: 'a'.repeat(40), headRepo: null,
              },
            }}
          />
        </I18nProvider>,
      ));
      const branchInput = dom.container.querySelector<HTMLInputElement>('input[placeholder="feature/my-awesome-feature"]');
      expect(branchInput?.value).toBe('change-1234');
      expect(validatedNames).toEqual([{ branchName: 'change-1234', worktreeName: 'change-1234' }]);
    } finally {
      await act(async () => root.unmount());
      dom.restore();
      referenceProvider = 'github';
      readContext = null;
      useSourceControlProviderRegistry.setState(previousRegistry);
    }
  });

  test('preserves selected issue values when available worktree names change', async () => {
    const dom = installDom();
    const root = createRoot(dom.container);
    actualSessionUIStore.useSessionUIStore.setState({ availableWorktreesByProject: new Map() });

    try {
      await act(async () => root.render(
        <I18nProvider>
          <NewWorktreeDialog open onOpenChange={() => undefined} />
        </I18nProvider>,
      ));
      await clickButton(dom.container, (button) => button.getAttribute('role') === 'radio' && Boolean(dom.container.querySelector(`[id="${button.getAttribute('aria-labelledby')}"]`)?.textContent?.startsWith('PR or issue')), 'PR or issue option');
      // The registry is empty here, so the provider reads by its id.
      const startFromGitHub = dom.container.querySelector<HTMLButtonElement>('button[aria-label="A github issue or pull request"]');
      if (!startFromGitHub) throw new Error('Missing start-from-GitHub button');
      await act(async () => startFromGitHub.click());
      if (!confirmReference) throw new Error('Expected the reference picker to open');

      await act(async () => {
        await confirmReference?.([{
          source: 'repository',
          includeDiff: false,
          reference: {
            kind: 'issue',
            provider: 'github',
            number: 42,
            title: 'Keep the selected issue',
            url: 'https://github.com/acme/project/issues/42',
            body: '',
            bodyTruncated: false,
            createdAt: null,
            updatedAt: null,
            author: null,
            labels: [],
            commentCount: 0,
            sourceRepo: { owner: 'acme', repo: 'project', source: 'origin' },
            state: 'open',
          },
        }]);
      });

      const branchInput = dom.container.querySelector<HTMLInputElement>('input[placeholder="feature/my-awesome-feature"]');
      const worktreeInput = dom.container.querySelector<HTMLInputElement>('input[placeholder="my-worktree-directory"]');
      expect(branchInput?.value).toBe('issue-42-draft-name');
      expect(worktreeInput?.value).toBe('issue-42-draft-name');
      expect(dom.container.textContent).toContain('Keep the selected issue');

      // SAFETY: Test minimal worktree metadata stub for availableWorktreesByProject
      const worktreeStub = { name: 'newly-created-worktree' } as import('@/types/worktree').WorktreeMetadata;
      await act(async () => actualSessionUIStore.useSessionUIStore.setState({
        availableWorktreesByProject: new Map([
          [project.path, [worktreeStub]],
        ]),
      }));

      expect(branchInput?.value).toBe('issue-42-draft-name');
      expect(worktreeInput?.value).toBe('issue-42-draft-name');
      expect(dom.container.textContent).toContain('Keep the selected issue');

      // Renaming the branch keeps the issue; only the unlink button drops it.
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (!branchInput || !setValue) throw new Error('Missing branch input');
      await act(async () => {
        setValue.call(branchInput, 'my-own-name');
        branchInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(dom.container.textContent).toContain('Keep the selected issue');
      await clickButton(dom.container, (button) => button.getAttribute('aria-label') === 'Unlink', 'unlink button');
      expect(dom.container.textContent).not.toContain('Keep the selected issue');
    } finally {
      await act(async () => root.unmount());
      actualSessionUIStore.useSessionUIStore.setState({ availableWorktreesByProject: new Map() });
      confirmReference = null;
      dom.restore();
    }
  });
  test('runs the project setup commands through the trust path', async () => {
    const dom = installDom();
    const root = createRoot(dom.container);
    try {
      await act(async () => root.render(<I18nProvider><NewWorktreeDialog open onOpenChange={() => undefined} /></I18nProvider>));
      const branchInput = dom.container.querySelector<HTMLInputElement>('input[placeholder="feature/my-awesome-feature"]');
      if (!branchInput) throw new Error('Missing branch field');
      expect(dom.container.querySelector('textarea')).toBeNull();
      await act(async () => { branchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
      expect(lastSetupCommands).toEqual(['trusted-from-project']);
    } finally {
      await act(async () => root.unmount());
      dom.restore();
    }
  });

  test('a branch name without Latin letters keeps the random folder name and stays creatable', async () => {
    const dom = installDom();
    const root = createRoot(dom.container);
    lastCreateNames = undefined;
    try {
      await act(async () => root.render(<I18nProvider><NewWorktreeDialog open onOpenChange={() => undefined} /></I18nProvider>));
      const branchInput = dom.container.querySelector<HTMLInputElement>('input[placeholder="feature/my-awesome-feature"]');
      const folderInput = dom.container.querySelector<HTMLInputElement>('input[placeholder="my-worktree-directory"]');
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (!branchInput || !folderInput || !setValue) throw new Error('Missing worktree form fields');
      await act(async () => {
        setValue.call(branchInput, '测试分支');
        branchInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(folderInput.value).toBe('draft-name');
      const createButton = [...dom.container.querySelectorAll('button')].find((button) => button.textContent === 'Create worktree');
      expect(createButton?.disabled).toBe(false);

      await act(async () => {
        setValue.call(branchInput, 'feature/测试');
        branchInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(folderInput.value).toBe('feature');

      await act(async () => {
        setValue.call(branchInput, '测试分支');
        branchInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { branchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
      expect(lastCreateNames).toEqual({ branchName: '测试分支', worktreeName: 'draft-name' });
    } finally {
      await act(async () => root.unmount());
      dom.restore();
    }
  });

  test('checks the names once after a field loses focus', async () => {
    jest.useFakeTimers();
    const dom = installDom();
    const root = createRoot(dom.container);
    validatedNames = [];
    try {
      await act(async () => root.render(<I18nProvider><NewWorktreeDialog open onOpenChange={() => undefined} /></I18nProvider>));
      const branchInput = dom.container.querySelector<HTMLInputElement>('input[placeholder="feature/my-awesome-feature"]');
      if (!branchInput) throw new Error('Missing branch field');
      await act(async () => { branchInput.dispatchEvent(new Event('focusout', { bubbles: true })); });
      // The check is debounced by 300 ms; let several of those windows pass and render.
      for (let i = 0; i < 4; i += 1) {
        await act(async () => { jest.advanceTimersByTime(350); });
      }
      expect(validatedNames).toEqual([{ branchName: 'draft-name', worktreeName: 'draft-name' }]);
    } finally {
      await act(async () => root.unmount());
      dom.restore();
      jest.useRealTimers();
    }
  });

  test('a name check still running when the start option changes does not block Create', async () => {
    jest.useFakeTimers();
    const dom = installDom();
    const root = createRoot(dom.container);
    let finishCheck!: (result: import('@/lib/api/types').GitWorktreeValidationResult) => void;
    checkNames = () => new Promise((resolve) => { finishCheck = resolve; });
    validatedNames = [];
    const chooseStart = (label: string) => clickButton(
      dom.container,
      (button) => button.getAttribute('role') === 'radio' && Boolean(dom.container.querySelector(`[id="${button.getAttribute('aria-labelledby')}"]`)?.textContent?.startsWith(label)),
      `${label} option`,
    );
    try {
      await act(async () => root.render(
        <I18nProvider><NewWorktreeDialog open onOpenChange={() => undefined}
          initialSelection={{
            source: 'repository', includeDiff: false,
            reference: {
              kind: 'issue', provider: 'github', number: 7, title: 'Worktree issue', url: 'https://github.com/acme/app/issues/7',
              body: '', bodyTruncated: false, createdAt: null, updatedAt: null, author: null, labels: [], commentCount: 0,
              sourceRepo: { owner: 'acme', repo: 'app', source: 'origin' }, state: 'open',
            },
          }}
        /></I18nProvider>,
      ));
      await chooseStart('New branch');
      const branchInput = dom.container.querySelector<HTMLInputElement>('input[placeholder="feature/my-awesome-feature"]');
      if (!branchInput) throw new Error('Missing branch field');
      await act(async () => { branchInput.dispatchEvent(new Event('focusout', { bubbles: true })); });
      await act(async () => { jest.advanceTimersByTime(350); });
      expect(validatedNames).toEqual([{ branchName: 'draft-name', worktreeName: 'draft-name' }]);

      await chooseStart('PR or issue');
      await act(async () => finishCheck({ ok: false, errors: [{ code: 'branch_exists', message: 'Branch already exists' }] }));
      const createButton = [...dom.container.querySelectorAll('button')].find((button) => button.textContent === 'Create worktree');
      expect(createButton?.disabled).toBe(false);
    } finally {
      await act(async () => root.unmount());
      checkNames = async () => ({ ok: true, errors: [] });
      dom.restore();
      jest.useRealTimers();
    }
  });

  test('an app link on the linked item asks before it opens, while a web link stays a plain link', async () => {
    const dom = installDom();
    const root = createRoot(dom.container);
    const { getAppLinkConfirmationSnapshot, settleAppLinkConfirmation } = await import('@/components/chat/appLinkConfirmation');
    const opened: string[] = [];
    window.open = (url?: string | URL) => { opened.push(String(url)); return null; };
    const issue = (url: string): ReferencePickerSelectionForTest => ({
      source: 'repository', includeDiff: false,
      reference: {
        kind: 'issue', provider: 'github', number: 7, title: 'Linked note', url,
        body: '', bodyTruncated: false, createdAt: null, updatedAt: null, author: null, labels: [], commentCount: 0,
        sourceRepo: { owner: 'acme', repo: 'app', source: 'origin' }, state: 'open',
      },
    });
    const openControl = () => {
      const title = [...dom.container.querySelectorAll('span')].find((span) => span.textContent === 'Linked note');
      if (!title?.parentElement) throw new Error('Missing linked item row');
      return title.parentElement;
    };
    const appLink = 'obsidian://open?vault=V&file=P';
    try {
      await act(async () => root.render(<I18nProvider><NewWorktreeDialog open onOpenChange={() => undefined} initialSelection={issue(appLink)} /></I18nProvider>));
      const row = openControl();
      expect(row.querySelector('a')).toBeNull();
      const button = row.querySelector<HTMLButtonElement>('button:not([aria-label])');
      if (!button) throw new Error('Missing app link button');
      await act(async () => button.click());
      expect(getAppLinkConfirmationSnapshot()?.url).toBe(appLink);
      expect(opened).toEqual([]);
      await act(async () => settleAppLinkConfirmation('cancel'));
      expect(getAppLinkConfirmationSnapshot()).toBeNull();
      expect(opened).toEqual([]);

      await act(async () => root.unmount());
      const webRoot = createRoot(dom.container);
      const webLink = 'https://github.com/acme/app/issues/7';
      await act(async () => webRoot.render(<I18nProvider><NewWorktreeDialog open onOpenChange={() => undefined} initialSelection={issue(webLink)} /></I18nProvider>));
      const anchor = openControl().querySelector('a');
      expect(anchor?.getAttribute('href')).toBe(webLink);
      expect(anchor?.getAttribute('target')).toBe('_blank');
      await act(async () => webRoot.unmount());
    } finally {
      settleAppLinkConfirmation('cancel');
      dom.restore();
    }
  });

});
