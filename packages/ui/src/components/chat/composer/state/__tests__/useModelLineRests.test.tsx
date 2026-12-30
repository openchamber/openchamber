import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { Agent, Message, Model, ModelRef, Session, SessionStatus } from '@/lib/opencode/model';
import type { SpaceEntry } from '@/lib/spaces/spaces-api';
import type { ProviderWithModelList } from '@/stores/config/types';

const dom = installDom(() => new Promise<Response>(() => {}));
const { AUTO_MODEL_ID, AUTO_PROVIDER_ID } = await import('@/lib/routing/autoModel');
const { useSpacesStore } = await import('@/lib/spaces/spaces-store');
const { createEmptyDirectoryScopedConfig } = await import('@/stores/config/directorySnapshots');
const { useConfigStore } = await import('@/stores/useConfigStore');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSelectionStore } = await import('@/sync/selection-store');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { SyncProvider } = await import('@/sync/sync-context');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { useModelLineRests } = await import('../useModelLineRests');

const ID = 'ses_chat';
const REPO = '/repo';
const SPACE_ID = 'a1b2c3d4e5f6';
const SPACE = `/spaces/${SPACE_ID}/app`;

const chat = (directory: string, idle: number | undefined, recorded?: ModelRef): Session => ({
  id: ID, projectID: 'project', directory, title: ID, cost: 0, time: { created: 1, updated: 1, idle }, model: recorded,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
const prompt: Message = { id: 'msg_1', sessionID: ID, role: 'user', time: { created: 1 } };
const reply: Message = { id: 'msg_2', sessionID: ID, role: 'assistant', agent: 'build', providerID: 'anthropic', modelID: 'opus', time: { created: 2 } };
const model = (id: string): Model => ({
  id, modelID: id, providerID: 'anthropic', name: id,
  capabilities: { tools: true, input: ['text'], output: ['text'] },
  variants: [], time: { released: 0 }, cost: [], status: 'active', enabled: true, limit: { context: 1, output: 1 },
});
const providers: ProviderWithModelList[] = [{ id: 'anthropic', name: 'Anthropic', activation: 'enabled', package: 'anthropic', models: ['opus', 'sonnet'].map(model) }];
const agents: Agent[] = [{
  id: 'build', name: 'build', displayName: 'Build', mode: 'primary', hidden: false, permissions: [],
  request: { settings: {}, headers: {}, body: {} },
}];
const space = (provider: string): SpaceEntry => ({
  id: SPACE_ID, name: 'Fix login', placeId: 'docker', machine: null, projectDirectory: REPO, projectFolder: { path: REPO, found: true },
  directory: SPACE, state: 'running', stoppedIdle: false, step: null, failure: null, network: { mode: 'allowlist', domains: [] },
  grants: [{ kind: 'model', id: provider, provider, upstream: 'https://models.test', source: { kind: 'typed' }, url: `http://gatekeeper:8080/model/${provider}` }],
  access: 'granted', needsAccess: [], accessFailures: [], damage: null, setup: null,
});

type Chat = { directory?: string; live?: Session[]; listed?: Session[]; status?: SessionStatus; statusReady?: boolean; messages?: Message[] };

const sdk = OpenCode.make({ baseUrl: 'http://rests.test', fetch: () => new Promise<Response>(() => undefined) });
const initialConfig = useConfigStore.getState();
const selections = useSelectionStore.getState();
let host: HTMLDivElement;
let root: Root;

function Line({ sessionId, directory }: { sessionId: string | null; directory: string }) {
  return useModelLineRests(sessionId, directory) ? 'rests' : 'shows';
}
const line = () => host.textContent;
const publish = ({ directory = REPO, live, listed, status, statusReady = true, messages = [prompt, reply] }: Chat) => act(async () => {
  useGlobalSessionsStore.setState({ entityById: new Map((listed ?? [chat(directory, undefined)]).map((session) => [session.id, session])) });
  getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState({
    session: live ?? [chat(directory, undefined)],
    session_status: status ? { [ID]: status } : {},
    sessionStatusReady: statusReady,
    message: { [ID]: messages },
  });
});
const show = async (state: Chat, sessionId: string | null = ID) => {
  const { directory = REPO } = state;
  await act(async () => {
    useSessionUIStore.setState({ currentSessionId: ID, currentSessionDirectory: directory });
    useConfigStore.setState({ activeDirectoryKey: directory, directoryScoped: { [directory]: { ...createEmptyDirectoryScopedConfig(providers, agents), providersLoaded: true } } });
    root.render(<SyncProvider sdk={sdk} directory={directory}><Line sessionId={sessionId} directory={directory} /></SyncProvider>);
  });
  await publish(state);
};
const showFinishedChat = (directory = REPO) => show({ directory, live: [chat(directory, 5)], status: { type: 'idle' } });
const configure = (config: Partial<ReturnType<typeof useConfigStore.getState>>) => act(async () => useConfigStore.setState(config));

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  useConfigStore.setState({
    providers, agents, providersLoaded: true, agentsLoaded: true,
    currentProviderId: 'anthropic', currentModelId: 'opus', currentAgentName: 'build',
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  selections.clearSessionSelections(ID);
  useSpacesStore.getState().resetForRuntimeSwitch();
  useGlobalSessionsStore.setState({ entityById: new Map() });
  useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
});
afterAll(async () => {
  useConfigStore.setState(initialConfig, true);
  await dom.restore();
});

describe('the first turn of a new chat', () => {
  test('the line shows from the first message until the turn ends, and rests through the next turn', async () => {
    await show({ status: { type: 'busy' }, messages: [prompt] });
    expect(line()).toBe('shows');
    await publish({ status: { type: 'busy' } });
    expect(line()).toBe('shows');
    await publish({ live: [chat(REPO, 5)], status: { type: 'idle' } });
    expect(line()).toBe('rests');
    await publish({ live: [chat(REPO, 5)], status: { type: 'busy' } });
    expect(line()).toBe('rests');
  });

  test('a later prompt ends it without a recorded idle time, while its own turn still runs', async () => {
    const messages = [prompt, reply, { ...prompt, id: 'msg_3' }];
    await show({ status: { type: 'busy' } });
    expect(line()).toBe('shows');
    await publish({ status: { type: 'busy' }, messages });
    expect(line()).toBe('rests');
    await publish({ statusReady: false, messages });
    expect(line()).toBe('rests');
  });

  test('a turn whose status is not known yet keeps the line, even with a reply', async () => {
    await show({ statusReady: false });
    expect(line()).toBe('shows');
  });

  test('an idle chat without a reply keeps the line', async () => {
    await show({ status: { type: 'idle' }, messages: [prompt] });
    expect(line()).toBe('shows');
  });

  test('a replied chat known to be idle rests without a recorded idle time', async () => {
    await show({ status: { type: 'idle' } });
    expect(line()).toBe('rests');
    await publish({});
    expect(line()).toBe('rests');
  });

  test('an idle time known only from the session list is enough, before the chat itself loads', async () => {
    await show({ live: [], listed: [chat(REPO, 5)], statusReady: false, messages: [] });
    expect(line()).toBe('rests');
  });
});

test('without a session the line never rests', async () => {
  await show({ live: [chat(REPO, 5)] }, null);
  expect(line()).toBe('shows');
});

describe('a pick that was not sent', () => {
  test('a model pick keeps the line until it is settled', async () => {
    await showFinishedChat();
    expect(line()).toBe('rests');
    await act(async () => selections.pickSessionModel(ID, 'anthropic', 'opus'));
    expect(line()).toBe('shows');
    await act(async () => selections.captureSessionModelPickSettlement(ID, 'anthropic', 'opus')());
    expect(line()).toBe('rests');
  });

  test('an agent pick keeps the line until it is settled', async () => {
    await showFinishedChat();
    await act(async () => selections.pickSessionAgent(ID, 'build'));
    expect(line()).toBe('shows');
    await act(async () => selections.settleSessionAgentPick(ID, 'build'));
    expect(line()).toBe('rests');
  });

  test('a pick in another chat does not count', async () => {
    await showFinishedChat();
    await act(async () => {
      selections.pickSessionModel('ses_other', 'anthropic', 'opus');
      selections.pickSessionAgent('ses_other', 'build');
    });
    expect(line()).toBe('rests');
    selections.clearSessionSelections('ses_other');
  });
});

describe('the model recorded on the chat, while the composer shows an available one', () => {
  const record = (recorded: ModelRef) => publish({ live: [chat(REPO, 5, recorded)], status: { type: 'idle' } });

  test('keeps the line once it is gone from the catalog, by its model or by its provider', async () => {
    await showFinishedChat();
    expect(line()).toBe('rests');
    await record({ providerID: 'anthropic', id: 'retired' });
    expect(line()).toBe('shows');
    await record({ providerID: 'anthropic', id: 'opus' });
    expect(line()).toBe('rests');
    await record({ providerID: 'disconnected', id: 'opus' });
    expect(line()).toBe('shows');
  });

  test('does not keep the line while the catalog lists it or is not loaded yet', async () => {
    await showFinishedChat();
    await record({ providerID: 'anthropic', id: 'sonnet' });
    expect(line()).toBe('rests');
    await configure({ directoryScoped: {} });
    await record({ providerID: 'anthropic', id: 'retired' });
    expect(line()).toBe('rests');
    await configure({ directoryScoped: { [REPO]: { ...createEmptyDirectoryScopedConfig(providers, agents), providersLoaded: true } } });
    expect(line()).toBe('shows');
  });
});

describe('a selection the chat cannot use', () => {
  test('a model gone from the loaded catalog keeps the line', async () => {
    await showFinishedChat();
    await configure({ currentModelId: 'retired' });
    expect(line()).toBe('shows');
    await configure({ directoryScoped: {} });
    expect(line()).toBe('rests');
  });

  test('a missing agent keeps the line, except under Auto, which picks its own', async () => {
    await showFinishedChat();
    await configure({ currentAgentName: 'retired' });
    expect(line()).toBe('shows');
    await configure({ currentProviderId: AUTO_PROVIDER_ID, currentModelId: AUTO_MODEL_ID });
    expect(line()).toBe('rests');
  });

  test('the agent saved for the chat decides, not the one the app holds', async () => {
    await showFinishedChat();
    await act(async () => selections.saveSessionAgentSelection(ID, 'retired'));
    expect(line()).toBe('shows');
    await configure({ currentAgentName: 'retired' });
    await act(async () => selections.saveSessionAgentSelection(ID, 'build'));
    expect(line()).toBe('rests');
  });

  test('a provider the space was not given keeps the line', async () => {
    const offer = (provider: string) => act(async () => {
      const { applyJourney, progressRevision } = useSpacesStore.getState();
      applyJourney([space(provider)], progressRevision);
    });
    await showFinishedChat(SPACE);
    await offer('openai');
    expect(line()).toBe('shows');
    await offer('anthropic');
    expect(line()).toBe('rests');
  });
});
