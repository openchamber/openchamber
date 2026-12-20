import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';

import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import type { RuntimeAPIs, SettingsPayload } from '@/lib/api/types';
import { opencodeClient } from '@/lib/opencode/client';
import { syncDesktopSettings } from '@/lib/persistence';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { useMcpConfigStore } from './useMcpConfigStore';
import { useMcpStore } from './useMcpStore';
import { useMcpSwitchModeStore } from './useMcpSwitchModeStore';

const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const previousFetch = globalThis.fetch;
const DIRECTORY = '/workspace/project';
const initialConfig = useMcpConfigStore.getState();
let configWrites = 0;
let connects = 0;

const spies = [
  spyOn(opencodeClient, 'listMcpServers').mockImplementation(async () => []),
  spyOn(opencodeClient, 'connectMcpServer').mockImplementation(async () => { connects += 1; }),
];

// Settings sync runs only with a `window`.
beforeAll(() => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: Object.assign(new EventTarget(), { location: new URL('http://localhost/') }),
  });
  globalThis.fetch = Object.assign(async () => new Response(null, { status: 503 }), { preconnect: async () => {} });
});

beforeEach(() => {
  configWrites = 0;
  connects = 0;
  useMcpSwitchModeStore.setState({ runtimeOnlyByInstance: {} });
  useMcpConfigStore.setState({
    serversByDirectory: { [DIRECTORY]: [{ name: 'lab', type: 'local', command: ['lab'], disabled: true }] },
    loadMcpConfigs: async () => true,
    updateMcp: async () => {
      configWrites += 1;
      return { ok: true };
    },
  });
});

afterAll(() => {
  for (const spy of spies) spy.mockRestore();
  useMcpConfigStore.setState(initialConfig);
  registerRuntimeAPIs(null);
  globalThis.fetch = previousFetch;
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
  else Reflect.deleteProperty(globalThis, 'window');
});

const openInstance = (name: string): void => {
  switchRuntimeEndpoint({ apiBaseUrl: `http://${name}.test`, runtimeKey: name });
};

const readSettings = async (load: () => Promise<SettingsPayload>): Promise<void> => {
  const settings: RuntimeAPIs['settings'] = {
    load: async () => ({ settings: await load(), source: 'web' }),
    save: async (changes) => changes,
  };
  // SAFETY: settings sync reaches only `settings` on the registered runtime.
  registerRuntimeAPIs({ settings } as RuntimeAPIs);
  await syncDesktopSettings();
};

const switchOn = async (): Promise<'config' | 'temporary'> => {
  const before = { configWrites, connects };
  await useMcpStore.getState().setEnabled('lab', true, DIRECTORY);
  expect(configWrites - before.configWrites + connects - before.connects).toBe(1);
  return configWrites > before.configWrites ? 'config' : 'temporary';
};

describe('temporary MCP switches', () => {
  test('belong to the instance that saved them, across a switch to one that never did and back', async () => {
    openInstance('mcp-a');
    await readSettings(async () => ({ mcpSwitchRuntimeOnly: true }));
    expect(await switchOn()).toBe('temporary');

    openInstance('mcp-b');
    expect(await switchOn()).toBe('config');
    await readSettings(async () => ({}));
    expect(await switchOn()).toBe('config');

    openInstance('mcp-a');
    expect(await switchOn()).toBe('temporary');
    await readSettings(async () => ({ mcpSwitchRuntimeOnly: true }));
    expect(await switchOn()).toBe('temporary');
  });

  test('turn off when a successful read no longer carries the key, and stay on when the read fails', async () => {
    openInstance('mcp-reset');
    await readSettings(async () => ({ mcpSwitchRuntimeOnly: true }));

    openInstance('mcp-other');
    openInstance('mcp-reset');
    await readSettings(async () => { throw new Error('offline'); });
    expect(await switchOn()).toBe('temporary');

    openInstance('mcp-other');
    openInstance('mcp-reset');
    await readSettings(async () => ({}));
    expect(await switchOn()).toBe('config');
  });
});
