import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type {
  DraftChangeRequestInput,
  ReadyChangeRequestInput,
  RepositoryChangeRequestReference,
  RepositoryIssueReference,
  RepositoryReferenceDetail,
  RuntimeAPIs,
  SetIssueStateInput,
  SourceControlCapabilities,
  SourceControlReadContext,
} from '@/lib/api/types';
import type { SourceControlProviderDescriptor } from '@/lib/source-control/providers/descriptor';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Element: browser.Element, HTMLElement: browser.HTMLElement, Node: browser.Node,
  Event: browser.Event, CustomEvent: browser.CustomEvent, KeyboardEvent: browser.KeyboardEvent, MouseEvent: browser.MouseEvent,
  PointerEvent: browser.PointerEvent, MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
});
// The components' imports pull in app stores that load on import; their requests never answer.
globalThis.fetch = Object.assign(() => new Promise<Response>(() => {}), globalThis.fetch);

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const context: SourceControlReadContext = {
  provider: 'github', instance: 'github.com', directory: '/nodes/0123456789ab/work/app', repositoryId: 'repo-1',
  accountId: 'github.com#7', bindingRevision: 1, primaryRemote: 'origin',
};
const pull = (draft: boolean): RepositoryChangeRequestReference => ({
  kind: 'pull', provider: 'github', number: 12, title: 'Login flow', url: 'https://example.com/12',
  body: '', bodyTruncated: false, createdAt: null, updatedAt: null, author: null, labels: [], commentCount: 0,
  sourceRepo: { owner: 'acme', repo: 'app', source: 'origin' },
  state: 'open', draft, head: 'feature', base: 'main', headSha: 'f'.repeat(40), headRepo: null,
});

const issue = (state: 'open' | 'completed' | 'not_planned' = 'open'): RepositoryIssueReference => ({
  ...pull(false),
  kind: 'issue', number: 5, title: 'Tidy the header', url: 'https://example.com/5', state,
});

const capabilities = (overrides: Partial<SourceControlCapabilities> = {}): SourceControlCapabilities => ({
  identity: { provider: 'github', instance: 'github.com' },
  authentication: true,
  authenticationMethods: {
    device: { available: false }, pat: { available: true }, cli: { available: false },
  },
  multipleAccounts: true,
  projects: true, issues: true, changeRequests: true, draftChangeRequests: true, draftConversion: true,
  mergeChangeRequests: true, mergeMethods: ['merge'], ci: true, ...overrides,
});

/** A GitHub host that records the draft transitions sent, and answers the capability probe. */
const setUp = async (overrides: Partial<SourceControlCapabilities> = {}, descriptor?: SourceControlProviderDescriptor) => {
  const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
  const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const { createWebAPIs } = await import('../../../browser/src/api/index');
  const ordered = [descriptor ?? githubLikeDescriptor()];
  useSourceControlProviderRegistry.setState({ ordered, byId: new Map(ordered.map((entry) => [entry.id, entry])), status: 'ready', holdsList: true });
  const sent: Array<{ kind: 'ready' | 'draft'; input: ReadyChangeRequestInput | DraftChangeRequestInput }> = [];
  const states: SetIssueStateInput[] = [];
  const capabilityRequests: Array<{ directory: string | undefined; noDeviceGrant?: boolean }> = [];
  const base = createWebAPIs();
  const apis = (): RuntimeAPIs => ({
    ...base,
    sourceControl: {
      ...base.sourceControl,
      capabilities: async (_identity, directory, options) => {
        capabilityRequests.push({ directory, ...options });
        return capabilities(overrides);
      },
      changeRequestReady: async (input) => {
        sent.push({ kind: 'ready', input });
        return { status: 'succeeded', replayed: false, result: { ready: true }, actor: { provider: input.provider, instance: input.instance, providerAccountId: 'github.com#7' }, target: { repositoryId: input.repositoryId, bindingRevision: input.bindingRevision, primaryRemote: input.primaryRemote, project: { id: '1', owner: 'acme', name: 'app' } } };
      },
      issueSetState: async (input) => {
        states.push(input);
        return { status: 'succeeded', replayed: false, result: { state: input.state }, actor: { provider: input.provider, instance: input.instance, providerAccountId: 'github.com#7' }, target: { repositoryId: input.repositoryId, bindingRevision: input.bindingRevision, primaryRemote: input.primaryRemote, project: { id: '1', owner: 'acme', name: 'app' } } };
      },
      changeRequestDraft: async (input) => {
        sent.push({ kind: 'draft', input });
        return { status: 'succeeded', replayed: false, result: { draft: true }, actor: { provider: input.provider, instance: input.instance, providerAccountId: 'github.com#7' }, target: { repositoryId: input.repositoryId, bindingRevision: input.bindingRevision, primaryRemote: input.primaryRemote, project: { id: '1', owner: 'acme', name: 'app' } } };
      },
    },
  });
  return { apis, sent, states, capabilityRequests };
};

const render = async (apis: RuntimeAPIs, node: React.ReactNode) => {
  const { I18nProvider } = await import('@/lib/i18n');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  await act(async () => {
    root.render(<I18nProvider><RuntimeAPIContext.Provider value={apis}>{node}</RuntimeAPIContext.Provider></I18nProvider>);
  });
};

const menuItems = () => [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim() ?? '');

const openMenu = async (reference: RepositoryChangeRequestReference | RepositoryIssueReference, overrides: Partial<SourceControlCapabilities> = {}, descriptor?: SourceControlProviderDescriptor, writeAccess?: boolean) => {
  const { SourceBoardStateMenuItems } = await import('./SourceBoardActions');
  const { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } = await import('@/components/ui/dropdown-menu');
  const item = { source: 'repository' as const, reference };
  const settle = await setUp(overrides, descriptor);
  await render(settle.apis(), (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger asChild><button type="button">State</button></DropdownMenuTrigger>
      <DropdownMenuContent><SourceBoardStateMenuItems item={item} context={context} writeAccess={writeAccess} onChanged={() => undefined} /></DropdownMenuContent>
    </DropdownMenu>
  ));
  return settle;
};

const clickItem = async (label: string) => {
  const element = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    .find((node) => node.textContent?.trim() === label);
  if (!element) throw new Error(`Expected ${label}`);
  await act(async () => { element.click(); });
};

describe('the state menu of a change request', () => {
  test('offers ready for review on a draft, and sends it', async () => {
    const { sent, capabilityRequests } = await openMenu(pull(true));
    expect(capabilityRequests.length).not.toBe(0);
    for (const request of capabilityRequests) {
      expect(request).toMatchObject({ directory: context.directory, noDeviceGrant: true });
    }
    expect(menuItems()).toContain('Ready for review');
    expect(menuItems()).not.toContain('Convert to draft');
    await clickItem('Ready for review');
    expect(sent.map((entry) => entry.kind)).toEqual(['ready']);
    expect(sent[0]?.input.target).toMatchObject({ number: 12 });
  });

  test('offers convert to draft on an open change request, and sends it', async () => {
    const { sent } = await openMenu(pull(false));
    expect(menuItems()).toContain('Convert to draft');
    expect(menuItems()).not.toContain('Ready for review');
    await clickItem('Convert to draft');
    expect(sent.map((entry) => entry.kind)).toEqual(['draft']);
  });

  test('offers neither when the host declares neither transition', async () => {
    const { sent } = await openMenu(pull(false), { draftConversion: false, draftChangeRequests: false });
    expect(menuItems()).not.toContain('Convert to draft');
    expect(sent).toHaveLength(0);
  });
});

describe('who gets a state menu', () => {
  const answers = (writeAccess?: boolean, viewerCanUpdate?: boolean): RepositoryReferenceDetail => {
    const detail: RepositoryReferenceDetail = { number: 5, comments: [], commentTotal: 0, pull: null };
    if (writeAccess !== undefined) detail.writeAccess = writeAccess;
    if (viewerCanUpdate !== undefined) detail.viewerCanUpdate = viewerCanUpdate;
    return detail;
  };

  test('nobody before the read answers, then an author without write access and a viewer the host does not grade, but not a read-only viewer', async () => {
    const { canChangeReferenceState } = await import('@/components/references/referencePickerItems');
    const ready = (detail: RepositoryReferenceDetail) => ({ status: 'ready' as const, value: detail });
    for (const reference of [issue(), issue('completed'), pull(false)]) {
      expect(canChangeReferenceState(reference, { status: 'idle' })).toBe(false);
      expect(canChangeReferenceState(reference, { status: 'loading' })).toBe(false);
      expect(canChangeReferenceState(reference, ready(answers()))).toBe(true);
      expect(canChangeReferenceState(reference, ready(answers(false, true)))).toBe(true);
      expect(canChangeReferenceState(reference, ready(answers(false)))).toBe(true);
      expect(canChangeReferenceState(reference, ready(answers(undefined, false)))).toBe(true);
      expect(canChangeReferenceState(reference, ready(answers(false, false)))).toBe(false);
    }
  });

  test('everyone when the read fails, as before the read existed', async () => {
    const { canChangeReferenceState } = await import('@/components/references/referencePickerItems');
    for (const reference of [issue(), issue('completed'), pull(false)]) {
      expect(canChangeReferenceState(reference, { status: 'error', error: 'offline' })).toBe(true);
    }
  });
});

describe('the state menu of an issue', () => {
  test('offers all three close reasons on a host that keeps one, and sends the chosen one', async () => {
    const { states } = await openMenu(issue());
    const items = menuItems();
    expect(items).toContain('Close as completed');
    expect(items).toContain('Close as not planned');
    expect(items).toContain('Close as duplicate');
    expect(menuItems()).not.toContain('Close issue');
    await clickItem('Close as duplicate');
    expect(states.map((input) => [input.state, input.reason])).toEqual([['closed', 'duplicate']]);
    expect(states[0]?.target).toMatchObject({ number: 5 });
  });

  test('offers a plain close on a host that keeps no reason', async () => {
    const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
    const github = githubLikeDescriptor();
    const descriptor: SourceControlProviderDescriptor = { ...github, features: { ...github.features, issueCloseReason: false } };
    const { states } = await openMenu(issue(), {}, descriptor);
    expect(menuItems()).toContain('Close issue');
    expect(menuItems()).not.toContain('Close as completed');
    await clickItem('Close issue');
    expect(states.map((input) => input.reason)).toEqual([undefined]);
  });

  test('offers the plain close on a host that publishes a reason it does not write', async () => {
    const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
    const github = githubLikeDescriptor();
    const descriptor: SourceControlProviderDescriptor = { ...github, features: { ...github.features, issueCloseReason: true, issueCloseReasonWrite: false } };
    await openMenu(issue(), {}, descriptor, true);
    expect(menuItems()).toEqual(['Close issue']);
  });

  test('keeps the plain close and reopen for an author without write access', async () => {
    const { states } = await openMenu(issue(), {}, undefined, false);
    expect(menuItems()).toEqual(['Close issue']);
    await clickItem('Close issue');
    expect(states.map((input) => [input.state, input.reason])).toEqual([['closed', undefined]]);
  });

  test('keeps the draft change and close for a pull request author without write access', async () => {
    await openMenu(pull(true), {}, undefined, false);
    expect(menuItems()).toEqual(['Ready for review', 'Close pull request']);
  });

  test('offers all three close reasons to a viewer the host says can write', async () => {
    await openMenu(issue(), {}, undefined, true);
    expect(menuItems()).toContain('Close as completed');
    expect(menuItems()).toContain('Close as not planned');
    expect(menuItems()).toContain('Close as duplicate');
  });
});
