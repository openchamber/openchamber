import React, { act } from 'react';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { SourceControlAuthStatus, SourceControlBindingRead } from '@/lib/api/types';

const dom = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
  Event: dom.Event, CustomEvent: dom.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
});
globalThis.fetch = Object.assign(() => new Promise<Response>(() => {}), globalThis.fetch);

const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { createWebAPIs } = await import('../../../browser/src/api/index');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { repositoryBindingOwner } = await import('@/lib/source-control/repository-binding');
const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
const { useGitStore } = await import('@/stores/useGitStore');
const { useSourceControlAuthStore } = await import('@/stores/useSourceControlAuthStore');
const { useReferenceReadContext } = await import('./referenceSources');

const ROOT = '/work';
const LINK = 'https://github.com/acme/sdk/pull/12';
const endpoint = { displayUrl: 'https://git.example.com/acme/app.git', fingerprint: 'f' };
const unbound = (remotes: string[]): SourceControlBindingRead => ({
  status: 'missing', revision: 0, binding: null,
  repository: { repositoryId: 'repo-1', configRevision: '1', bare: false, remotes: remotes.map((name) => ({ name, fetch: endpoint, push: endpoint })) },
});
const connected: SourceControlAuthStatus = {
  provider: 'github', instance: 'github.com', status: 'connected', connected: true,
  user: { provider: 'github', instance: 'github.com', id: '7', username: 'mona' },
  accounts: [{
    id: 'account', credentialId: 'account', credentialRevision: 1, providerUserId: '7', providerUserStatus: 'available',
    user: { provider: 'github', instance: 'github.com', id: '7', username: 'mona' }, current: true, source: 'oauth', status: 'valid',
  }],
};
const disconnected: SourceControlAuthStatus = { provider: 'github', instance: 'github.com', status: 'disconnected', connected: false, accounts: [] };

let renderer: Root;
let host: HTMLDivElement;
let current: ReturnType<typeof useReferenceReadContext>;
const base = createWebAPIs();

const read = async (binding: () => Promise<SourceControlBindingRead>, authStatus: () => Promise<SourceControlAuthStatus>, link: string | null = LINK) => {
  const Harness = () => {
    current = useReferenceReadContext(ROOT, link);
    return null;
  };
  const apis = { ...base, sourceControl: { ...base.sourceControl, repositoryBinding: binding, authStatus } };
  await act(async () => { renderer.render(<RuntimeAPIContext.Provider value={apis}><Harness /></RuntimeAPIContext.Provider>); });
  await act(async () => { await Promise.resolve(); });
  return current;
};

beforeEach(() => {
  useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  useSourceControlAuthStore.getState().resetForRuntimeSwitch();
  repositoryBindingOwner.reset();
  const descriptor = githubLikeDescriptor();
  useSourceControlProviderRegistry.setState({ ordered: [descriptor], byId: new Map([[descriptor.id, descriptor]]), status: 'ready', holdsList: true });
  host = document.createElement('div');
  document.body.append(host);
  renderer = createRoot(host);
});

afterEach(async () => {
  await act(async () => { renderer.unmount(); });
  host.remove();
});

test('a repository without remotes reads a link with the account connected to its host', async () => {
  expect(await read(async () => unbound([]), async () => connected)).toEqual({
    provider: 'github', instance: 'github.com', directory: ROOT, accountId: 'account',
    repositoryId: '', bindingRevision: 0, primaryRemote: '', linked: true,
  });
});

test('waits for the account before giving up on a link', async () => {
  expect(await read(async () => unbound([]), () => new Promise(() => {}))).toBeNull();
});

test('a link nobody can read here is missing', async () => {
  expect(await read(async () => unbound([]), async () => disconnected)).toBe('missing');
});

test('a failed account check counts as no account instead of waiting forever', async () => {
  expect(await read(async () => unbound([]), async () => { throw new Error('offline'); })).toBe('missing');
});

test('a repository whose remote is on another host still sends the link to the browser', async () => {
  expect(await read(async () => unbound(['origin']), async () => connected)).toBe('missing');
});

test('only a link reads without a binding', async () => {
  expect(await read(async () => unbound([]), async () => connected, null)).toBe('missing');
});
