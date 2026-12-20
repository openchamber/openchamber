import { afterEach, describe, expect, test } from 'bun:test';
import { installRuntimeEndpointReset } from './runtimeEndpointReset';
import { opencodeClient } from '@/lib/opencode/client';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { useConfigStore } from '@/stores/useConfigStore';
import { useSnippetsStore } from '@/stores/useSnippetsStore';
import { useUIStore } from '@/stores/useUIStore';

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalFetch = globalThis.fetch;

const installWindow = (): void => {
  const events = new EventTarget();
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      dispatchEvent: events.dispatchEvent.bind(events),
    },
  });
};

// The switch mints a URL auth token in the background; answer it locally so the
// test never reaches the network.
const stubFetch = (): void => {
  // SAFETY: the endpoint switch only calls fetch(input, init); Bun's extra
  // `preconnect` member is never read.
  globalThis.fetch = (async () => new Response(null, { status: 404 })) as typeof fetch;
};

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalWindow) {
    Object.defineProperty(globalThis, 'window', originalWindow);
  } else {
    Reflect.deleteProperty(globalThis, 'window');
  }
});

describe('installRuntimeEndpointReset', () => {
  // #4219: the login screen unmounts App, so a host switch made from it must
  // still move the SDK client; otherwise App mounts against Local with a client
  // that keeps calling the remote and the startup overlay never lifts.
  test('rebinds the SDK client and resets init state without any mounted UI', () => {
    installWindow();
    stubFetch();
    const uninstall = installRuntimeEndpointReset();
    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://remote.example', runtimeKey: 'remote' });
      // The base URL carries the /api path, so compare origins: a prefix check
      // would also accept https://remote.example.attacker.test/api.
      expect(new URL(opencodeClient.getBaseUrl()).origin).toBe('https://remote.example');

      useConfigStore.setState({ isInitialized: true, isConnected: true });
      useUIStore.setState({ customProviderLogos: { acme: { mime: 'image/png', updatedAt: 1 } } });
      useSnippetsStore.setState({
        snippets: [{ name: 'deploy', content: '', aliases: [], filePath: '/deploy.md', source: 'global' }],
        selectedSnippetName: 'deploy',
        editorDraft: { name: 'deploy', scope: 'global', content: 'draft' },
        quickCreate: { name: 'quick', content: 'quick draft' },
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'http://127.0.0.1:4100', runtimeKey: 'local' });

      expect(new URL(opencodeClient.getBaseUrl()).origin).toBe('http://127.0.0.1:4100');
      expect(useConfigStore.getState().isInitialized).toBe(false);
      expect(useConfigStore.getState().isConnected).toBe(false);
      // Uploaded logos live on the previous server; one that never stored any omits the key.
      expect(useUIStore.getState().customProviderLogos).toEqual({});
      expect(useSnippetsStore.getState().snippets).toEqual([]);
      expect(useSnippetsStore.getState().selectedSnippetName).toBeNull();
      expect(useSnippetsStore.getState().editorDraft).toBeNull();
      expect(useSnippetsStore.getState().quickCreate).toBeNull();
    } finally {
      uninstall();
    }
  });

  // The login gate re-applies the same endpoint with a fresh client token after
  // sign-in, while App is unmounted. That must not wipe the host's state.
  test('leaves a same-runtime credential change to App', () => {
    installWindow();
    stubFetch();
    switchRuntimeEndpoint({ apiBaseUrl: 'https://remote.example', runtimeKey: 'remote' });
    const uninstall = installRuntimeEndpointReset();
    try {
      useConfigStore.setState({ isInitialized: true, isConnected: true });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://remote.example', clientToken: 'fresh-token', runtimeKey: 'remote' });

      expect(useConfigStore.getState().isInitialized).toBe(true);
      expect(useConfigStore.getState().isConnected).toBe(true);
    } finally {
      uninstall();
    }
  });

  test('preserves snippet drafts during a same-runtime transport switch', () => {
    installWindow();
    stubFetch();
    switchRuntimeEndpoint({ apiBaseUrl: 'https://relay.example', runtimeKey: 'host:remote' });
    const uninstall = installRuntimeEndpointReset();
    try {
      const quickCreate = { name: 'draft', content: 'unsaved quick create' };
      const snippetDraft = { name: 'draft', scope: 'global' as const, content: 'unsaved editor draft' };
      const editorDraft = { name: 'draft', scope: 'global' as const, content: 'unsaved settings draft' };
      useSnippetsStore.setState({
        snippets: [{ name: 'remote-snippet', content: 'body', aliases: [], filePath: '/remote.md', source: 'global' }],
        isLoading: true,
        selectedSnippetName: 'remote-snippet',
        quickCreate,
        snippetDraft,
        editorDraft,
      });

      switchRuntimeEndpoint({ apiBaseUrl: 'https://direct.example', runtimeKey: 'host:remote' });

      expect(useSnippetsStore.getState()).toMatchObject({
        snippets: [{ name: 'remote-snippet' }],
        isLoading: false,
        selectedSnippetName: 'remote-snippet',
        quickCreate,
        snippetDraft,
        editorDraft,
      });
    } finally {
      uninstall();
    }
  });

  test('stops resetting once uninstalled', () => {
    installWindow();
    stubFetch();
    const uninstall = installRuntimeEndpointReset();
    switchRuntimeEndpoint({ apiBaseUrl: 'https://first.example', runtimeKey: 'first' });
    uninstall();

    switchRuntimeEndpoint({ apiBaseUrl: 'https://second.example', runtimeKey: 'second' });

    expect(new URL(opencodeClient.getBaseUrl()).origin).toBe('https://first.example');
  });
});
