import { beforeEach, describe, expect, test } from 'bun:test';
import { directoryEnvironment } from './test-support/directoryEnvironment';
import type { Metadata } from '@/lib/opencode/model';

// OpenCode's client reads its address once at import; the test window lives at https://local.test/.
process.env.VITE_OPENCODE_URL = 'https://local.test/api';
const environment = directoryEnvironment({ home: '/home/test' });

// The server as the store reaches it: OpenCode's session record, and OpenChamber's metadata route, which merges a
// patch into the stored metadata, or refuses when a test says so.
const writes: Array<{ sessionId: string; patch: Metadata }> = [];
let writeResult: { fail: true } | { release: Promise<void> } | null = null;
environment.respond(async (url, init) => {
  if (url.pathname === '/api/fs/home') return Response.json({ home: '/home/test', chatsRoot: '/home/test/chats' });
  if (url.pathname === '/api/location' || url.pathname === '/api/session') return Response.json({}, { status: 401 });
  const record = /^\/api\/session\/([^/]+)$/.exec(url.pathname);
  if (record) {
    const session = sessionsById.get(decodeURIComponent(record[1] ?? ''));
    if (!session) return Response.json({ _tag: 'SessionNotFoundError' }, { status: 404 });
    return Response.json({ data: {
      id: session.id, projectID: 'project', title: session.id, location: { directory: session.directory },
      time: { created: 1, updated: 1 }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      parentID: session.parentID, metadata: session.metadata ?? {},
    } });
  }
  const metadataRoute = /^\/api\/openchamber\/sessions\/([^/]+)\/metadata$/.exec(url.pathname);
  if (metadataRoute) {
    const sessionId = decodeURIComponent(metadataRoute[1] ?? '');
    const { patch } = JSON.parse(String(init?.body)) as { patch: Metadata };
    writes.push({ sessionId, patch });
    if (writeResult && 'release' in writeResult) await writeResult.release;
    if (writeResult && 'fail' in writeResult) return Response.json({ error: 'refused' }, { status: 500 });
    const metadata = { ...(sessionsById.get(sessionId)?.metadata ?? {}), ...patch };
    setMetadata(sessionId, metadata);
    return Response.json({ metadata });
  }
  throw new Error(`Unexpected request: ${url}`);
});

const { ChildStoreManager } = await import('@/sync/child-store');
const { setSyncRefs } = await import('@/sync/sync-refs');
const { opencodeClient } = await import('@/lib/opencode/client');
const { usePermissionStore } = await import('./permissionStore');

type TestSession = { id: string; directory: string; parentID?: string; metadata?: Metadata };
const sessionsById = new Map<string, TestSession>();
let childStores: InstanceType<typeof ChildStoreManager> = new ChildStoreManager();
const configureSessions = (sessions: TestSession[]) => {
  childStores.disposeAll();
  childStores = new ChildStoreManager();
  setSyncRefs(opencodeClient.getSdkClient(), childStores, '/project');
  sessionsById.clear();
  for (const session of sessions) {
    sessionsById.set(session.id, session);
    childStores.ensureChild(session.directory, { bootstrap: false }).setState((state) => ({ session: [...state.session, {
      ...session, projectID: 'project', title: session.id, time: { created: 1, updated: 1 },
      cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    }] }));
  }
};
const setMetadata = (sessionId: string, metadata: Metadata) => {
  const session = sessionsById.get(sessionId);
  if (!session) return;
  session.metadata = metadata;
  childStores.ensureChild(session.directory, { bootstrap: false }).setState((state) => ({
    session: state.session.map((entry) => (entry.id === sessionId ? { ...entry, metadata } : entry)),
  }));
};
environment.cleanup(() => childStores.disposeAll());

const mode = (value: string) => ({ permissions: { mode: value } });

describe('a session permission mode kept in session metadata', () => {
  beforeEach(() => {
    opencodeClient.setDirectory('/project');
    usePermissionStore.getState().reset();
    writes.length = 0;
    writeResult = null;
  });

  test('reads the session\'s own mode, else its nearest parent\'s or linked lead\'s, else ask', () => {
    configureSessions([
      { id: 'root', directory: '/project', metadata: mode('safety') },
      { id: 'child', directory: '/project', parentID: 'root' },
      { id: 'grandchild', directory: '/project', parentID: 'child' },
      { id: 'own', directory: '/project', parentID: 'root', metadata: mode('ask') },
      { id: 'plain', directory: '/project', metadata: { permissions: { mode: 'always' } } },
      { id: 'lead', directory: '/project', metadata: mode('auto') },
      { id: 'linked', directory: '/project', metadata: { openchamber: { parentID: 'lead' } } },
    ]);
    const store = usePermissionStore.getState();
    expect(['root', 'child', 'grandchild', 'own', 'plain', 'unknown'].map(store.getSessionMode)).toEqual(['safety', 'safety', 'safety', 'ask', 'ask', 'ask']);
    // A session OpenChamber linked to a lead without an OpenCode parent follows the lead, as the hook does.
    expect(store.getSessionMode('linked')).toBe('auto');
  });

  test('writes the mode into the session\'s metadata, keeping the rest, and a subagent follows at once', async () => {
    configureSessions([
      { id: 'root', directory: '/project', metadata: { openchamber: { kind: 'x' } } },
      { id: 'child', directory: '/project', parentID: 'root' },
    ]);
    await usePermissionStore.getState().setSessionMode('root', 'auto');
    expect(writes).toEqual([{ sessionId: 'root', patch: { permissions: { mode: 'auto' } } }]);
    expect(sessionsById.get('root')?.metadata).toEqual({ openchamber: { kind: 'x' }, permissions: { mode: 'auto' } });
    expect(usePermissionStore.getState().getSessionMode('child')).toBe('auto');
    expect(usePermissionStore.getState().pending).toEqual({});
  });

  test('shows the new mode while the write is on its way, and the old one again when it fails', async () => {
    configureSessions([{ id: 'root', directory: '/project', metadata: mode('ask') }]);
    let release!: () => void;
    writeResult = { release: new Promise<void>((resolve) => { release = resolve; }) };
    const write = usePermissionStore.getState().setSessionMode('root', 'safety');
    await environment.settle();
    expect(usePermissionStore.getState().getSessionMode('root')).toBe('safety');
    release();
    await write;
    expect(usePermissionStore.getState().getSessionMode('root')).toBe('safety');

    writeResult = { fail: true };
    await expect(usePermissionStore.getState().setSessionMode('root', 'auto')).rejects.toThrow('session metadata update failed');
    expect(usePermissionStore.getState().getSessionMode('root')).toBe('safety');
  });

  test('reads nothing from the old server policy route', async () => {
    await usePermissionStore.getState().hydrate();
    expect(usePermissionStore.getState().loaded).toBe(false);
  });
});
