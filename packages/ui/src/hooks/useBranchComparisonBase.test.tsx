import React, { act } from 'react';
import { afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { GitBranch } from '@/lib/api/types';
import type { SourceControlBindingRead, SourceControlReadContext } from '@/lib/source-control/types';

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();
const globals = {
  window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
};
for (const [name, value] of Object.entries(globals)) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
const originalFetch = globalThis.fetch;
const defaultBranchBaseFetch = Object.assign((input: RequestInfo | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  if (url.pathname === '/api/git/branch-base') return Promise.resolve(Response.json({ base: 'develop' }));
  return new Promise<Response>(() => {});
}, originalFetch);
globalThis.fetch = defaultBranchBaseFetch;

const { createRoot } = await import('react-dom/client');
const { useGitBaseBranchStore } = await import('@/stores/useGitBaseBranchStore');
const { useBranchComparisonBase, useBranchPullRequestBase } = await import('./useBranchComparisonBase');

afterEach(() => {
  useGitBaseBranchStore.setState({ overrides: {} });
});

test('requests the full detection chain only once as requested, keeping the short result for status refreshes', async () => {
  const requests: string[] = [];
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/git/branch-base') {
      requests.push(url.search);
      return Response.json(url.searchParams.get('includeCandidates') === 'true'
        ? { base: 'develop', candidates: [{ base: 'develop', source: 'recorded-parent' }, { base: 'main', source: 'created-from' }] }
        : { base: 'develop' });
    }
    return new Promise<Response>(() => {});
  }, originalFetch);
  const branches: GitBranch = { all: ['feature', 'main', 'develop', 'remotes/origin/main', 'remotes/origin/develop'], current: 'feature', branches: {}, defaultBranches: { origin: 'main' } };
  const context: SourceControlReadContext = {
    provider: 'github', instance: 'github.com', accountId: 'github.com#7', repositoryId: 'repo',
    bindingRevision: 0, directory: '/repo', primaryRemote: 'origin',
  };
  let captured: ReturnType<typeof useBranchComparisonBase>['chain'] = [];
  let capturedBase: string | null = null;
  let requestChain: () => void = () => {};
  function Harness() {
    const comparison = useBranchComparisonBase('/repo', 'feature', true, {
      branches, remoteNames: new Set(['origin']), primaryRemote: 'origin', readContext: context,
    });
    captured = comparison.chain;
    capturedBase = comparison.base;
    requestChain = comparison.requestChain;
    return null;
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<Harness />); });
    for (let attempt = 0; attempt < 20 && requests.length < 1; attempt += 1) await act(async () => { await Promise.resolve(); });
    expect(requests).toEqual(['?branch=feature&directory=%2Frepo']);
    expect(capturedBase).toBe('origin/develop');
    expect(captured).toEqual([{ ref: 'origin/main', source: 'default' }]);

    await act(async () => { requestChain(); });
    for (let attempt = 0; attempt < 20 && requests.length < 2; attempt += 1) await act(async () => { await Promise.resolve(); });
    expect(requests[1]).toBe('?branch=feature&includeCandidates=true&directory=%2Frepo');
    expect(captured).toEqual([
      { ref: 'origin/develop', source: 'recorded-parent' },
      { ref: 'origin/main', source: 'created-from' },
    ]);

    await act(async () => { requestChain(); });
    await act(async () => { await Promise.resolve(); });
    expect(requests).toHaveLength(2);
  } finally {
    await act(async () => { root.unmount(); });
    globalThis.fetch = defaultBranchBaseFetch;
  }
});

test('the branch comparison keeps a chosen own remote-tracking copy while a pull request target ignores it', async () => {
  const branches: GitBranch = {
    all: ['feature', 'main', 'develop', 'remotes/origin/feature', 'remotes/origin/main', 'remotes/origin/develop'],
    current: 'feature',
    branches: {},
  };
  const read: SourceControlBindingRead = {
    status: 'missing', revision: 0, binding: null,
    repository: {
      repositoryId: 'repo', configRevision: 'config', bare: false,
      remotes: [{
        name: 'origin',
        fetch: { displayUrl: 'https://github.com/team/project', fingerprint: 'fetch' },
        push: { displayUrl: 'https://github.com/team/project', fingerprint: 'push' },
      }],
    },
  };
  const context: SourceControlReadContext = {
    provider: 'github', instance: 'github.com', accountId: 'github.com#7', repositoryId: 'repo',
    bindingRevision: 0, directory: '/repo', primaryRemote: 'origin',
  };
  const binding = { read, contexts: [context] };
  type Capture = { base: string | null; source: string | null; pullRequestBase: string };
  const captured: Capture = { base: null, source: null, pullRequestBase: '' };
  function Harness() {
    const comparison = useBranchComparisonBase('/repo', 'feature', true, {
      branches, remoteNames: new Set(['origin']), primaryRemote: 'origin', readContext: context,
    });
    captured.base = comparison.base;
    captured.source = comparison.source;
    captured.pullRequestBase = useBranchPullRequestBase('/repo', 'feature', true, binding, branches, 'main');
    return null;
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = () => act(async () => { root.render(<Harness />); });
  try {
    await act(async () => {
      useGitBaseBranchStore.getState().setOverride('/repo', 'feature', 'refs/remotes/origin/feature');
    });
    await render();
    for (let attempt = 0; attempt < 20 && captured.pullRequestBase !== 'develop'; attempt += 1) {
      await act(async () => { await Promise.resolve(); });
    }
    expect(captured).toEqual({ base: 'origin/feature', source: 'chosen', pullRequestBase: 'develop' });

    await act(async () => {
      useGitBaseBranchStore.getState().setOverride('/repo', 'feature', 'refs/remotes/origin/main');
    });
    await render();
    expect(captured).toEqual({ base: 'origin/main', source: 'chosen', pullRequestBase: 'main' });
  } finally {
    await act(async () => { root.unmount(); });
    globalThis.fetch = originalFetch;
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
