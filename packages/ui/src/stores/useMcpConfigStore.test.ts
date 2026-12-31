import { beforeEach, describe, expect, test } from 'bun:test';
import type { McpDraft } from './useMcpConfigStore';
import { directoryEnvironment } from './test-support/directoryEnvironment';

const environment = directoryEnvironment({ home: '/workspace', fakeTimers: false });

/** The parts of the MCP write body these tests make claims about. */
type CapturedMcpBody = {
  protocol?: string | null;
  codemode?: boolean | null;
  pool?: boolean | null;
  cwd?: string | null;
  oauth?: {
    client_id?: string;
    callback_port?: number;
    auth_server_metadata_url?: string;
  } | false;
};

type CapturedRequest = { url: string; method: string; body: CapturedMcpBody };

let captured: CapturedRequest[] = [];
let listResponse: unknown[] = [];
let delayedList: Promise<Response> | null = null;
let answerTrust: ((url: URL, init?: RequestInit) => Response) | null = null;
let commandApproved = true;
let connectRequests = 0;

const runtimeFetchMock = async (url: string, init?: RequestInit) => {
  const method = init?.method ?? 'GET';
  if (method === 'GET') {
    if (delayedList) return delayedList;
    return new Response(JSON.stringify(listResponse), { headers: { 'Content-Type': 'application/json' } });
  }
  if (!commandApproved) {
    return Response.json({ error: 'paused', code: 'opencode_trust_required', directory: '/machine/path', activation: true }, { status: 403 });
  }
  captured.push({ url, method, body: JSON.parse(String(init?.body ?? '{}')) });
  return new Response(JSON.stringify({}), { headers: { 'Content-Type': 'application/json' } });
};

environment.respond(async (url, init) => {
  if (url.pathname === '/api/opencode/trust' && answerTrust) return answerTrust(url, init);
  if (url.pathname.startsWith('/api/config/mcp')) return runtimeFetchMock(`${url.pathname}${url.search}`, init);
  if (url.pathname === '/api/experimental/mcp/probe/connect') {
    connectRequests += 1;
    return new Response(null, { status: 204 });
  }
  if (url.pathname === '/api/fs/home') return Response.json({ home: '/workspace', chatsRoot: '/workspace/chats' });
  if (url.pathname === '/api/location' || url.pathname === '/api/session') return Response.json({}, { status: 401 });
  throw new Error(`Unexpected request: ${url}`);
});
const { useProjectsStore } = await import('./useProjectsStore');
useProjectsStore.setState({ projects: [{ id: 'project', path: '/workspace/project' }], activeProjectId: 'project' });

const { useMcpConfigStore } = await import('./useMcpConfigStore');
const { useMcpStore } = await import('./useMcpStore');
const { getOpenCodeTrustSnapshot, isOpenCodeTrustPaused, settleOpenCodeTrust, subscribeOpenCodeTrust } = await import('@/lib/opencodeTrust');

/** What the MCP page hands the store for a remote server with nothing set. */
const remoteDraft = (overrides: Partial<McpDraft> = {}): McpDraft => ({
  name: 'example',
  scope: 'user',
  type: 'remote',
  command: [],
  url: 'https://mcp.example.com',
  environment: [],
  headers: [],
  oauthEnabled: true,
  oauthClientId: '',
  oauthClientSecret: '',
  oauthScope: '',
  oauthRedirectUri: '',
  oauthCallbackPort: '',
  oauthAuthServerMetadataUrl: '',
  protocol: 'auto',
  timeoutStartup: '',
  timeoutCatalog: '',
  timeoutExecution: '',
  codemode: 'default',
  disabled: false,
  ...overrides,
});

const lastBody = () => captured[captured.length - 1].body;

describe('useMcpConfigStore MCP body', () => {
  beforeEach(() => {
    captured = [];
    listResponse = [];
  });

  test('saving auto writes a removal so OpenCode uses its default negotiation', async () => {
    await useMcpConfigStore.getState().updateMcp('example', remoteDraft({ protocol: 'auto' }));
    expect(lastBody().protocol).toBeNull();
  });

  test('Code Mode default writes a removal so OpenCode decides; on and off write the value', async () => {
    await useMcpConfigStore.getState().updateMcp('example', remoteDraft({ codemode: 'default' }));
    expect(lastBody().codemode).toBeNull();

    await useMcpConfigStore.getState().updateMcp('example', remoteDraft({ codemode: 'on' }));
    expect(lastBody().codemode).toBe(true);

    await useMcpConfigStore.getState().updateMcp('example', remoteDraft({ codemode: 'off' }));
    expect(lastBody().codemode).toBe(false);
  });

  test('saving a non-default protocol writes the value', async () => {
    await useMcpConfigStore.getState().updateMcp('example', remoteDraft({ protocol: 'legacy' }));
    expect(lastBody().protocol).toBe('legacy');

    await useMcpConfigStore.getState().updateMcp('example', remoteDraft({ protocol: '2026-07-28' }));
    expect(lastBody().protocol).toBe('2026-07-28');
  });

  test('a local server carries the protocol too', async () => {
    await useMcpConfigStore.getState().createMcp(remoteDraft({
      type: 'local',
      url: '',
      command: ['npx', 'some-mcp'],
      protocol: 'legacy',
      pool: 'off',
      cwd: ' ../tools ',
    }));
    expect(lastBody().protocol).toBe('legacy');
    expect(lastBody().pool).toBe(false);
    expect(lastBody().cwd).toBe('../tools');
  });

  test('sharing preserves explicit choices and clears an override for default', async () => {
    for (const [pool, expected] of [['on', true], ['off', false], ['default', null]] as const) {
      await useMcpConfigStore.getState().updateMcp('example', remoteDraft({ pool }));
      expect(lastBody().pool).toBe(expected);
    }
  });

  test('the metadata URL is written into the oauth block', async () => {
    await useMcpConfigStore.getState().updateMcp('example', remoteDraft({
      oauthAuthServerMetadataUrl: '  https://auth.example.com/.well-known/oauth-authorization-server  ',
    }));
    expect(lastBody().oauth).toEqual({
      auth_server_metadata_url: 'https://auth.example.com/.well-known/oauth-authorization-server',
    });
  });

  test('emptying the metadata URL removes the key but keeps the rest of the block', async () => {
    await useMcpConfigStore.getState().updateMcp('example', remoteDraft({
      oauthClientId: 'id',
      oauthCallbackPort: '4242',
      oauthAuthServerMetadataUrl: '',
    }));
    expect(lastBody().oauth).toEqual({ client_id: 'id', callback_port: 4242 });
  });

  test('a server with OAuth turned off stays off', async () => {
    await useMcpConfigStore.getState().updateMcp('example', remoteDraft({
      oauthEnabled: false,
      oauthAuthServerMetadataUrl: 'https://auth.example.com/meta',
    }));
    expect(lastBody().oauth).toBe(false);
  });
});

describe('useMcpConfigStore round trip', () => {
  beforeEach(() => {
    captured = [];
    listResponse = [];
  });

  test('a retired read cannot replace the new runtime catalog at the same directory', async () => {
    const directory = '/same-directory';
    const store = useMcpConfigStore.getState();
    let finish!: (response: Response) => void;
    delayedList = new Promise<Response>((resolve) => { finish = resolve; });
    const oldRead = store.loadMcpConfigs({ directory, force: true });
    await environment.settle();
    store.resetForRuntimeSwitch();
    delayedList = null;
    listResponse = [{ name: 'new', type: 'local', command: [] }];
    expect(await store.loadMcpConfigs({ directory })).toBe(true);
    finish(Response.json([{ name: 'old', type: 'local', command: [] }]));
    expect(await oldRead).toBe(false);
    expect(store.getMcpServersForDirectory(directory).map(({ name }) => name)).toEqual(['new']);
  });

  test('a forced refresh supplies its result to earlier callers for the same directory', async () => {
    const store = useMcpConfigStore.getState();
    const directory = '/overlapping-refresh';
    let finish!: (response: Response) => void;
    delayedList = new Promise<Response>((resolve) => { finish = resolve; });
    const oldRead = store.loadMcpConfigs({ directory });
    await environment.settle();
    delayedList = null;
    listResponse = [{ name: 'replacement', type: 'local', command: [] }];
    expect(await store.loadMcpConfigs({ directory, force: true })).toBe(true);
    finish(Response.json([]));
    expect(await oldRead).toBe(true);
    expect(store.getMcpServersForDirectory(directory).map(({ name }) => name)).toEqual(['replacement']);
  });

  test('a stored entry exposes protocol and the metadata URL to the editor', async () => {
    listResponse = [{
      name: 'example',
      type: 'remote',
      url: 'https://mcp.example.com',
      protocol: '2026-07-28',
      oauth: {
        client_id: 'id',
        auth_server_metadata_url: 'https://auth.example.com/meta',
      },
    }];
    await useMcpConfigStore.getState().loadMcpConfigs({ force: true });

    const entry = useMcpConfigStore.getState().getMcpByName('example');
    expect(entry?.protocol).toBe('2026-07-28');
    expect(entry?.type === 'remote' && entry.oauth !== false ? entry.oauth?.auth_server_metadata_url : null)
      .toBe('https://auth.example.com/meta');
  });

  test('a v1 entry without either key still loads', async () => {
    listResponse = [{ name: 'old', type: 'local', command: ['a'], legacy: true }];
    await useMcpConfigStore.getState().loadMcpConfigs({ force: true });

    const entry = useMcpConfigStore.getState().getMcpByName('old');
    expect(entry?.legacy).toBe(true);
    expect(entry?.protocol).toBeUndefined();
  });
});

test('switching on a disabled server asks about its command before the configuration changes', async () => {
  const directory = '/workspace/project';
  const trustRequests: string[] = [];
  captured = [];
  connectRequests = 0;
  listResponse = [{ name: 'probe', type: 'local', command: ['fixture'], disabled: true }];
  commandApproved = false;
  answerTrust = (url, init) => {
    const method = init?.method ?? 'GET';
    trustRequests.push(`${method} ${url.searchParams.get('directory')} ${url.searchParams.get('activation')}`);
    if (method === 'POST') commandApproved = true;
    return Response.json({
      directory: '/machine/path', trusted: commandApproved, fingerprint: 'fp',
      items: [{ kind: 'mcp', source: 'opencode.json', name: 'probe', detail: 'fixture' }],
    });
  };
  const prompted = () => new Promise<void>((resolve) => {
    const unsubscribe = subscribeOpenCodeTrust(() => {
      if (!getOpenCodeTrustSnapshot()) return;
      unsubscribe();
      resolve();
    });
  });
  try {
    let prompt = prompted();
    const declined = useMcpStore.getState().setEnabled('probe', true, directory);
    await prompt;
    expect(getOpenCodeTrustSnapshot()?.items[0]?.detail).toBe('fixture');
    await settleOpenCodeTrust('skip');
    await declined;
    expect(captured).toEqual([]);
    expect(connectRequests).toBe(0);
    expect(isOpenCodeTrustPaused('/machine/path')).toBe(false);

    prompt = prompted();
    const approved = useMcpStore.getState().setEnabled('probe', true, directory);
    await prompt;
    expect(await settleOpenCodeTrust('trust')).toBe('saved');
    await approved;
    expect(captured.map(({ method, body }) => [method, body])).toEqual([['PATCH', { disabled: false }]]);
    expect(connectRequests).toBe(1);
    expect(trustRequests.at(-1)).toBe(`POST ${directory} true`);
  } finally {
    commandApproved = true;
    answerTrust = null;
  }
});
